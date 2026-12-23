import json
from uuid import uuid4

import httpx
import pytest
from pydantic import ValidationError

from app.config import Settings
from app.models import TaskInput, WorkflowRequest
from app.orchestrator import MainOrchestrator
from app.registry import AgentRegistry
from app.storage import WorkflowStore

URLS = dict(
    property_agent_url="http://property.test", planning_agent_url="http://planning.test",
    budget_agent_url="http://budget.test", workforce_agent_url="http://workforce.test",
    report_agent_url="http://report.test",
)


def make_service(handler, **extra):
    settings = Settings(**URLS, retry_base_delay_seconds=0, max_retries=1, database_path=":memory:", **extra)
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client), client


def ok(body, data):
    return httpx.Response(200, json={"task_id": body["task_id"], "status": "success", "data": data})


@pytest.mark.asyncio
async def test_dependent_task_runs_after_its_dependency_and_receives_previous_results():
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        calls.append(body)
        return ok(body, {"site_score": 87} if body["task_type"] == "property" else {"ok": True})

    service, client = make_service(handler)
    result = await service.run_workflow(WorkflowRequest(project_id="BW-1", include_report=False, tasks=[
        # Listed in the "wrong" order on purpose: dependencies, not list order, decide the sequence.
        {"task_type": "planning", "depends_on": ["property"]},
        {"task_type": "property", "payload": {"location": "x"}},
    ]))
    await client.aclose()

    order = [c["task_type"] for c in calls]
    assert order == ["property", "planning"]
    planning_call = calls[1]
    assert planning_call["payload"] == {}
    assert planning_call["context"]["project_id"] == "BW-1"
    assert planning_call["context"]["previous_results"]["property"]["data"] == {"site_score": 87}
    assert "previous_results" not in calls[0]["context"]
    assert result.summary.status == "completed"
    # Results keep the request order.
    assert [r.task_type for r in result.task_results] == ["planning", "property"]


@pytest.mark.asyncio
async def test_task_is_skipped_when_a_dependency_fails_but_independent_tasks_still_run():
    called, reports = [], []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        called.append(body["task_type"])
        if body["task_type"] == "report":
            reports.append(body)
        if body["task_type"] == "property":
            return httpx.Response(400, json={"detail": "bad input"})
        return ok(body, {"ok": True})

    service, client = make_service(handler)
    result = await service.run_workflow(WorkflowRequest(tasks=[
        {"task_type": "property", "payload": {"x": 1}},
        {"task_type": "planning", "depends_on": ["property"]},
        {"task_type": "workforce", "depends_on": ["planning"]},
        {"task_type": "budget", "payload": {"x": 1}},
    ]))
    await client.aclose()

    by_type = {r.task_type: r for r in result.task_results}
    assert by_type["property"].status == "error"
    assert by_type["planning"].status == "skipped" and by_type["planning"].attempts == 0
    assert "property" in by_type["planning"].error
    assert by_type["workforce"].status == "skipped"  # skips cascade
    assert by_type["budget"].status == "success"
    assert "planning" not in called and "workforce" not in called
    assert result.summary.failed_tasks == 1 and result.summary.skipped_tasks == 2
    assert result.summary.status == "partially_completed"
    assert result.report_result is not None  # budget succeeded, so a report is still requested
    assert result.summary.report_status == "success"
    report_payload = next(b for b in reports)["payload"]
    assert sorted(r["status"] for r in report_payload["task_results"]) == ["error", "skipped", "skipped", "success"]


@pytest.mark.asyncio
async def test_independent_tasks_still_run_concurrently():
    import asyncio
    running, peak = 0, 0

    async def handler(request: httpx.Request) -> httpx.Response:
        nonlocal running, peak
        body = json.loads(request.content)
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.05)
        running -= 1
        return ok(body, {"ok": True})

    service, client = make_service(handler)
    await service.run_workflow(WorkflowRequest(include_report=False, tasks=[
        {"task_type": "property", "payload": {"x": 1}},
        {"task_type": "budget", "payload": {"x": 1}},
        {"task_type": "workforce", "payload": {"x": 1}},
    ]))
    await client.aclose()
    assert peak == 3


def test_depends_on_accepts_task_ids():
    first = uuid4()
    request = WorkflowRequest(tasks=[
        {"task_type": "property", "payload": {"x": 1}, "task_id": first},
        {"task_type": "planning", "depends_on": [str(first)]},
    ])
    assert len(request.tasks) == 2


@pytest.mark.parametrize("tasks,message", [
    ([{"task_type": "planning", "depends_on": ["property"]}], "not in this workflow"),
    ([{"task_type": "property", "payload": {"x": 1}}, {"task_type": "property", "payload": {"x": 2}},
      {"task_type": "planning", "depends_on": ["property"]}], "more than once"),
    ([{"task_type": "planning", "depends_on": ["planning"]}], "cannot depend on itself"),
    ([{"task_type": "planning", "depends_on": ["budget"]},
      {"task_type": "budget", "depends_on": ["planning"]}], "cycle"),
    ([{"task_type": "property", "payload": {"x": 1}}, {"task_type": "budget", "payload": {"x": 1}},
      {"task_type": "planning", "depends_on": ["property"]},
      {"task_type": "workforce", "depends_on": ["property", "planning", "budget"]}], None),
])
def test_dependency_validation(tasks, message):
    if message is None:
        WorkflowRequest(tasks=tasks)  # valid graph
        return
    with pytest.raises(ValidationError) as info:
        WorkflowRequest(tasks=tasks)
    assert message in str(info.value)


def test_empty_payload_is_only_allowed_for_dependent_tasks():
    with pytest.raises(ValidationError):
        TaskInput(task_type="planning")
    assert TaskInput(task_type="planning", depends_on=["property"]).payload == {}


def test_single_task_endpoint_rejects_depends_on(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main_module
    monkeypatch.setattr(main_module, "get_settings", lambda: Settings(database_path=":memory:"))
    with TestClient(main_module.app) as client:
        response = client.post("/tasks/execute", json={"task": {"task_type": "planning", "depends_on": ["property"]}})
    assert response.status_code == 422

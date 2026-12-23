import json
from uuid import uuid4

import httpx
import pytest

from app.config import Settings
from app.models import TaskInput, WorkflowRequest
from app.orchestrator import MainOrchestrator
from app.registry import AgentRegistry
from app.storage import WorkflowStore


@pytest.mark.asyncio
async def test_task_retries_transient_server_errors_then_succeeds():
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] < 3:
            return httpx.Response(503, json={"detail": "temporary"})
        body = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "task_id": body["task_id"],
                "agent_name": "Budget Agent",
                "status": "success",
                "data": {"estimated_total": 125000},
                "error": None,
                "metadata": {},
            },
        )

    settings = Settings(
        budget_agent_url="http://budget.test",
        retry_base_delay_seconds=0,
        max_retries=3,
        database_path=":memory:",
    )
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    service = MainOrchestrator(
        settings, AgentRegistry(settings), WorkflowStore(":memory:"), client
    )

    result = await service.execute_task(
        TaskInput(task_type="budget", payload={"currency": "EGP"}),
        uuid4(),
    )

    await client.aclose()
    assert result.status == "success"
    assert result.attempts == 3
    assert calls["count"] == 3
    assert result.data["estimated_total"] == 125000


@pytest.mark.asyncio
async def test_unconfigured_agent_returns_clear_error_without_network_call():
    settings = Settings(database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(
        lambda request: httpx.Response(500)
    ))
    service = MainOrchestrator(
        settings, AgentRegistry(settings), WorkflowStore(":memory:"), client
    )

    result = await service.execute_task(
        TaskInput(task_type="risk", payload={"project_type": "residential"}),
        uuid4(),
    )

    await client.aclose()
    assert result.status == "error"
    assert result.attempts == 0
    assert "not configured" in result.error.lower()


@pytest.mark.asyncio
async def test_workflow_calls_specialist_and_report_and_persists_result():
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        if body["task_type"] == "report":
            agent_name = "Decision & Report Agent"
            data = {"summary": "Report generated"}
        else:
            agent_name = "Property Agent"
            data = {"site_score": 87}
        return httpx.Response(
            200,
            json={
                "task_id": body["task_id"],
                "agent_name": agent_name,
                "status": "success",
                "data": data,
                "error": None,
                "metadata": {},
            },
        )

    settings = Settings(
        property_agent_url="http://property.test",
        report_agent_url="http://report.test",
        retry_base_delay_seconds=0,
        database_path=":memory:",
    )
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    store = WorkflowStore(":memory:")
    service = MainOrchestrator(settings, AgentRegistry(settings), store, client)

    result = await service.run_workflow(
        WorkflowRequest(
            project_id="BW-TEST",
            tasks=[
                TaskInput(task_type="property", payload={"location": "Test site"})
            ],
            include_report=True,
        )
    )

    saved = store.get(result.workflow_id)
    await client.aclose()

    assert result.summary.status == "completed"
    assert result.summary.successful_tasks == 1
    assert result.report_result.status == "success"
    assert saved is not None
    assert saved["summary"]["status"] == "completed"


@pytest.mark.asyncio
async def test_agent_name_is_optional_and_registry_name_is_used_and_metadata_kept():
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        return httpx.Response(200, json={
            "task_id": body["task_id"], "status": "success",
            "data": {"ok": True}, "metadata": {"source": "teammate-agent"}
        })

    settings = Settings(budget_agent_url="http://budget.test", database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    service = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client)
    result = await service.execute_task(TaskInput(task_type="budget", payload={"x": 1}), uuid4())
    await client.aclose()
    assert result.status == "success"
    assert result.agent_name == "Budget Agent"
    assert result.metadata == {"source": "teammate-agent"}


@pytest.mark.asyncio
async def test_mismatched_task_id_is_rejected():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "task_id": str(uuid4()), "status": "success", "data": {"wrong": True}
        })

    settings = Settings(risk_agent_url="http://risk.test", max_retries=1, database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    service = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client)
    result = await service.execute_task(TaskInput(task_type="risk", payload={"x": 1}), uuid4())
    await client.aclose()
    assert result.status == "error"
    assert "does not match" in result.error


@pytest.mark.asyncio
async def test_workflow_skips_report_when_every_specialist_fails():
    calls = []
    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.host)
        return httpx.Response(503, json={"detail": "unavailable"})

    settings = Settings(property_agent_url="http://property.test", report_agent_url="http://report.test",
                        max_retries=1, database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    store = WorkflowStore(":memory:")
    service = MainOrchestrator(settings, AgentRegistry(settings), store, client)
    result = await service.run_workflow(WorkflowRequest(
        tasks=[TaskInput(task_type="property", payload={"location": "x"})], include_report=True))
    await client.aclose()
    assert result.summary.report_status == "skipped"
    assert "report.test" not in calls
    assert store.get(result.workflow_id)["summary"]["status"] == "failed"


def test_settings_resolve_relative_database_path_from_project_root():
    from app.config import PROJECT_ROOT
    settings = Settings(database_path="data/test.db")
    assert settings.resolved_database_path == str((PROJECT_ROOT / "data" / "test.db").resolve())


def test_workflow_store_lists_recent_snapshots():
    store = WorkflowStore(":memory:")
    first_id, second_id = uuid4(), uuid4()
    store.save(first_id, "running", {"workflow_id": str(first_id), "status": "running"})
    store.save(second_id, "completed", {"workflow_id": str(second_id), "status": "completed"})
    listed = store.list_recent(10)
    assert len(listed) == 2
    assert {item["workflow_id"] for item in listed} == {str(first_id), str(second_id)}


def test_single_task_endpoint_accepts_and_forwards_context(monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main_module
    from app.models import TaskExecutionResult
    from datetime import datetime, timezone

    captured = {}
    async def fake_execute_task(self, task, workflow_id, context=None):
        captured.update(context or {})
        now = datetime.now(timezone.utc)
        return TaskExecutionResult(task_id=task.task_id, task_type=task.task_type,
                                   agent_name="Budget Agent", status="success",
                                   data={"ok": True}, started_at=now, completed_at=now)

    monkeypatch.setattr(main_module, "get_settings", lambda: Settings(database_path=":memory:"))
    monkeypatch.setattr(MainOrchestrator, "execute_task", fake_execute_task)
    with TestClient(main_module.app) as client:
        response = client.post("/tasks/execute", json={
            "task": {"task_type": "budget", "payload": {"x": 1}},
            "context": {"project_id": "BW-CONTEXT-TEST"}
        })
    assert response.status_code == 200
    assert captured == {"project_id": "BW-CONTEXT-TEST"}


# ---------- second review: security, consistency, robustness ----------

def _client_with(settings, monkeypatch):
    from fastapi.testclient import TestClient
    import app.main as main_module
    monkeypatch.setattr(main_module, "get_settings", lambda: settings)
    return TestClient(main_module.app)


def test_read_endpoints_require_api_key_when_configured(monkeypatch):
    settings = Settings(database_path=":memory:", api_key="secret-key",
                        property_agent_url="http://property.test")
    with _client_with(settings, monkeypatch) as client:
        assert client.get("/workflows").status_code == 401
        assert client.get(f"/workflows/{uuid4()}").status_code == 401
        assert client.get("/workflows", headers={"X-API-Key": "wrong"}).status_code == 401
        assert client.get("/workflows", headers={"X-API-Key": "secret-key"}).status_code == 200
        # Directory stays readable, but internal agent URLs are hidden without the key.
        public = {a["agent_key"]: a for a in client.get("/agents").json()}
        assert public["property"]["configured"] is True
        assert public["property"]["url"] is None
        keyed = {a["agent_key"]: a for a in client.get("/agents", headers={"X-API-Key": "secret-key"}).json()}
        assert keyed["property"]["url"] == "http://property.test"


def test_endpoints_stay_open_when_no_api_key_is_configured(monkeypatch):
    with _client_with(Settings(database_path=":memory:"), monkeypatch) as client:
        assert client.get("/workflows").status_code == 200


class RecordingStore(WorkflowStore):
    def __init__(self):
        super().__init__(":memory:")
        self.saved = []

    def save(self, workflow_id, status, result):
        self.saved.append((status, result))
        super().save(workflow_id, status, result)


@pytest.mark.asyncio
async def test_running_snapshots_have_same_shape_as_final_result():
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        return httpx.Response(200, json={"task_id": body["task_id"], "status": "success", "data": {"ok": 1}})

    settings = Settings(property_agent_url="http://property.test", report_agent_url="http://report.test",
                        retry_base_delay_seconds=0, database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    store = RecordingStore()
    service = MainOrchestrator(settings, AgentRegistry(settings), store, client)
    await service.run_workflow(WorkflowRequest(
        tasks=[TaskInput(task_type="property", payload={"x": 1})], include_report=True))
    await client.aclose()

    statuses = [status for status, _ in store.saved]
    assert statuses[0] == "running" and statuses[-1] == "completed"
    reference_top = set(store.saved[-1][1])
    reference_summary = set(store.saved[-1][1]["summary"])
    for _, doc in store.saved:
        assert set(doc) == reference_top
        assert set(doc["summary"]) == reference_summary


@pytest.mark.asyncio
async def test_workflow_is_marked_failed_when_an_unexpected_error_occurs():
    settings = Settings(database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200)))
    store = RecordingStore()
    service = MainOrchestrator(settings, AgentRegistry(settings), store, client)

    async def boom(*args, **kwargs):
        raise RuntimeError("unexpected")

    service.execute_task = boom
    with pytest.raises(RuntimeError):
        await service.run_workflow(WorkflowRequest(
            tasks=[TaskInput(task_type="property", payload={"x": 1})]))
    await client.aclose()
    assert store.saved[-1][0] == "failed"
    assert store.saved[-1][1]["summary"]["status"] == "failed"
    assert store.saved[-1][1]["summary"]["completed_at"] is not None


@pytest.mark.asyncio
async def test_invalid_agent_response_does_not_echo_agent_data():
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        return httpx.Response(200, json={"task_id": body["task_id"], "status": "success",
                                         "data": "TOP-SECRET-VALUE"})

    settings = Settings(risk_agent_url="http://risk.test", max_retries=1, database_path=":memory:")
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    service = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client)
    result = await service.execute_task(TaskInput(task_type="risk", payload={"x": 1}), uuid4())
    await client.aclose()
    assert result.status == "error"
    assert "data" in result.error
    assert "TOP-SECRET-VALUE" not in result.error


@pytest.mark.asyncio
async def test_timeout_and_connection_errors_have_readable_messages():
    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    def connect_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    settings = Settings(budget_agent_url="http://budget.test", max_retries=1, database_path=":memory:")
    for handler, expected in ((timeout_handler, "did not respond in time"), (connect_handler, "Could not connect")):
        client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        service = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client)
        result = await service.execute_task(TaskInput(task_type="budget", payload={"x": 1}), uuid4())
        await client.aclose()
        assert expected in result.error


def test_store_works_with_a_file_database_and_closes_connections(tmp_path):
    db = tmp_path / "nested" / "test.db"
    store = WorkflowStore(str(db))
    first, second = uuid4(), uuid4()
    store.save(first, "running", {"workflow_id": str(first)})
    store.save(second, "completed", {"workflow_id": str(second)})
    store.save(first, "completed", {"workflow_id": str(first), "v": 2})
    assert store.get(first)["v"] == 2
    assert [d["workflow_id"] for d in store.list_recent(5)][0] == str(first)
    db.unlink()  # would fail on Windows if a connection were left open

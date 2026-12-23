import json
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.models import WorkflowRequest
from app.orchestrator import MainOrchestrator
from app.registry import AgentRegistry
from app.storage import WorkflowStore
from mock_agents.server import PORTS, make_app

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.parametrize("key", list(PORTS))
def test_every_mock_agent_follows_the_contract(key):
    task_id = str(uuid4())
    with TestClient(make_app(key)) as client:
        assert client.get("/health").status_code == 200
        body = client.post("/execute", json={"task_id": task_id, "workflow_id": str(uuid4()),
                                             "task_type": key, "payload": {"x": 1}, "context": {}}).json()
    assert body["task_id"] == task_id
    assert body["status"] == "success"
    assert isinstance(body["data"], dict) and body["metadata"] == {"mock": True}


def test_agent_template_follows_the_contract():
    from agent_template.main import app
    task_id = str(uuid4())
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        ok = client.post("/execute", json={"task_id": task_id, "workflow_id": str(uuid4()),
                                           "task_type": "budget", "payload": {"x": 1}}).json()
        assert ok["task_id"] == task_id and ok["status"] == "success"
        # A malformed request is rejected by validation instead of crashing the service.
        assert client.post("/execute", json={"payload": {}}).status_code == 422


class MockRouter(httpx.AsyncBaseTransport):
    """Send each request to the mock agent that owns the port, without opening real sockets."""

    def __init__(self):
        self.by_port = {port: httpx.ASGITransport(app=make_app(key)) for key, port in PORTS.items()}

    async def handle_async_request(self, request):
        return await self.by_port[request.url.port].handle_async_request(request)


@pytest.mark.asyncio
async def test_example_pipeline_runs_end_to_end_against_mock_agents():
    urls = {f"{key}_agent_url": f"http://127.0.0.1:{port}" for key, port in PORTS.items()}
    settings = Settings(**urls, database_path=":memory:")
    client = httpx.AsyncClient(transport=MockRouter())
    service = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), client)
    example = json.loads((ROOT / "examples" / "full_pipeline.json").read_text())

    result = await service.run_workflow(WorkflowRequest(**example))
    health = await service.health_report()
    await client.aclose()

    assert result.summary.status == "completed"
    assert result.summary.successful_tasks == 7 and result.summary.skipped_tasks == 0
    by_type = {r.task_type: r for r in result.task_results}
    assert by_type["budget"].data["based_on"] == ["material", "planning", "workforce"]
    assert by_type["risk"].data["based_on"] == ["budget", "planning"]
    assert result.report_result.data["task_statuses"]["budget"] == "success"
    assert all(item.healthy for item in health)

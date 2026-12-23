"""Starter for a BuildWise agent. Copy this folder, rename it, and fill in run_agent().

Run it:   uvicorn main:app --port 9101        (from inside your agent folder)
Then put its URL in the orchestrator's .env, e.g. BUILDWISE_BUDGET_AGENT_URL=http://127.0.0.1:9101
Full contract: docs/AGENT_CONTRACT.md
"""
from typing import Any, Literal
from uuid import UUID

from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "My Agent"  # e.g. "Budget Agent"

app = FastAPI(title=AGENT_NAME)


class AgentRequest(BaseModel):
    task_id: UUID
    workflow_id: UUID
    task_type: str
    payload: dict[str, Any]
    context: dict[str, Any] = Field(default_factory=dict)  # project_id, previous_results


class AgentResponse(BaseModel):
    task_id: UUID  # must be the same task_id you received
    agent_name: str = AGENT_NAME
    status: Literal["success", "error"]
    data: dict[str, Any] = Field(default_factory=dict)  # your result, as a JSON object
    error: str | None = None  # explain what went wrong when status == "error"
    metadata: dict[str, Any] = Field(default_factory=dict)


def run_agent(payload: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
    """TODO: your logic. Return a dict (it becomes `data`). Raise ValueError for bad input."""
    previous = context.get("previous_results", {})  # e.g. previous["property"]["data"]
    return {"echo": payload, "received_from": sorted(previous)}


@app.get("/health")
async def health():
    return {"status": "healthy", "agent": AGENT_NAME}


@app.post("/execute", response_model=AgentResponse)
async def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except ValueError as exc:  # bad input: report it, do not crash
        return AgentResponse(task_id=request.task_id, status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, status="success", data=data)

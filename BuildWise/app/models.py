from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, Field, ConfigDict, model_validator


TaskType = Literal[
    "property",
    "investment",
    "planning",
    "workforce",
    "budget",
    "risk",
    "material",
]


class TaskInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task_type: TaskType
    payload: dict[str, Any] = Field(
        default_factory=dict,
        description="Structured input data for the selected agent. May be empty only when "
                    "the task depends on other tasks and gets its input from their results.",
    )
    task_id: UUID = Field(default_factory=uuid4)
    depends_on: list[str] = Field(
        default_factory=list,
        max_length=20,
        description="Tasks that must succeed first. Each entry is a task_type present once in "
                    "the workflow (e.g. \"property\") or a task_id. Their results arrive in "
                    "context.previous_results.",
    )

    @model_validator(mode="after")
    def payload_required_unless_dependent(self):
        if not self.payload and not self.depends_on:
            raise ValueError("payload cannot be empty unless the task depends on other tasks.")
        return self


def resolve_dependencies(tasks: list["TaskInput"]) -> dict[UUID, list[UUID]]:
    """Turn each task's depends_on entries into task ids and validate the graph.

    Raises ValueError for unknown, ambiguous or self references and for cycles.
    """
    by_id = {task.task_id: task for task in tasks}
    ids_by_type: dict[str, list[UUID]] = defaultdict(list)
    for task in tasks:
        ids_by_type[task.task_type].append(task.task_id)

    resolved: dict[UUID, list[UUID]] = {}
    for task in tasks:
        dependency_ids: list[UUID] = []
        for ref in task.depends_on:
            try:
                dependency_id = UUID(ref)
            except ValueError:
                matches = ids_by_type.get(ref, [])
                if not matches:
                    raise ValueError(f"Task '{task.task_type}' depends on '{ref}', which is not in this workflow.")
                if len(matches) > 1:
                    raise ValueError(f"'{ref}' appears more than once in this workflow; use its task_id in depends_on.")
                dependency_id = matches[0]
            if dependency_id not in by_id:
                raise ValueError(f"Task '{task.task_type}' depends on a task_id that is not in this workflow.")
            if dependency_id == task.task_id:
                raise ValueError(f"Task '{task.task_type}' cannot depend on itself.")
            if dependency_id not in dependency_ids:
                dependency_ids.append(dependency_id)
        dependency_types = [by_id[d].task_type for d in dependency_ids]
        if len(dependency_types) != len(set(dependency_types)):
            raise ValueError(f"Task '{task.task_type}' depends on two tasks of the same type; "
                             "previous_results is keyed by task type.")
        resolved[task.task_id] = dependency_ids

    # Cycle check (Kahn's algorithm).
    remaining = {task_id: set(deps) for task_id, deps in resolved.items()}
    while remaining:
        ready = [task_id for task_id, deps in remaining.items() if not deps]
        if not ready:
            raise ValueError("depends_on contains a cycle.")
        for task_id in ready:
            del remaining[task_id]
        for deps in remaining.values():
            deps.difference_update(ready)
    return resolved


class AgentRequest(BaseModel):
    task_id: UUID
    workflow_id: UUID
    task_type: str
    payload: dict[str, Any]
    context: dict[str, Any] = Field(default_factory=dict)


class AgentResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")

    task_id: UUID
    agent_name: str | None = None
    status: Literal["success", "error"]
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class TaskExecutionResult(BaseModel):
    task_id: UUID
    task_type: str
    agent_name: str
    status: Literal["success", "error", "skipped"]
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    attempts: int = 0
    duration_ms: float = 0.0
    started_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    completed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class TaskExecutionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task: TaskInput
    workflow_id: UUID | None = None
    context: dict[str, Any] = Field(default_factory=dict)


class LocationInput(BaseModel):
    """A place chosen on the map. BuildWise currently covers Egypt only."""

    model_config = ConfigDict(extra="forbid")

    lat: float = Field(ge=21.5, le=31.9, description="Latitude (Egypt: 21.5 to 31.9).")
    lng: float = Field(ge=24.5, le=37.0, description="Longitude (Egypt: 24.5 to 37.0).")
    address: str | None = Field(default=None, max_length=300)


class CostAssumptions(BaseModel):
    """Costs the agents do not estimate. Anything left empty falls back to the report agent's defaults."""

    model_config = ConfigDict(extra="forbid")

    land_price_egp: float | None = Field(default=None, ge=0, le=1e12)
    finishing_per_m2_egp: float | None = Field(default=None, ge=0, le=1e6)
    mep_pct: float | None = Field(default=None, ge=0, le=100)        # electrical, plumbing, lifts (% of structure)
    permits_pct: float | None = Field(default=None, ge=0, le=50)     # licences and fees (% of structure)
    financed_share_pct: float | None = Field(default=None, ge=0, le=100)  # share of the cost paid by a loan


class WorkflowRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    project_id: str | None = None
    tasks: list[TaskInput] = Field(min_length=1, max_length=20)
    include_report: bool = True
    location: LocationInput | None = None
    # What the client can actually spend. The report compares it with the estimated budget.
    client_budget_egp: float | None = Field(default=None, gt=0, le=1e12)
    max_workers: int | None = Field(default=None, ge=1)
    max_p80_days: float | None = Field(default=None, gt=0)
    max_delivery_days: float | None = Field(default=None, ge=0)
    delay_cost_per_day_egp: float | None = Field(default=None, ge=0)
    # When given, the report adds finishing, MEP, permits, land and financing to the structure budget.
    cost_assumptions: CostAssumptions | None = None

    @model_validator(mode="after")
    def task_ids_must_be_unique(self):
        ids = [task.task_id for task in self.tasks]
        if len(ids) != len(set(ids)):
            raise ValueError("Each task in a workflow must have a unique task_id.")
        resolve_dependencies(self.tasks)  # validates references and cycles
        return self


class WorkflowSummary(BaseModel):
    workflow_id: UUID
    project_id: str | None = None
    status: Literal["completed", "partially_completed", "failed"]
    total_tasks: int
    completed_tasks: int = 0
    successful_tasks: int
    failed_tasks: int
    skipped_tasks: int = 0
    report_status: Literal["success", "error", "skipped"]
    started_at: datetime
    completed_at: datetime
    duration_ms: float


class WorkflowResult(BaseModel):
    workflow_id: UUID
    summary: WorkflowSummary
    task_results: list[TaskExecutionResult]
    report_result: TaskExecutionResult | None = None


class AgentHealth(BaseModel):
    agent_key: str
    agent_name: str
    configured: bool
    healthy: bool
    status: Literal["healthy", "unhealthy", "not_configured"]
    url: str | None = None
    detail: str | None = None


class AgentDirectoryItem(BaseModel):
    agent_key: str
    agent_name: str
    supported_task: str
    configured: bool
    url: str | None = None

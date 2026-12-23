import asyncio
import logging
import time
from datetime import datetime, timezone
from uuid import UUID, uuid4

import httpx
from pydantic import ValidationError

from app.config import Settings
from app.models import (
    AgentHealth, AgentRequest, AgentResponse, TaskExecutionResult, TaskInput,
    WorkflowRequest, WorkflowResult, WorkflowSummary, resolve_dependencies,
)
from app.registry import AgentRegistry
from app.storage import WorkflowStore

logger = logging.getLogger("buildwise.orchestrator")


class MainOrchestrator:
    def __init__(self, settings: Settings, registry: AgentRegistry,
                 store: WorkflowStore, http_client: httpx.AsyncClient,
                 location_analyzer=None):
        self.settings = settings
        self.registry = registry
        self.store = store
        self.http = http_client
        self.location_analyzer = location_analyzer
        self._semaphore = asyncio.Semaphore(max(1, settings.max_concurrent_tasks))

    async def _call_agent(self, agent, request: AgentRequest, task_type: str) -> TaskExecutionResult:
        started_at = datetime.now(timezone.utc)
        started_clock = time.perf_counter()
        if not agent.base_url:
            return TaskExecutionResult(
                task_id=request.task_id, task_type=task_type, agent_name=agent.name,
                status="error", error=f"{agent.name} API is not configured.", attempts=0,
                started_at=started_at, completed_at=datetime.now(timezone.utc),
            )

        max_attempts = max(1, self.settings.max_retries)
        last_error = "Agent request failed."
        last_metadata: dict = {}
        attempts = 0
        for attempt in range(1, max_attempts + 1):
            attempts = attempt
            try:
                # The semaphore limits concurrent calls only; it is released while waiting to retry.
                async with self._semaphore:
                    response = await self.http.post(
                        f"{agent.base_url}/execute",
                        json=request.model_dump(mode="json"),
                        timeout=self.settings.request_timeout_seconds,
                    )
                response.raise_for_status()
                agent_response = AgentResponse.model_validate(response.json())
                last_metadata = agent_response.metadata
                if agent_response.task_id != request.task_id:
                    raise ValueError("Agent response task_id does not match the submitted task_id.")
                if agent_response.status == "error":
                    last_error = agent_response.error or "Agent reported an execution error."
                    break
                return TaskExecutionResult(
                    task_id=request.task_id, task_type=task_type, agent_name=agent.name,
                    status="success", data=agent_response.data,
                    metadata=agent_response.metadata, attempts=attempts,
                    duration_ms=round((time.perf_counter() - started_clock) * 1000, 2),
                    started_at=started_at, completed_at=datetime.now(timezone.utc),
                )
            except httpx.HTTPStatusError as exc:
                code = exc.response.status_code
                last_error = f"Agent returned HTTP {code}."
                if 400 <= code < 500 and code != 429:
                    break
            except httpx.TimeoutException:
                last_error = "The agent did not respond in time."
            except httpx.ConnectError:
                last_error = "Could not connect to the agent."
            except httpx.NetworkError:
                last_error = "Network error while contacting the agent."
            except ValidationError as exc:
                # Report only field names and reasons, never the agent's raw values.
                problems = "; ".join(
                    f"{'.'.join(str(part) for part in err['loc']) or 'response'}: {err['msg']}"
                    for err in exc.errors()
                )
                last_error = f"Invalid agent response: {problems}"
                break
            except ValueError as exc:
                last_error = f"Invalid agent response: {exc}"
                break
            except httpx.RequestError as exc:
                last_error = f"Agent request failed ({type(exc).__name__})."
            except Exception:
                logger.exception("Unexpected error while calling %s", agent.name)
                last_error = "Unexpected internal orchestration error."
                break
            if attempt < max_attempts:
                await asyncio.sleep(self.settings.retry_base_delay_seconds * (2 ** (attempt - 1)))

        logger.warning("Task failed workflow=%s task=%s agent=%s: %s",
                       request.workflow_id, request.task_id, agent.name, last_error)
        return TaskExecutionResult(
            task_id=request.task_id, task_type=task_type, agent_name=agent.name,
            status="error", error=last_error, metadata=last_metadata, attempts=attempts,
            duration_ms=round((time.perf_counter() - started_clock) * 1000, 2),
            started_at=started_at, completed_at=datetime.now(timezone.utc),
        )

    async def execute_task(self, task: TaskInput, workflow_id: UUID,
                           context: dict | None = None) -> TaskExecutionResult:
        agent = self.registry.get(task.task_type)
        request = AgentRequest(task_id=task.task_id, workflow_id=workflow_id,
                               task_type=task.task_type, payload=task.payload,
                               context=context or {})
        return await self._call_agent(agent, request, task.task_type)

    async def check_agent_health(self, agent_key: str) -> AgentHealth:
        agent = self.registry.get(agent_key)
        if not agent.base_url:
            return AgentHealth(agent_key=agent.key, agent_name=agent.name,
                               configured=False, healthy=False, status="not_configured",
                               detail="Agent URL has not been configured.")
        try:
            response = await self.http.get(f"{agent.base_url}/health",
                                           timeout=min(self.settings.request_timeout_seconds, 5.0))
            response.raise_for_status()
            return AgentHealth(agent_key=agent.key, agent_name=agent.name,
                               configured=True, healthy=True, status="healthy", url=agent.base_url)
        except Exception as exc:
            logger.warning("Health check failed for %s: %s", agent.name, type(exc).__name__)
            return AgentHealth(agent_key=agent.key, agent_name=agent.name,
                               configured=True, healthy=False, status="unhealthy",
                               url=agent.base_url, detail="Agent health check failed.")

    async def health_report(self) -> list[AgentHealth]:
        return await asyncio.gather(*(self.check_agent_health(a.key) for a in self.registry.all()))

    async def _location_context(self, location) -> dict:
        """Facts about the chosen place for the agents. Never fails the workflow."""
        if self.location_analyzer is None:
            return {"status": "unavailable", "lat": location.lat, "lng": location.lng}
        try:
            analysis = await self.location_analyzer.analyze(location.lat, location.lng, location.address)
            return {"status": "ok", **analysis}
        except Exception:
            logger.exception("Location analysis failed")
            return {"status": "unavailable", "lat": location.lat, "lng": location.lng}

    async def run_workflow(self, request: WorkflowRequest) -> WorkflowResult:
        workflow_id = uuid4()
        started_at = datetime.now(timezone.utc)
        started_clock = time.perf_counter()
        task_results: list[TaskExecutionResult] = []
        report_result = None
        report_status = "skipped"

        def snapshot(status: str, completed: bool = False) -> dict:
            """Same shape as the final WorkflowResult, so readers handle one format."""
            successful = sum(r.status == "success" for r in task_results)
            failed = sum(r.status == "error" for r in task_results)
            skipped = sum(r.status == "skipped" for r in task_results)
            return {
                "workflow_id": str(workflow_id),
                "summary": {
                    "workflow_id": str(workflow_id),
                    "project_id": request.project_id,
                    "status": status,
                    "total_tasks": len(request.tasks),
                    "completed_tasks": len(task_results),
                    "successful_tasks": successful,
                    "failed_tasks": failed,
                    "skipped_tasks": skipped,
                    "report_status": report_status,
                    "started_at": started_at.isoformat(),
                    "completed_at": datetime.now(timezone.utc).isoformat() if completed else None,
                    "duration_ms": round((time.perf_counter() - started_clock) * 1000, 2),
                },
                "task_results": [r.model_dump(mode="json") for r in task_results],
                "report_result": report_result.model_dump(mode="json") if report_result else None,
            }

        self.store.save(workflow_id, "running", snapshot("running"))

        # Shared by every agent call: project id plus (optional) facts about the chosen location.
        base_context: dict = {"project_id": request.project_id}
        if request.location is not None:
            base_context["location"] = await self._location_context(request.location)

        dependencies = resolve_dependencies(request.tasks)
        finished = {task.task_id: asyncio.Event() for task in request.tasks}
        results_by_id: dict = {}
        task_by_id = {task.task_id: task for task in request.tasks}

        async def run_task(task: TaskInput):
            """Wait for dependencies, then run (or skip) the task and record its result."""
            try:
                dependency_ids = dependencies[task.task_id]
                for dependency_id in dependency_ids:
                    await finished[dependency_id].wait()
                unmet = [d for d in dependency_ids
                         if d not in results_by_id or results_by_id[d].status != "success"]
                if unmet:
                    names = ", ".join(task_by_id[d].task_type for d in unmet)
                    now = datetime.now(timezone.utc)
                    result = TaskExecutionResult(
                        task_id=task.task_id, task_type=task.task_type,
                        agent_name=self.registry.get(task.task_type).name, status="skipped",
                        error=f"Skipped because a task it depends on did not succeed: {names}.",
                        attempts=0, started_at=now, completed_at=now,
                    )
                else:
                    context = dict(base_context)
                    if dependency_ids:
                        context["previous_results"] = {
                            task_by_id[d].task_type: {
                                "task_id": str(d),
                                "data": results_by_id[d].data,
                                "metadata": results_by_id[d].metadata,
                            }
                            for d in dependency_ids
                        }
                    result = await self.execute_task(task, workflow_id, context=context)
                results_by_id[task.task_id] = result
                task_results.append(result)
                self.store.save(workflow_id, "running", snapshot("running"))
            finally:
                finished[task.task_id].set()  # never leave dependents waiting forever

        try:
            # Wait for every task before reacting to an error, so no background task can
            # overwrite the saved state after the workflow has been marked failed.
            outcomes = await asyncio.gather(*(run_task(task) for task in request.tasks),
                                            return_exceptions=True)
            for outcome in outcomes:
                if isinstance(outcome, BaseException):
                    raise outcome
            # Keep request order stable for the report and API response.
            result_by_id = {result.task_id: result for result in task_results}
            task_results = [result_by_id[task.task_id] for task in request.tasks]
            successful = sum(r.status == "success" for r in task_results)
            failed = sum(r.status == "error" for r in task_results)
            skipped = sum(r.status == "skipped" for r in task_results)

            if request.include_report and successful > 0:
                report_agent = self.registry.get("report")
                report_request = AgentRequest(
                    task_id=uuid4(), workflow_id=workflow_id, task_type="report",
                    payload={"project_id": request.project_id, "workflow_id": str(workflow_id),
                             "client_budget_egp": request.client_budget_egp,
                             "max_p80_days": request.max_p80_days,
                             "max_workers": request.max_workers,
                             "max_delivery_days": request.max_delivery_days,
                             "delay_cost_per_day_egp": request.delay_cost_per_day_egp,
                             "cost_assumptions": (request.cost_assumptions.model_dump(exclude_none=True)
                                                  if request.cost_assumptions else None),
                             "task_results": [r.model_dump(mode="json") for r in task_results]},
                    context=dict(base_context),
                )
                report_result = await self._call_agent(report_agent, report_request, "report")
                report_status = report_result.status
            elif request.include_report:
                report_status = "skipped"

            all_ok = failed == 0 and skipped == 0 and (not request.include_report or report_status == "success")
            any_ok = successful > 0 or report_status == "success"
            workflow_status = "completed" if all_ok else ("partially_completed" if any_ok else "failed")
            completed_at = datetime.now(timezone.utc)
            summary = WorkflowSummary(
                workflow_id=workflow_id, project_id=request.project_id, status=workflow_status,
                total_tasks=len(task_results), completed_tasks=len(task_results),
                successful_tasks=successful, failed_tasks=failed, skipped_tasks=skipped,
                report_status=report_status, started_at=started_at, completed_at=completed_at,
                duration_ms=round((time.perf_counter() - started_clock) * 1000, 2),
            )
            result = WorkflowResult(workflow_id=workflow_id, summary=summary,
                                    task_results=task_results, report_result=report_result)
            self.store.save(workflow_id, workflow_status, result.model_dump(mode="json"))
            return result
        except BaseException:
            # Includes cancellation (e.g. client disconnect): never leave a workflow stuck as "running".
            logger.error("Workflow %s aborted", workflow_id, exc_info=True)
            try:
                self.store.save(workflow_id, "failed", snapshot("failed", completed=True))
            except Exception:
                logger.exception("Could not save the failed state of workflow %s", workflow_id)
            raise

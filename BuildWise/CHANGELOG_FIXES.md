# BuildWise Orchestrator — integration fixes

## Applied and tested

- Agent response `agent_name` is optional; the registry's canonical name is used in the orchestrator result.
- Agent response `task_id` is required and must exactly match the submitted task ID.
- `.env` is loaded from the project root, not the shell's current working directory.
- Relative SQLite database paths resolve from the project root.
- CORS uses a configurable origin allowlist instead of wildcard access.
- `/tasks/execute` accepts and forwards a `context` object.
- A report is skipped when all specialist tasks fail.
- Workflow snapshots are persisted at start and after each specialist task completes.
- Added `GET /workflows` for recent workflow snapshots.
- Shared agent-call/retry/response-validation logic is used by specialist and report agents.
- Agent response metadata is preserved in task results.
- Maximum workflow size is 20 tasks; duplicate task IDs are rejected.
- Execution endpoints support optional `X-API-Key` protection when `BUILDWISE_API_KEY` is configured.
- Error responses from downstream HTTP failures no longer include raw response bodies; health-check errors are sanitized.
- README and project structure documentation updated.

## Second review

- API key now also protects `GET /workflows` and `GET /workflows/{id}`; `/agents` and health endpoints hide agent URLs without the key. Key comparison is constant-time.
- Running snapshots and final results share one shape (`workflow_id`, `summary`, `task_results`, `report_result`); `summary.completed_tasks` shows progress.
- A workflow interrupted by an unexpected error or cancellation is saved as `failed` instead of staying `running`.
- SQLite connections are always closed (a leftover handle locks `buildwise.db` on Windows); `updated_at` uses microsecond precision so "most recent" ordering is correct.
- Concurrency slot is released while waiting between retries.
- Timeout, connection and network failures give readable messages; invalid agent responses report field names only, never the agent's raw values; metadata from agent error responses is kept.
- New dashboard (black style) with an API key field; 7 new tests (21 total).

## Third round: team-ready

- `depends_on` between tasks (by task type or task_id): ordered execution, results passed in `context.previous_results`, dependents skipped when a dependency fails, cycle and reference validation. Independent tasks still run in parallel.
- New `skipped` task status and `summary.skipped_tasks`.
- `mock_agents/` (8 fake agents, `python -m mock_agents`), `agent_template/`, `docs/AGENT_CONTRACT.md`, `examples/full_pipeline.json`.
- Dashboard: recent workflows table, average response time per agent, "Load full example".
- GitHub Actions workflow runs the tests; README rewritten for teammates.

## Not claimed as complete

- The orchestrator does not decide which agent depends on which: each request chooses its `depends_on`. `examples/full_pipeline.json` is only a suggestion until the team agrees on the real order and payload formats.
- `BUILDWISE_API_KEY` is optional for local development. It must be configured before exposing execution endpoints outside a trusted local environment.
- The application limits task count and concurrent outbound calls, but does not implement a distributed/per-user rate limiter. Add infrastructure/API-gateway rate limiting before public deployment.
- The tests use mocked HTTP agents; live integration with teammates' APIs remains pending until their endpoints and payload contracts are available.

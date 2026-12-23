# BuildWise Main Orchestrator

The central service of BuildWise, a multi-agent system for planning construction projects in Egypt.
It receives a request, sends each task to the right specialist agent, passes results from one agent to the next, collects everything, and asks the report agent for a final report. It also serves a dashboard.

```text
 Dashboard / client ──▶ Orchestrator ──▶ Property · Investment · Planning · Workforce
                            │              Budget · Risk · Material  (specialist agents)
                            └──────────▶ Decision & Report agent
```


## v4 quick start (clean machine)
```bash
python -m venv .venv && source .venv/bin/activate       # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r buildwise_agents_split/agents_split/requirements.txt
cp .env.example .env                                     # then edit; never commit it
buildwise_agents_split/agents_split/run_all.sh &         # Windows: run_all.bat   (ports 9101-9108, ~10 s to load)
uvicorn app.main:app --port 8000
python -m pytest                                         # add BUILDWISE_LIBRARY_DIR=<original library> for data-integrity tests
```
Rebuild the production tables from the original library: `python tools/build_production_data.py --library <.../FINAL_PRO_AGENT/FINAL_PRO_AGENT>`.
See `reports/` for the audit results, `CHANGELOG.md` for every change.

## Quick start (no teammates' agents needed)

Requires Python 3.11 or newer.

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

copy .env.mock.example .env        # points the orchestrator at the fake agents
python -m mock_agents              # terminal 1: starts 8 fake agents on ports 9001-9008
uvicorn app.main:app --reload      # terminal 2: starts the orchestrator
```

Open <http://127.0.0.1:8000/dashboard/>, press **Load full example**, then **Run workflow**.
API docs are at <http://127.0.0.1:8000/docs>. On macOS/Linux use `source .venv/bin/activate` and `cp`.

## For teammates: build your agent

1. Copy `agent_template/` and fill in `run_agent()`.
2. Read [`docs/AGENT_CONTRACT.md`](docs/AGENT_CONTRACT.md) (request, response, errors, retries).
3. Run your agent on its own port and test it with the `curl` examples in `agent_template/README.md`.
4. Put your URL in `.env` (for example `BUILDWISE_BUDGET_AGENT_URL=http://127.0.0.1:9101`), restart the orchestrator, and run a workflow from the dashboard. Agents you have not set a URL for stay "Not set up" and everything else keeps working.

## Running a workflow

`POST /workflows/run` takes a list of tasks. Tasks with no `depends_on` run at the same time. A task with `depends_on` waits for those tasks, then receives their results in `context.previous_results`. If a task fails, the tasks that depend on it are marked `skipped` and independent tasks still finish.

```json
{
  "project_id": "BW-DEMO-001",
  "tasks": [
    {"task_type": "property", "payload": {"location": "New Cairo, Egypt", "land_area_m2": 600}},
    {"task_type": "planning", "depends_on": ["property"]},
    {"task_type": "budget",   "depends_on": ["planning"]}
  ]
}
```

- `depends_on` entries are a task type that appears once in the workflow (such as `"property"`) or a `task_id`.
- `payload` may be empty only for tasks that have `depends_on`.
- [`examples/full_pipeline.json`](examples/full_pipeline.json) is a suggested order for all seven agents. The team can change it; the orchestrator does not assume any order.
- The final status is `completed`, `partially_completed` or `failed`. The report is requested only if at least one task succeeded.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | Service information |
| GET | `/health` | Overall agent health |
| GET | `/agents` | Agent directory |
| GET | `/agents/health` | Individual health checks |
| POST | `/tasks/execute` | Run one task (optional `context`; no `depends_on`) |
| POST | `/workflows/run` | Run up to 20 tasks and optionally request a report |
| GET | `/workflows` | Recent workflows (`?limit=20`, newest first) |
| GET | `/workflows/{workflow_id}` | One workflow |

Saved workflows (running or finished) always have the same shape: `workflow_id`, `summary`, `task_results`, `report_result`. A workflow interrupted by an unexpected error is saved as `failed`.

## Configuration

Copy `.env.example` to `.env`. The file is read from the project folder, whichever folder you start the server from, and is ignored by git. Never commit it.

| Variable | Meaning |
|---|---|
| `BUILDWISE_<AGENT>_AGENT_URL` | Base URL of each agent (`PROPERTY`, `INVESTMENT`, `PLANNING`, `WORKFORCE`, `BUDGET`, `RISK`, `MATERIAL`, `REPORT`) |
| `BUILDWISE_REQUEST_TIMEOUT_SECONDS` | Wait per attempt (default 20) |
| `BUILDWISE_MAX_RETRIES` | Attempts per task (default 3) |
| `BUILDWISE_MAX_CONCURRENT_TASKS` | Parallel calls to agents (default 8) |
| `BUILDWISE_MAX_WORKFLOW_TASKS` | Tasks per workflow (default 20, hard cap 20) |
| `BUILDWISE_DATABASE_PATH` | SQLite file (default `buildwise.db` in the project folder) |
| `BUILDWISE_CORS_ORIGINS` | Comma-separated allowed browser origins |
| `BUILDWISE_API_KEY` | Optional. If set, send it as `X-API-Key` on `/tasks/execute`, `/workflows/run`, `/workflows` and `/workflows/{id}`. Without it, `/agents` and the health endpoints hide agent URLs. The dashboard has an API key field. |

Before exposing the service beyond your own machine: set `BUILDWISE_API_KEY`, use HTTPS, and add rate limiting at your gateway.

## Using the dashboard

Open the **Workflows** section, fill in the *New project analysis* form (location, project type, land area, floors and, optionally, your available budget) and press **Analyze project**. The report states the decision, ROI, estimated budget and whether your budget covers it. Advanced users can edit the task JSON under "Advanced".

## Costs the agents do not estimate

The agents estimate the **structure** (materials + labour). The *Cost assumptions* in the dashboard add finishing, electrical/plumbing/lifts, permits, land and (optionally) bank financing, so the ROI and the comparison with your budget use the **full project cost**. The defaults are rough starting points: replace them with your own numbers, and always enter the land price.

Material price imports (`--import-csv materials`) must use `material_id` = `cement`, `steel`, `sand` or `bricks`, the same unit as the agent (ton, ton, m3, piece) and the governorate spelled as in the live tables (e.g. `القاهرة`).

## Deployment (Docker)

```bash
echo "BUILDWISE_API_KEY=$(python -c 'import secrets; print(secrets.token_urlsafe(32))')" > .env
docker compose up --build        # dashboard at http://localhost:8000/dashboard/
```
`docker compose` refuses to start without the key, and the app refuses to start in production mode with a short one. If `data_production/` belongs to another user, the refresher container runs as root so it can write `data_production/live/`.

## Live data (FX, inflation, weather, wages)

Agents only *read* live tables; one refresh job writes them.

```bash
python tools/refresh_live_data.py             # FX + macro + weather -> data_production/live/   (cron: 0 */6 * * *)
python tools/refresh_live_data.py --status    # age of each source
python tools/refresh_live_data.py --import-csv wages wages.csv --verification third_party_verified
```
Wage CSV columns: `trade, skill_level, governorate, daily_wage_egp, observed_at` (trade names as in the workforce data, e.g. `عامل بناء`).
Without live data every agent behaves exactly as before. Notes: Open-Meteo's free tier is non-commercial (credit "Weather data by Open-Meteo.com"); the FX rate is third-party, not the official CBE rate.

## Tests

```powershell
python -m pytest -q
```

The tests use mocked HTTP, so they need no running agents. GitHub Actions runs them on every push and pull request.

## Project layout

```text
app/                  orchestrator: API, scheduling, retries, storage, dashboard (app/static)
agent_template/       starter code for a new agent
mock_agents/          fake agents for local development
docs/AGENT_CONTRACT.md  the rules every agent follows
examples/             sample workflow requests
tests/                automated tests
```


## Location analysis

Pick a place on the dashboard map, see nearby services, development signals and an indicative score, and optionally
send the place to all agents with the workflow. Setup and rules: `docs/LOCATION.md`.

## Operations research

Every agent now adds optimisation or simulation results: critical path and schedule risk, crew levelling, cheapest suppliers under a
delivery deadline, ROI and budget simulations, and a budget-constrained property portfolio. They appear in the
"Operations research" section of the project report. Methods, inputs and limits: `docs/OPERATIONS_RESEARCH.md`.

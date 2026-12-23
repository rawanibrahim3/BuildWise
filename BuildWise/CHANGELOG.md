# v5 – review & hardening
See reports/FIX_REPORT.md: unified eligible-market-price rule (Material = Budget), missing-quote reporting, duplicate-quote handling, input validation, secrets removed, Docker healthchecks.

# Changelog

## Unreleased - usage analytics and development report
- New **admin page** `/admin/` with the **Usage & insights** section (it is no longer on the public dashboard). It opens by itself on the computer running the server; from other computers it asks for `BUILDWISE_ADMIN_KEY` (16+ characters; requests through a proxy/Docker never count as local). `/analytics/summary` is protected the same way. The same section also appears as an **Insights tab inside the dashboard, only for the admin** (`GET /analytics/check` answers 200 only on the server's computer or with the admin key; nobody else gets the tab or the markup). The public dashboard keeps its old look; the API-key box is hidden unless the server has `BUILDWISE_API_KEY` set (new public `GET /config`). Shared CSS moved to `app/static/base.css` (no visual change).
- Usage & insights section: visitors, sessions, operations, people who ran operations, ratings, success rate, searches; visitors/operations per day (hover + table view), visitor journey (visited > searched > analysed > rated), new vs returning, devices; **most searched places** (ranked list and map); ratings with distribution and comments; operations by outcome and decision; per-agent performance from the saved runs.
- New **development report** (`app/analytics.py`): readiness score (0-100, only over categories that have data) and prioritised findings, each quoting the number it comes from, with "what to develop" and effort. English and Arabic. Export: print/PDF, CSV, copy as text.
- New tables in `buildwise.db`: `visits`, `operations`, `searches`, `ratings`. Existing workflows and locations are backfilled into `operations`/`searches` at start-up.
- New endpoints: `POST /track/visit` (public, rate-limited, no IP or user agent stored), `POST /ratings` (API key if enabled), `GET /analytics/summary?days=&include_demo=&lang=` (API key if enabled). `/location/search`, `/location/analyze` and `/workflows/run` now log the operation, using the `X-Visitor-Id` header the dashboard sends.
- Star rating box under every project report and place report.
- `tools/seed_demo_analytics.py` adds clearly flagged DEMO rows (`--clear` removes them); the dashboard shows a banner and a switch while they are included.
- 9 new tests in `tests/test_analytics.py`.

## Unreleased - operations research and report redesign
- New `_shared/bw_or.py`: CPM, Monte Carlo schedule risk, time-cost crashing, resource levelling, supplier Pareto frontier,
  supplier consolidation, exact knapsack. See `docs/OPERATIONS_RESEARCH.md`.
- Planning, Workforce, Material, Investment, Budget and Risk agents add OR keys; existing keys are unchanged.
- Dashboard: "Operations research" section in the project report and an "Optimization" box in the form.
- Location score: development weight is now 10 (was 30); services 80, data completeness 10 (total still 100).
- Location report redesigned (score ring, breakdown bars, service cards).

# CHANGELOG – v4.1 (live data wired into the agents)

## Added
- `_shared/bw_live.py`: read-only bridge to `BuildWise_Live_Data_Tools`. Every value carries `is_live / source / as_of`; if the tools or tables are missing it falls back silently to the previous behaviour.
- `tools/refresh_live_data.py`: the only component that calls the internet (FX, World Bank macro, Open-Meteo 7-day weather, CSV imports). Writes to `data_production/live/`. `run_all.sh|bat` start it in the background (`BUILDWISE_LIVE_REFRESH=0` to skip).
- Workforce / Budget: imported live wages replace the placeholder for mapped trades (mason, carpenter, steel_fixer) only if recent (<= 90 days) and within 0.5x-3x of the placeholder. `laborer` has no matching trade and stays a placeholder. Each trade row says where its wage came from.
- Investment: `live_context` + `cost_inflation_stress` (downside: cost grows with latest annual inflation, prices flat). `roi_pct` is unchanged.
- Risk: live 7-day weather alerts (heat >= 40 C, rain >= 20 mm, wind >= 50 km/h) add a *medium* risk at most; the inflation risk now quotes the live CPI figure as evidence (rule unchanged).
- Report: Arabic lines for USD/EGP (flagged live / not live / not the official CBE rate), inflation, an inflation stress scenario on the report's own budget, and weather alerts; new key `live_data`.
- Dashboard (`app/static/index.html`): new **Live data** section (USD/EGP, inflation, lending rate, last refresh, each marked Live / Not up to date / No data) and a readable **decision card** (decision, ROI, budget, risk, duration, Arabic summary in RTL, warnings) above the raw JSON, which is now collapsible. New endpoint `GET /live/status` (API-key protected) backed by `app/live.py`; `pandas` added to the root `requirements.txt` because the orchestrator now reads the live tables.
- **Project form** in the dashboard (replaces the raw JSON box as the main input): location, project type, land area, floors, *your available budget*, plus optional sale price, build cost, duration and coverage. It validates the input, builds the task chain and runs it. The JSON editor is still there under "Advanced". Picking a place on the map fills the location field.
- **Client budget**: `client_budget_egp` on `WorkflowRequest` (> 0) is passed to the report agent, which compares it with the estimated budget (`budget_check`: shortfall / tight (< 10 % margin) / covered). A shortfall turns "proceed" into "review before proceeding"; a negative ROI still wins ("not recommended"). Shown as a KPI, a warning and the first Arabic summary line.
- **Full project cost**: new `cost_assumptions` on `WorkflowRequest` (land price, finishing per m2, MEP %, permits %, loan share). The report adds them to the agents' structure budget (`full_cost`, `total_project_cost_egp`), computes the ROI on that total, and compares the client budget with it. Defaults (finishing 4,000 EGP/m2, MEP 15 %, permits 3 %, loan 0 %) are rough starting points, shown and editable in the dashboard. Without `cost_assumptions` the old behaviour is unchanged. Financing = loan share x cost x live lending rate x duration x 0.5 (drawn gradually).
- **Export**: *Print / Save as PDF* (print stylesheet: white page, report only) and *Download CSV* (opens in Excel; spreadsheet-formula injection guarded).
- **Live material prices**: material agent uses imported non-synthetic prices (`material_id` = cement | steel | sand | bricks) if same unit, <= 60 days old, not expired and within 0.4-2.5x of the quote price.
- **Deployment**: `Dockerfile`, `docker-compose.yml` (app + agents + 6-hourly live-data refresher), `BUILDWISE_ENVIRONMENT=production` refuses to start without a 16+ character `BUILDWISE_API_KEY` (`app/security.py`). Not run here (no Docker).
- Fixed: the report crashed when the property result had the built area but no `floors`. The inflation stress scenario now uses the same cost as the ROI.
- **Review pass**: removed `app/process_data.py` (an unrelated script that read `users`/`products` tables from `/mnt/cloud-storage/cloud.db` and wrote to `/srv/shared/`; nothing referenced it); added `.github/workflows/tests.yml` (pytest + compose check); the cost model now ignores invalid numbers instead of crashing; the investment agent labels its ROI as indicative; `reports/` docs updated (live tools are no longer "not required").
- Dashboard restyled: dark theme with a lime accent (colour layer at the end of the stylesheet, chart colours in the JS); layout unchanged.
- Workforce now also reads the governorate from the planning result (needed to look up a governorate wage).
- 23 tests in `tests/test_live_data.py`, 10 in `tests/test_cost_model.py`, 6 in `tests/test_client_budget.py`.

## Not wired (and why)
- Material agent: live material prices need `material_id`; the quote tables are keyed by material name.
- Not yet run against the real APIs (only mocked responses with the real response shapes).

# CHANGELOG – v4 (post-development audit)

## Fixed
- Tests: hermetic settings (`tests/conftest.py`); no longer depend on a developer `.env`.
- Material & Budget agents: only *available* quotes; service-radius and catalog-stock rules; no cross-supplier price fallback; price-index comparison; governorate pass-through and warning.
- Planning agent: delay factor 1.000 → 1.053 (mean project-level ratio); passes governorate/city/type downstream.
- Risk agent: no arbitrary "most delayed phases" (median of zero-inflated data); names a phase only if it stands out.
- Investment agent: comparable property types, one row per property.
- Report agent: ROI > 100 % can no longer produce "proceed".
- `agents_split/requirements.txt`: added pandas. README-referenced `.env.example`, `.env.mock.example` created.

## Added
- `_shared/bw_common.py` (one implementation of normalisation, geography, eligibility, loaders).
- `data_production/` (9 tables) and `tools/build_production_data.py`, `tools/audit_data.py`, `tools/benchmark_agents.py`.
- New tests: 35 (business logic + data integrity). `run_all.sh`. Startup warning for an open API.
- Reports in `reports/`.

## Preserved
- All HTTP interfaces, agent output keys (new keys only added), folder layout, original data and `.git` history (untouched in the original upload).
- Agents fall back to the original library (`FINAL_PRO_AGENT/...`) if `data_production/` is missing.

## Removed from the production tree (kept in the original upload)
`.env` (secrets), `.git` (no HEAD – not a usable repository), `__pycache__`, `buildwise.db` (runtime state, auto-created),
`app/BuildWise_*.zip` (older update bundles; superseded – their contents match or pre-date the current files).
The 1.4 GB original dataset library is **not duplicated**; it stays in your original project.

# BuildWise – Architecture (v4)
```
Browser dashboard (app/static/index.html)
        │ HTTP
FastAPI Orchestrator (app/): workflows, SQLite store (buildwise.db), location analysis (OSM + optional Gemini)
        │ HTTP, retries, dependency ordering, X-API-Key optional
8 agents (buildwise_agents_split/agents_split/*_agent/main.py, ports 9101-9108)
   property → planning → material/budget/workforce → investment/risk → report
        │ import
_shared/bw_common.py  (normalize, governorates, supplier_serves, quote eligibility, loaders)
        │ read
data_production/*.csv (slim, validated)  ──fallback──▶  FINAL_PRO_AGENT/FINAL_PRO_AGENT/** (original library)
```
Data flow rule: an agent sees only the results of the tasks it depends on (`context.previous_results`). Location facts must therefore be passed along the chain (planning now does this).
Build data: `python tools/build_production_data.py --library <FINAL_PRO_AGENT/FINAL_PRO_AGENT>`; audit: `tools/audit_data.py`.
Run: orchestrator `uvicorn app.main:app`; agents `run_all.sh` / `run_all.bat`; tests `python -m pytest` (set `BUILDWISE_LIBRARY_DIR` to include the integrity tests).

## v4.1 additions
* **Live data**: `tools/refresh_live_data.py` is the only component that calls the internet; agents read the snapshot tables through `_shared/bw_live.py` (read-only, never raises, every value carries `is_live / source / as_of`).
* **Full project cost**: the report adds finishing, MEP, permits, land and financing (`cost_assumptions`) to the structure budget, computes the ROI on the total and compares it with the client's budget (`client_budget_egp`).
* **Dashboard**: project form, decision card with cost breakdown, live-data panel, print and CSV export; `GET /live/status`.
* **Deployment**: `Dockerfile`, `docker-compose.yml`; production mode refuses to start without a 16+ character API key.

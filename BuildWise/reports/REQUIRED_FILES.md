# Files required by the application
**Orchestrator:** `app/**` (incl. `app/static/index.html`), `requirements.txt`, `.env` (copy of `.env.example`; created by you, never shipped).
**Agents:** `buildwise_agents_split/agents_split/_shared/bw_common.py`, `*_agent/main.py` ×8, `requirements.txt`, `run_all.sh|bat`.
**Data (`data_production/`)** – required by the agents:
| File | Used by |
|---|---|
| agent_quotes.csv | material, budget |
| agent_properties.csv | property, investment |
| agent_phases.csv | planning, risk |
| agent_workforce_projects.csv, agent_workers.csv | workforce |
Not read by agents (deliverables for analysis/other consumers): best_offers_per_requirement.csv, supplier_performance.csv,
project_property_links_validated.csv, investment_cashflows_validated.csv.
If a required file is missing the agent falls back to the original library, then to documented placeholder values.
**Not required by the application:** `mock_agents/`, `agent_template/`, `tools/`, `tests/`, `reports/`.

**Optional, used when present (v4.1):** `BuildWise_Live_Data_Tools/` (FX, inflation, weather, imported wages and material prices) through `_shared/bw_live.py`; it reads `data_production/live/`, written by `tools/refresh_live_data.py`. Without it every agent falls back to its previous behaviour.

# Agent template

1. Copy this folder (for example to `agents/budget_agent/`) and edit `AGENT_NAME` and `run_agent()` in `main.py`.
2. Install and run:
   ```powershell
   pip install -r requirements.txt
   uvicorn main:app --port 9101
   ```
3. Test it by hand:
   ```powershell
   curl http://127.0.0.1:9101/health
   curl -X POST http://127.0.0.1:9101/execute -H "Content-Type: application/json" -d "{\"task_id\":\"11111111-1111-1111-1111-111111111111\",\"workflow_id\":\"22222222-2222-2222-2222-222222222222\",\"task_type\":\"budget\",\"payload\":{\"x\":1},\"context\":{}}"
   ```
4. Give your URL to the orchestrator owner (or set it in `.env`). Read `docs/AGENT_CONTRACT.md` for the rules.

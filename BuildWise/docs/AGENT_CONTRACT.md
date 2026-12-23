# Agent contract

Every BuildWise agent is a small web service. The orchestrator calls it; it never calls the orchestrator.
Start from `agent_template/` and keep to the rules below.

> **ملخص بالعربي:** كل Agent هو سيرفر صغير (FastAPI) فيه endpointين: `GET /health` و`POST /execute`. الـ orchestrator بيبعتله `task_id` و`payload` و`context`، وإنتَ لازم ترجّع نفس الـ `task_id` مع `status` و`data`. لو الـ input غلط رجّع `status: "error"` مع رسالة واضحة (من غير ما السيرفر يقع). الـ Agent لازم يرد في أقل من 20 ثانية، ولازم يتحمل إنه يستلم نفس الطلب مرتين.

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Return HTTP 200 when the agent is ready. The orchestrator waits at most 5 seconds. |
| POST | `/execute` | Run one task. |

## Request: `POST /execute`

```json
{
  "task_id": "b3f6c0e4-6c1b-4f1f-9d58-2c3d5a1c9a10",
  "workflow_id": "0e9b4f0a-31f4-4f7c-8f56-7f0f6d1b8c55",
  "task_type": "budget",
  "payload": { "land_area_m2": 600, "floors": 5 },
  "context": {
    "project_id": "BW-DEMO-001",
    "previous_results": {
      "planning": { "task_id": "…", "data": { "duration_months": 14 }, "metadata": {} }
    }
  }
}
```

- `payload`: the input for your agent. The shape is agreed inside the team; the orchestrator passes it through untouched.
- `context.project_id`: the project this run belongs to (can be `null`).
- `context.previous_results`: only present when the task has `depends_on`. It is keyed by task type, for example `previous_results["planning"]["data"]`. Only tasks listed in `depends_on` appear here.
- `task_type` is one of `property`, `investment`, `planning`, `workforce`, `budget`, `risk`, `material` (and `report` for the report agent).

## Response

```json
{
  "task_id": "b3f6c0e4-6c1b-4f1f-9d58-2c3d5a1c9a10",
  "agent_name": "Budget Agent",
  "status": "success",
  "data": { "total_estimate_egp": 18500000 },
  "error": null,
  "metadata": {}
}
```

| Field | Rule |
|---|---|
| `task_id` | **Required.** Must equal the `task_id` you received, otherwise the response is rejected. |
| `status` | **Required.** `"success"` or `"error"`. |
| `data` | A JSON **object** (not a list or string). Put your result here. |
| `error` | When `status` is `"error"`, say what is wrong and how to fix it. |
| `metadata` | Optional extras (model name, sources, confidence). Saved with the result. |
| `agent_name` | Optional. The orchestrator uses its own name for you. |

## Errors, timeouts and retries

- **Bad input or a business problem** → HTTP 200 with `status: "error"` and a clear `error`. The orchestrator does **not** retry this.
- **Your service crashed** → HTTP 5xx. The orchestrator retries (up to 3 attempts, with a short pause between them). So `/execute` must be safe to run twice for the same `task_id`.
- **HTTP 4xx** (except 429) is treated as final: no retry.
- **Timeout:** the orchestrator waits 20 seconds per attempt. If your work is slower, tell the orchestrator owner.
- A response that is not valid JSON, or does not match the shape above, is a failed task.
- The orchestrator does not send credentials to agents, so keep agents on `localhost` or a private network.

## The report agent

It receives all results of one workflow:

```json
{
  "task_type": "report",
  "payload": {
    "project_id": "BW-DEMO-001",
    "workflow_id": "…",
    "task_results": [
      { "task_id": "…", "task_type": "budget", "agent_name": "Budget Agent",
        "status": "success", "data": { }, "error": null, "metadata": { },
        "attempts": 1, "duration_ms": 120.5 }
    ]
  }
}
```

A task result's `status` is `success`, `error` or `skipped` (skipped means a task it depends on failed). Your report should say clearly which parts are missing.

## Checklist before you tell the team you are done

- [ ] `GET /health` returns 200.
- [ ] `POST /execute` returns the same `task_id`.
- [ ] Invalid input returns `status: "error"` with a helpful message, not a crash.
- [ ] You tested it with the `curl` example in `agent_template/README.md`.
- [ ] You tested it through the orchestrator (set your URL in `.env`, open the dashboard, run a workflow).


## Location context (optional)

When the workflow request includes `location`, every agent also receives `context.location` with nearby services,
development signals and an indicative score. See `docs/LOCATION.md`. Agents must handle `context.location`
being absent or `{"status": "unavailable"}`.

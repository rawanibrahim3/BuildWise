from typing import Any

from fastapi import FastAPI

# One port per agent. Matches .env.mock.example.
PORTS = {
    "property": 9001, "investment": 9002, "planning": 9003, "workforce": 9004,
    "budget": 9005, "risk": 9006, "material": 9007, "report": 9008,
}

NAMES = {
    "property": "Property Agent", "investment": "Investment Agent", "planning": "Project Planning Agent",
    "workforce": "Workforce Agent", "budget": "Budget Agent", "risk": "Risk Agent",
    "material": "Material Agent", "report": "Decision & Report Agent",
}


def sample_data(key: str, payload: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
    used = sorted((context.get("previous_results") or {}).keys())
    samples: dict[str, dict[str, Any]] = {
        "property": {"site_score": 82, "zoning": "residential", "land_area_m2": payload.get("land_area_m2", 600)},
        "investment": {"expected_roi_percent": 14.5, "payback_years": 6.2},
        "planning": {"duration_months": 14, "phases": ["foundation", "structure", "finishing"]},
        "workforce": {"workers_needed": 45, "engineers": 4, "foremen": 6},
        "budget": {"total_estimate_egp": 18_500_000, "contingency_percent": 8},
        "risk": {"risk_level": "medium", "top_risks": ["material price changes", "permit delays"]},
        "material": {"cement_tons": 320, "steel_tons": 85, "bricks": 120_000},
    }
    if key == "report":
        results = payload.get("task_results", [])
        return {
            "summary": f"Mock report covering {len(results)} task(s).",
            "task_statuses": {r.get("task_type", "?"): r.get("status", "?") for r in results},
        }
    data = dict(samples[key])
    if used:
        data["based_on"] = used  # shows that previous_results arrived
    return data


def make_app(key: str) -> FastAPI:
    app = FastAPI(title=f"Mock {NAMES[key]}")

    @app.get("/health")
    async def health():
        return {"status": "healthy", "agent": NAMES[key], "mock": True}

    @app.post("/execute")
    async def execute(body: dict[str, Any]):
        return {
            "task_id": body.get("task_id"),
            "agent_name": NAMES[key],
            "status": "success",
            "data": sample_data(key, body.get("payload") or {}, body.get("context") or {}),
            "error": None,
            "metadata": {"mock": True},
        }

    return app

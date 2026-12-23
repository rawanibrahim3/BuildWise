"""Budget Agent:  uvicorn main:app --port 9105
بيجمع الميزانية: عمالة + خامات + احتياطي + تكلفة التأخير.
لو نتايج الـ Workforce أو Material مش موجودة، بيحسبها بنفسه بدل ما يقف.
أسعار الخامات من عروض الموردين في داتا BuildWise V6 (synthetic) لو موجودة، وإلا من A.
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Budget Agent"

A = {
    "coverage_ratio": 0.6,           # نسبة البناء من الأرض
    "cost_per_m2_egp": 12000,        # تكلفة المتر لو مفيش تفاصيل
    "sale_price_per_m2_egp": 20000,
    "sellable_ratio": 0.8,
    "days_per_floor": 30,
    "foundation_days": 90,
    "finishing_days": 150,
    "work_days_per_month": 26,
    "contingency_ratio": 0.1,
    "trades": {  # اسم المهنة: (يوم عمل لكل م2، أجر اليوم)
        "mason": (0.35, 450), "carpenter": (0.25, 500),
        "steel_fixer": (0.20, 500), "laborer": (0.80, 300),
    },
    "materials": {  # اسم الخامة: (كمية لكل م2، سعر الوحدة، الوحدة)
        "cement": (0.35, 4000, "ton"), "steel": (0.045, 40000, "ton"),
        "sand": (0.45, 200, "m3"), "bricks": (60, 2, "piece"),
    },
}

# ---------------- الداتا ----------------
# v4: quote rules/loader are shared with the Material agent (_shared/bw_common.py).
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from bw_common import load_quotes_table, market_price, prepare_quotes, prev  # noqa: E402
import bw_or  # noqa: E402  (operations research toolkit)

try:  # live data is optional: the agent works exactly as before without it
    from bw_live import get_live, live_wage_for  # noqa: E402
except Exception:  # noqa: BLE001
    get_live = live_wage_for = None


def load_quotes():
    df, source = load_quotes_table()
    if df is None:
        print(f"[{AGENT_NAME}] quote data not found -> placeholder prices")
        return None
    # v5: ALL quotes are kept here; the shared ``market_price`` rule (the one the Material agent uses) decides
    # which count: available + in stock + inside the supplier's service radius.  Before, this agent used a
    # different (looser) median than the Material agent, so the two could price the same project differently.
    df = prepare_quotes(df)
    print(f"[{AGENT_NAME}] usable quotes: {len(df)} from {source}")
    return df


QUOTES = load_quotes()  # loaded once when the agent starts


def quote_price(material, unit, governorate=None):
    """Market price of the material (shared rule with the Material agent). Returns (price, source, basis)."""
    if QUOTES is None or QUOTES.empty:
        return None, None, None
    rows = QUOTES[(QUOTES["mat_key"] == material) & (QUOTES["unit_key"] == unit)]
    if rows.empty:
        return None, None, None
    mp = market_price(rows, governorate)
    if mp is None:
        return None, None, None
    return mp["price"], mp["source"], mp["basis"]
# ----------------------------------------


def val(payload, key, *sources):
    """الأولوية: payload ثم نتائج الـ agents السابقة ثم الافتراضات."""
    for source in (payload, *sources, A):
        if source.get(key) is not None:
            return source[key]
    raise ValueError(f"missing input: {key}")


def num(payload, key, *sources):
    try:
        x = float(val(payload, key, *sources))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"missing or invalid number: {key}") from exc
    if not 0 <= x < float("inf"):
        raise ValueError(f"{key} must be a positive number")
    return x


def labor_cost(p, c, area, governorate=None):
    """من الـ Workforce Agent لو موجود، وإلا نحسبها من A (مع الأجور الحية المستوردة لو موجودة)."""
    workforce = prev(c, "workforce")
    if p.get("labor_cost_egp") is not None or workforce.get("labor_cost_egp") is not None:
        return num(p, "labor_cost_egp", workforce), "workforce agent"
    total, live_used = 0.0, 0
    for trade, (per_m2, placeholder) in val(p, "trades").items():
        wage, src = (placeholder, "user input") if (p.get("trades") or live_wage_for is None) \
            else live_wage_for(trade, placeholder, governorate)
        live_used += src.startswith("live")
        total += area * per_m2 * wage
    return total, ("calculated (%d live wage(s), rest placeholder)" % live_used if live_used
                   else "calculated (placeholder wages)")


def materials_cost(p, c, area, governorate):
    """من الـ Material Agent لو موجود، وإلا نحسبها: الكمية من A × السعر من عروض الموردين.

    Returns (total, source, lines, warnings)."""
    material = prev(c, "material")
    if p.get("materials_cost_egp") is not None or material.get("materials_cost_egp") is not None:
        return (num(p, "materials_cost_egp", material), "material agent", [],
                list(material.get("data_quality_warnings") or []))
    lines, total, warnings = [], 0.0, []
    for name, (qty_per_m2, placeholder_price, unit) in val(p, "materials").items():
        price, source, basis = quote_price(name, unit, governorate)
        if price is None:
            price, source, basis = placeholder_price, "placeholder", "placeholder"
            warnings.append(f"{name}: no supplier quote in the data; priced with the placeholder "
                            f"{placeholder_price:,} EGP/{unit} (not a market price)")
        elif basis != "eligible":
            warnings.append(f"{name}: quotes exist but no supplier is eligible for {governorate or 'the site'}; "
                            "price is the median of available quotes")
        qty = area * qty_per_m2
        total += qty * price
        lines.append({"material": name, "quantity": round(qty, 1), "unit": unit,
                      "unit_price_egp": round(price), "cost_egp": round(qty * price),
                      "price_source": source, "price_basis": basis})
    return total, "calculated", lines, warnings


# Uncertainty of each cost block (assumptions, not measured): multipliers as (low, high, most likely)
COST_RISK = {"labor": (0.95, 1.20, 1.00), "materials": (0.95, 1.30, 1.05)}


def cost_risk(labor, materials, delay_cost, contingency, total, runs=3000):
    """Monte Carlo on the budget: how likely is the budget to be enough, and what contingency gives 80% confidence."""
    fixed = delay_cost

    def draw(rng):
        return (labor * rng.triangular(COST_RISK["labor"][0], COST_RISK["labor"][1], COST_RISK["labor"][2])
                + materials * rng.triangular(COST_RISK["materials"][0], COST_RISK["materials"][1],
                                             COST_RISK["materials"][2]) + fixed)

    sim = bw_or.simulate(draw, runs=runs)
    base_p80 = sim["p80"]
    enough = sum(1 for v in sim["values"] if v <= total) / len(sim["values"])
    return {"runs": sim["runs"], "cost_p50_egp": round(sim["p50"]), "cost_p80_egp": round(sim["p80"]),
            "cost_p90_egp": round(sim["p90"]),
            "confidence_current_budget": round(enough, 3),
            "contingency_now_egp": round(contingency),
            "multipliers": {k: list(COST_RISK[k]) for k in ("labor", "materials")},
            "contingency_for_p80_egp": round(max(0.0, base_p80 - (labor + materials + delay_cost))),
            "contingency_for_p90_egp": round(max(0.0, sim["p90"] - (labor + materials + delay_cost))),
            "assumption": f"labor x triangular{COST_RISK['labor']}, materials x triangular{COST_RISK['materials']} "
                          "(low, high, most likely); independent; contingency is the gap between the base cost and "
                          "the chosen percentile"}


def run_agent(p, c):
    plan, prop = prev(c, "planning"), prev(c, "property")
    area = num(p, "built_area_m2", plan, prop)
    if area <= 0:
        raise ValueError("built_area_m2 must be > 0")
    governorate = p.get("governorate") or prop.get("governorate") or plan.get("governorate")

    labor, labor_source = labor_cost(p, c, area, governorate)
    materials, materials_source, material_lines, quality_warnings = materials_cost(p, c, area, governorate)
    base = labor + materials
    contingency = base * num(p, "contingency_ratio")

    # التأخير بيزوّد أيام شغل العمال -> تكلفة عمالة زيادة (من نسبة التأخير في الـ Planning Agent)
    delay_factor = plan.get("delay_factor") or 1
    delay_cost = labor * max(0.0, float(delay_factor) - 1)

    total = base + contingency + delay_cost

    def pct(x):
        return round(x / total * 100, 1) if total else 0

    try:
        risk_sim = cost_risk(labor, materials, delay_cost, contingency, total)
    except (ValueError, TypeError) as exc:   # OR extras must never break the base result
        risk_sim = {"error": str(exc)}
    return {"cost_risk": risk_sim,
            "labor_cost_egp": round(labor), "labor_source": labor_source,
            "materials_cost_egp": round(materials), "materials_source": materials_source,
            "material_lines": material_lines,
            "data_quality_warnings": quality_warnings,
            "contingency_egp": round(contingency),
            "delay_cost_egp": round(delay_cost), "delay_factor": delay_factor,
            "total_budget_egp": round(total),
            "structure_budget_egp": round(total),   # same value, clearer name: labor + materials + contingency + delay only
            "cost_per_m2_egp": round(total / area),
            "breakdown_pct": {"labor": pct(labor), "materials": pct(materials),
                              "contingency": pct(contingency), "delay": pct(delay_cost)},
            "live_context": get_live().context() if get_live else {"available": False},
            "note": "excludes land, equipment, transport, permits and unlisted materials; "
                    "data is synthetic"}


class AgentRequest(BaseModel):
    task_id: UUID
    workflow_id: UUID
    task_type: str
    payload: dict[str, Any]
    context: dict[str, Any] = Field(default_factory=dict)


class AgentResponse(BaseModel):
    task_id: UUID
    agent_name: str
    status: Literal["success", "error"]
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


app = FastAPI(title=AGENT_NAME)


@app.get("/health")
def health():
    return {"status": "healthy", "agent": AGENT_NAME, "data_loaded": QUOTES is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
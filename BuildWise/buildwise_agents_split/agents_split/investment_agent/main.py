"""Investment Agent:  uvicorn main:app --port 9102
سعر بيع المتر بييجي من داتا BuildWise V6 (synthetic) لو موجودة، وإلا من A.
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Investment Agent"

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
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from bw_common import (PROJECT_TYPE_TO_PROPERTY_TYPES, find_production_dir, load_properties,  # noqa: E402
                       normalize, prev)
import bw_or  # noqa: E402  (operations research toolkit)

try:  # live data is optional: the agent works exactly as before without it
    from bw_live import INFLATION, get_live  # noqa: E402
except Exception:  # noqa: BLE001
    get_live = INFLATION = None


def load_prices():
    df, source = load_properties("02_INVESTMENT_AGENT")
    if df is None:
        print(f"[{AGENT_NAME}] property data not found -> using placeholder A")
        return None
    df = df.copy()
    df["estimated_price_per_m2_egp"] = pd.to_numeric(df["estimated_price_per_m2_egp"], errors="coerce")
    df = df.dropna(subset=["estimated_price_per_m2_egp"])
    df = df[df["estimated_price_per_m2_egp"] > 0]
    df["gov_key"] = df["governorate"].map(normalize)
    df["area_key"] = df["city_area"].map(normalize)
    print(f"[{AGENT_NAME}] loaded {len(df)} properties (one row each) from {source}")
    return df


PRICES = load_prices()  # loaded once when the agent starts


def price_from_data(governorate=None, city_area=None, project_type=None):
    """Median price per m2 for the area, restricted to comparable property types. Returns (price, source)."""
    if PRICES is None or PRICES.empty:
        return None, None
    rows, source = PRICES, "all areas"
    if governorate:
        g = rows[rows["gov_key"] == normalize(governorate)]
        if not g.empty:
            rows, source = g, f"governorate={g['governorate'].iloc[0]}"
            if city_area:
                c = g[g["area_key"] == normalize(city_area)]
                if not c.empty:
                    rows = c
                    source += f", city_area={c['city_area'].iloc[0]}"
    # v4: price a residential project from residential properties, not from land, shops and coastal units
    # (Cairo medians differ widely: land 20.8k, apartment 28.7k, villa 39.0k, coastal 44.1k EGP/m2).
    types = PROJECT_TYPE_TO_PROPERTY_TYPES.get(str(project_type or "residential").strip().lower()) \
        or PROJECT_TYPE_TO_PROPERTY_TYPES.get(str(project_type or ""))
    if types and "property_type" in rows.columns:
        t = rows[rows["property_type"].isin(types)]
        if len(t) >= 20:
            rows, source = t, source + f", types={'/'.join(types)}"
    return float(rows["estimated_price_per_m2_egp"].median()), f"{source} ({len(rows)} properties)"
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


# ---------------- Operations research ----------------
OR_A = {   # uncertainty ranges (assumptions, not measured): multipliers of the base estimate
    "cost_multiplier": (0.95, 1.30, 1.05),      # low, high, most likely: construction cost
    "price_multiplier": (0.85, 1.10, 1.00),     # low, high, most likely: sale price per m2
}


def roi_simulation(area, sellable_ratio, cost, sale_price, runs=3000):
    """Monte Carlo ROI: cost and sale price are uncertain (triangular).  Shows the spread, not a forecast."""
    c_lo, c_hi, c_mode = OR_A["cost_multiplier"]
    p_lo, p_hi, p_mode = OR_A["price_multiplier"]
    revenue_base = area * sellable_ratio * sale_price

    def draw(rng):
        c = cost * rng.triangular(c_lo, c_hi, c_mode)
        r = revenue_base * rng.triangular(p_lo, p_hi, p_mode)
        return (r - c) / c * 100

    sim = bw_or.simulate(draw, runs=runs)
    losses = sum(1 for v in sim["values"] if v < 0) / len(sim["values"])
    return {"runs": sim["runs"], "roi_pct_p10": round(sim["p10"], 1), "roi_pct_p50": round(sim["p50"], 1),
            "roi_pct_p90": round(sim["p90"], 1), "roi_pct_mean": round(sim["mean"], 1),
            "probability_of_loss": round(losses, 3),
            "break_even_sale_price_per_m2_egp": round(cost / (area * sellable_ratio)),
            "assumption": f"cost x triangular{OR_A['cost_multiplier']}, sale price x triangular{OR_A['price_multiplier']} "
                          "(low, high, most likely); independent"}


_PORTFOLIO = None


def portfolio_candidates():
    """Properties that have BOTH a price and a (synthetic) cash-flow scenario: cost, value = 3-year net income."""
    global _PORTFOLIO
    if _PORTFOLIO is not None:
        return _PORTFOLIO
    _PORTFOLIO = []
    prod = find_production_dir()
    if prod is None:
        return _PORTFOLIO
    try:
        cf = pd.read_csv(prod / "investment_cashflows_validated.csv", encoding="utf-8-sig",
                         usecols=["property_id", "investment_id", "noi_after_other_expenses_egp"])
        ln = pd.read_csv(prod / "project_property_links_validated.csv", encoding="utf-8-sig",
                         usecols=["property_id", "governorate", "city_area", "property_type",
                                  "estimated_sale_price_egp"]).drop_duplicates("property_id")
    except (OSError, ValueError):
        return _PORTFOLIO
    cf["noi"] = pd.to_numeric(cf["noi_after_other_expenses_egp"], errors="coerce")
    per_inv = cf.groupby(["property_id", "investment_id"])["noi"].sum().reset_index()      # 3-year NOI per scenario
    per_prop = per_inv.groupby("property_id")["noi"].mean().reset_index()
    df = per_prop.merge(ln, on="property_id")
    df["price"] = pd.to_numeric(df["estimated_sale_price_egp"], errors="coerce")
    df = df[(df["price"] > 0) & (df["noi"] > 0)]
    _PORTFOLIO = df.to_dict("records")
    return _PORTFOLIO


def portfolio_optimization(p):
    """Pick the set of properties that maximises 3-year net income within a budget (exact knapsack)."""
    budget = num(p, "portfolio_budget_egp")
    gov = p.get("portfolio_governorate")
    pool = portfolio_candidates()
    if gov:
        pool = [r for r in pool if normalize(r["governorate"]) == normalize(gov)]
    if not pool:
        return {"available": False, "reason": "no properties with both price and cash-flow data" +
                                              (f" in {gov}" if gov else "")}
    pool = sorted(pool, key=lambda r: r["noi"] / r["price"], reverse=True)[:600]   # keep the best yields
    items = [{"id": r["property_id"], "cost": float(r["price"]), "value": float(r["noi"]),
              "governorate": r["governorate"], "city_area": r["city_area"], "property_type": r["property_type"]}
             for r in pool]
    best = bw_or.knapsack(items, budget)
    # baseline: greedy by yield, the way people usually do it
    left, greedy_value, greedy_cost, greedy_n = budget, 0.0, 0.0, 0
    for it in items:
        if it["cost"] <= left:
            left -= it["cost"]
            greedy_value += it["value"]
            greedy_cost += it["cost"]
            greedy_n += 1
    sel = sorted(best["selected"], key=lambda i: i["value"] / i["cost"], reverse=True)
    return {"available": True, "budget_egp": round(budget), "governorate": gov,
            "candidates_considered": len(items),
            "selected_count": len(sel), "total_cost_egp": best["total_cost"],
            "three_year_net_income_egp": round(best["total_value"]),
            "annual_yield_pct": round(best["total_value"] / 3 / best["total_cost"] * 100, 1) if best["total_cost"] else 0,
            "unused_budget_egp": best["unused_budget"],
            "greedy_by_yield": {"selected_count": greedy_n, "total_cost_egp": round(greedy_cost),
                                "three_year_net_income_egp": round(greedy_value)},
            "gain_vs_greedy_egp": round(best["total_value"] - greedy_value),
            "top_selected": [{"property_id": i["id"], "governorate": i["governorate"], "city_area": i["city_area"],
                              "property_type": i["property_type"], "price_egp": round(i["cost"]),
                              "three_year_net_income_egp": round(i["value"])} for i in sel[:10]],
            "note": "cash flows are synthetic scenarios (not verified); the 600 highest-yield candidates are "
                    "searched; costs are rounded up to a grid of " f"{best['grid_egp']:,.0f} EGP so the budget is never exceeded"}


def run_agent(p, c):
    s = prev(c, "property")
    area = num(p, "built_area_m2", s)
    cost = area * num(p, "cost_per_m2_egp")

    # سعر البيع: من الـ payload لو المستخدم كتبه، وإلا من الداتا، وإلا من A
    if p.get("sale_price_per_m2_egp") is not None:
        sale_price, price_source = num(p, "sale_price_per_m2_egp"), "user input"
    else:
        sale_price, price_source = price_from_data(
            p.get("governorate") or s.get("governorate"),
            p.get("city_area") or s.get("city_area"),
            p.get("project_type") or s.get("project_type"))
        if sale_price is None:
            sale_price, price_source = A["sale_price_per_m2_egp"], "placeholder"

    sellable = num(p, "sellable_ratio")
    if not 0 < sellable <= 1:
        raise ValueError("sellable_ratio must be > 0 and <= 1")
    if area <= 0:
        raise ValueError("built_area_m2 must be > 0")
    revenue = area * sellable * sale_price
    if cost <= 0:
        raise ValueError("cost must be > 0")
    roi = (revenue - cost) / cost * 100
    result = {"estimated_cost_egp": round(cost), "estimated_revenue_egp": round(revenue),
              "estimated_profit_egp": round(revenue - cost), "roi_pct": round(roi, 1),
              "sale_price_per_m2_egp": round(sale_price), "sale_price_source": price_source,
              "note": "excludes land price, financing and taxes; data is synthetic",
              "roi_note": "indicative only: the report agent recomputes the ROI from the actual budget "
                          "(and the full project cost when cost assumptions are given)"}
    result.update(live_additions(p, c, cost, revenue))
    try:
        result["roi_simulation"] = roi_simulation(area, num(p, "sellable_ratio"), cost, sale_price)
        if p.get("portfolio_budget_egp") is not None:
            result["portfolio_optimization"] = portfolio_optimization(p)
    except (ValueError, KeyError, TypeError) as exc:   # OR extras must never break the base result
        result["operations_research_error"] = str(exc)
    return result


def live_additions(p, c, cost, revenue):
    """Extra keys from the live macro data.  roi_pct above is NOT changed by them."""
    if get_live is None:
        return {}
    plan = prev(c, "planning")
    months = plan.get("realistic_duration_months") or plan.get("duration_months") or p.get("duration_months")
    live = get_live()
    extra = {"live_context": live.context()}
    infl = live.macro(INFLATION)
    try:
        months = float(months) if months else None
    except (TypeError, ValueError):
        months = None
    if infl.get("value") is not None and months and cost > 0:
        escalated = cost * (1 + float(infl["value"]) / 100) ** (months / 12)
        extra["cost_inflation_stress"] = {
            "assumption": f"construction cost grows with the latest annual CPI inflation ({infl['value']}%, "
                          f"{infl.get('as_of')}) over {months:g} months while sale prices stay flat: a downside "
                          "scenario, not a forecast",
            "inflation_is_live": bool(infl.get("is_live")),
            "estimated_cost_egp": round(escalated),
            "roi_pct": round((revenue - escalated) / escalated * 100, 1)}
    return extra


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
    return {"status": "healthy", "agent": AGENT_NAME,
            "data_loaded": PRICES is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
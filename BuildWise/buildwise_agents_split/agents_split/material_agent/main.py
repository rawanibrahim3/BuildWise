"""Material Agent:  uvicorn main:app --port 9107
بيحسب كميات الخامات وتكلفتها. السعر من عروض الموردين في داتا BuildWise V6 (synthetic) لو موجودة،
وبيرشح أرخص مورد وأسرع مورد لكل خامة. لو مفيش داتا بيستخدم A.
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Material Agent"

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
# v4: quote rules/loader live in _shared/bw_common.py (shared with the Budget agent).
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
try:  # live data is optional: the agent works exactly as before without it
    from bw_live import live_material_for  # noqa: E402
except Exception:  # noqa: BLE001
    live_material_for = None
import bw_or  # noqa: E402  (operations research toolkit)
from bw_common import (add_eligibility, load_quotes_table, market_price, normalize,  # noqa: E402
                       prepare_quotes, prev)

DEFAULT_MIN_ELIGIBLE_OFFERS = 1
LOW_RELIABILITY_RATING = 3.5   # a recommended supplier below this rating is flagged (not excluded)


def load_data():
    df, source = load_quotes_table()
    if df is None:
        print(f"[{AGENT_NAME}] quote data not found -> placeholder prices")
        return None, source
    df = prepare_quotes(df)
    print(f"[{AGENT_NAME}] {len(df)} quotes for tracked materials from {source}")
    return df, source


QUOTES, QUOTES_SOURCE = load_data()  # loaded once when the agent starts


def _offer(row, grp_supplier_count, market_price_egp=None):
    """One quote -> the supplier-offer dict.  Existing keys are kept for the Report agent.

    ``comparable_price_egp`` = market price x the offer's price index: what this offer costs for the SAME spec
    the market price describes.  The raw ``offer_price_egp`` is the supplier's own SKU/size and can be higher
    than the market median even for the cheapest offer (cement in Cairo: 9,650 raw vs 8,726 market).
    """
    rating = None if pd.isna(row.reliability_rating) else float(row.reliability_rating)
    days = None if pd.isna(row.delivery_days) else int(round(float(row.delivery_days)))
    index = None if pd.isna(row.price_index) else float(row.price_index)
    comparable = round(market_price_egp * index) if (market_price_egp and index) else None
    return {"supplier_id": row.supplier_id, "supplier_name": row.supplier_name,
            "reliability_rating": rating,
            "median_price_egp": round(float(row.price)),       # price of this offer (kept key name)
            "median_delivery_days": days,                      # delivery of this offer (kept key name)
            "quotes": int(grp_supplier_count),                 # eligible quotes this supplier has for the material
            "quote_id": row.quote_id, "offer_price_egp": round(float(row.price)),
            "comparable_price_egp": comparable,
            "price_index_vs_list": index,
            "validity_days": None if pd.isna(row.validity_days) else int(row.validity_days),
            "supplier_governorate": row.supplier_governorate,
            "service_area_checked": bool(row.service_area_checked),
            "catalog_stock_verified": bool(row.stock_verified)}


def market_info(material, unit, governorate=None, enforce_radius=True):
    """Market price + best ELIGIBLE offers (cheapest / fastest) for one material.

    * the price comes from ``bw_common.market_price`` (the rule the Budget agent shares): available quotes from
      suppliers that are in stock and can reach the governorate;
    * best offers: only eligible quotes (available, not catalog-out-of-stock, inside the supplier's service
      radius, one per supplier per requirement);
    If nothing qualifies the offers are None -- we never fall back to an unavailable quote.
    """
    if QUOTES is None or QUOTES.empty:
        return None
    rows = QUOTES[(QUOTES["mat_key"] == material) & (QUOTES["unit_key"] == unit)]
    if rows.empty:
        return None
    mp = market_price(rows, governorate, enforce_radius)
    if mp is None:
        return None
    rows = mp["rows"]
    eligible = rows[rows["eligible"]]
    if governorate:
        g = eligible[eligible["gov_key"] == normalize(governorate)]
        offers_pool = g if not g.empty else eligible
    else:
        offers_pool = eligible
    cheapest = fastest = None
    if len(offers_pool) >= DEFAULT_MIN_ELIGIBLE_OFFERS:
        per_supplier = offers_pool.groupby("supplier_id").size()
        c = offers_pool.sort_values(["price_index", "delivery_days", "price"], na_position="last").iloc[0]
        f = offers_pool.sort_values(["delivery_days", "price_index", "price"], na_position="last").iloc[0]
        cheapest = _offer(c, per_supplier[c.supplier_id], mp["price"])
        fastest = _offer(f, per_supplier[f.supplier_id], mp["price"])
    reasons = rows.loc[~rows["eligible"], "ineligible_reason"].str.replace(r"\(.*\)", "", regex=True)
    return {"price": mp["price"], "source": mp["source"], "price_basis": mp["basis"],
            "cheapest_supplier": cheapest, "fastest_supplier": fastest,
            "eligible_offers": int(len(offers_pool)),
            "excluded_quotes": {k: int(v) for k, v in reasons.value_counts().items()}}
# ----------------------------------------


def eligible_offers(material, unit, governorate=None, enforce_radius=True, min_reliability=None):
    """Every eligible supplier offer for one material, as plain dicts for the optimiser."""
    if QUOTES is None or QUOTES.empty:
        return []
    rows = QUOTES[(QUOTES["mat_key"] == material) & (QUOTES["unit_key"] == unit)]
    if rows.empty:
        return []
    rows = add_eligibility(rows, governorate if enforce_radius else None)
    pool = rows[rows["eligible"]]
    if governorate:
        local = pool[pool["gov_key"] == normalize(governorate)]
        pool = local if not local.empty else pool
    out = []
    for r in pool.itertuples():
        if pd.isna(r.delivery_days) or pd.isna(r.price):
            continue
        rating = None if pd.isna(r.reliability_rating) else float(r.reliability_rating)
        if min_reliability is not None and (rating is None or rating < min_reliability):
            continue
        out.append({"supplier_id": r.supplier_id, "supplier_name": r.supplier_name,
                    "unit_price": float(r.price), "delivery_days": int(round(float(r.delivery_days))),
                    "reliability": rating, "quote_id": r.quote_id,
                    "price_index": None if pd.isna(r.price_index) else float(r.price_index)})
    return out


def procurement_optimization(rows, p, governorate, enforce_radius):
    """Choose one supplier per material: minimum cost under a delivery deadline, with optional limits.

    * frontier       = cost versus slowest-delivery trade-off (every non-dominated option)
    * max_delivery_days / min_reliability / max_suppliers in the payload add constraints
    * prices are the market price x each offer's price index (comparable across specs);
    * quantities are the estimated ones; a quote's own quantity cap is NOT checked
    """
    min_rel = p.get("min_reliability")
    min_rel = None if min_rel is None else float(min_rel)
    requirements, offers, meta = [], {}, {}
    for r in rows:
        offs = eligible_offers(r["material"], meta_unit(r), governorate, enforce_radius, min_rel)
        # Quotes of one material differ in spec and size (raw prices vary ~4x), so offers are compared on the
        # price index (quote / reference list price), exactly like the existing "cheapest supplier" rule,
        # and converted back to EGP with the material's market price.
        for o in offs:
            if o["price_index"] is not None:
                o["unit_price"] = r["unit_price_egp"] * o["price_index"]
        requirements.append({"id": r["material"], "quantity": r["quantity"]})
        offers[r["material"]] = offs
        meta[r["material"]] = r
    res = bw_or.procurement_frontier(requirements, offers)
    if not res["frontier"]:
        return {"available": False, "unsupplied": res["unsupplied"],
                "reason": "no eligible supplier offers for the tracked materials"}
    deadline = p.get("max_delivery_days")
    frontier = res["frontier"]
    constraint = None
    if deadline is not None:
        ok = [f for f in frontier if f["delivery_cap_days"] <= float(deadline)]
        if ok:
            chosen, constraint = min(ok, key=lambda f: f["total_cost"]), f"delivery within {float(deadline):g} days"
        else:
            chosen = frontier[0]
            constraint = (f"no option meets {float(deadline):g} days; the fastest possible is "
                          f"{frontier[0]['delivery_cap_days']} days")
    else:
        chosen = res["cheapest"]
    covered = [r for r in requirements if offers[r["id"]]]
    out = {"available": True, "unsupplied": res["unsupplied"], "constraint": constraint,
           "min_reliability": min_rel,
           "frontier": [{"slowest_delivery_days": f["delivery_cap_days"], "total_cost_egp": f["total_cost"]}
                        for f in frontier],
           "recommended": {"total_cost_egp": chosen["total_cost"],
                           "slowest_delivery_days": chosen["delivery_cap_days"],
                           "picks": [{"material": x["requirement"], "supplier_id": x["supplier_id"],
                                      "supplier_name": x["supplier_name"], "unit_price_egp": round(x["unit_price"]),
                                      "delivery_days": x["delivery_days"], "cost_egp": round(x["cost"]),
                                      "reliability": x["reliability"]} for x in chosen["picks"]]}}
    market = sum(meta[r["id"]]["cost_egp"] for r in covered)
    out["market_median_cost_egp"] = round(market)
    out["saving_vs_market_median_egp"] = round(market - chosen["total_cost"])
    if p.get("max_suppliers") is not None:
        try:
            cap = float(deadline) if deadline is not None else None
            cons = bw_or.consolidate_suppliers(chosen["picks"], covered, offers, int(p["max_suppliers"]), cap)
            out["consolidation"] = {"max_suppliers": cons["max_suppliers"], "suppliers_used": cons["suppliers_used"],
                                    "total_cost_egp": cons["total_cost"],
                                    "extra_cost_vs_unconstrained_egp": cons["extra_cost_vs_unconstrained"]}
        except ValueError as exc:
            out["consolidation"] = {"error": str(exc)}
    if res["unsupplied"]:
        out["unsupplied_note"] = ("no usable supplier quotes in the data for: " + ", ".join(res["unsupplied"]) +
                                  "; they stay at the market estimate in the cost and are not part of this plan")
    out["note"] = "synthetic quotes; quantity limits of individual quotes are not checked"
    return out


def meta_unit(row):
    """Unit key of a result row (the row keeps the display unit; the quotes table uses the same key)."""
    return row["unit"]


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


def run_agent(p, c):
    plan, prop = prev(c, "planning"), prev(c, "property")
    area = num(p, "built_area_m2", plan, prop)
    if area <= 0:
        raise ValueError("built_area_m2 must be > 0")
    # v4: the governorate may come from the payload, the property result, or the planning result
    # (planning now passes it through) -- before, it was silently lost in the documented pipeline.
    governorate = p.get("governorate") or prop.get("governorate") or plan.get("governorate")
    enforce_radius = p.get("enforce_service_radius", True) is not False
    rows, missing_quotes, warnings = [], [], []
    for name, (per_m2, placeholder_price, unit) in val(p, "materials").items():
        qty = area * per_m2
        market = market_info(name, unit, governorate, enforce_radius)
        price = market["price"] if market else placeholder_price
        source = market["source"] if market else "placeholder"
        if market is None:
            # v5: a missing quote is reported, never silent -- the line stays a placeholder estimate
            missing_quotes.append({"material": name, "unit": unit, "reason": "no available supplier quote in the data",
                                   "placeholder_unit_price_egp": placeholder_price})
        else:
            if market["price_basis"] != "eligible":
                warnings.append(f"{name}: quotes exist but no supplier is eligible (in stock and able to reach "
                                f"{governorate or 'the site'}); the price is the median of available quotes and "
                                "no supplier is recommended")
            elif market["cheapest_supplier"] is None:
                warnings.append(f"{name}: no eligible supplier offer")
        for role in ("cheapest_supplier", "fastest_supplier"):
            sup = market[role] if market else None
            if sup and sup.get("reliability_rating") is not None and sup["reliability_rating"] < LOW_RELIABILITY_RATING:
                warnings.append(f"{name}: the {role.split('_')[0]} supplier {sup['supplier_name']} has a low "
                                f"reliability rating ({sup['reliability_rating']}); consider the next offer")
        if live_material_for and not p.get("materials"):   # a price the user typed in always wins
            price, live_source = live_material_for(name, unit, price, governorate)
            source = live_source or source
        rows.append({"material": name, "quantity": round(qty, 1), "unit": unit,
                     "unit_price_egp": round(price), "cost_egp": round(qty * price),
                     "price_source": source,
                     "price_basis": market["price_basis"] if market else "placeholder",
                     "cheapest_supplier": market["cheapest_supplier"] if market else None,
                     "fastest_supplier": market["fastest_supplier"] if market else None,
                     "eligible_offers": market["eligible_offers"] if market else 0,
                     "excluded_quotes": market["excluded_quotes"] if market else {}})
    for m in missing_quotes:
        warnings.append(f"{m['material']}: no supplier quote in the data; priced with the placeholder "
                        f"{m['placeholder_unit_price_egp']:,} EGP/{m['unit']} (not a market price)")
    try:
        procurement = procurement_optimization(rows, p, governorate, enforce_radius)
    except (ValueError, KeyError, TypeError) as exc:   # OR extras must never break the base result
        procurement = {"available": False, "error": str(exc)}
    return {"items": rows, "materials_cost_egp": sum(r["cost_egp"] for r in rows),
            "procurement_optimization": procurement,
            "live_prices_used": sum(1 for r in rows if str(r["price_source"]).startswith("live import")),
            "governorate_used": governorate,
            "missing_quotes": missing_quotes, "data_quality_warnings": warnings,
            "placeholder_cost_egp": sum(r["cost_egp"] for r in rows if r["price_basis"] == "placeholder"),
            "governorate_warning": None if governorate else
            "no governorate supplied: prices use all governorates and supplier service areas were not checked",
            "note": "quantities are rough per-m2 estimates; prices are synthetic quotes; best offers are "
                    "restricted to AVAILABLE quotes from suppliers whose service radius reaches the governorate"}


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
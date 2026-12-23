"""Business-rule tests for the shared module and the agents (run against data_production/)."""
import importlib.util
from pathlib import Path

import pandas as pd
import pytest

import bw_common as bw

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data_production"
AGENTS = ROOT / "buildwise_agents_split" / "agents_split"
needs_data = pytest.mark.skipif(not (DATA / "agent_quotes.csv").exists(),
                                reason="run tools/build_production_data.py first")


def load_agent(name):
    spec = importlib.util.spec_from_file_location(f"agent_{name}_t", AGENTS / f"{name}_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


# ---------- pure rules ----------
def test_only_available_status_counts():
    assert bw.is_available_status("متاح")
    assert not bw.is_available_status("بانتظار التأكيد")   # pending confirmation
    assert not bw.is_available_status("منتهي")             # expired


def test_service_radius_rule():
    assert bw.supplier_serves("القاهرة", 20, "Cairo") is True          # same governorate
    assert bw.supplier_serves("أسوان", 100, "الإسكندرية") is False      # ~840 km away
    assert bw.supplier_serves("القاهرة", 250, "الإسكندرية") is True     # ~180 km
    assert bw.supplier_serves(None, 100, "القاهرة") is None             # cannot be decided


def test_unit_and_material_keys():
    assert bw.unit_key("ألف طوبة") is None       # 1,000 bricks must not be priced as one piece
    assert bw.unit_key("طن") == "ton" and bw.material_key("حديد تسليح") == "steel"


def test_eligibility_excludes_unavailable():
    df = pd.DataFrame({"quote_status": ["متاح", "منتهي", "بانتظار التأكيد", "متاح", "متاح"],
                       "catalog_stock_status": ["unknown", "unknown", "unknown", "out_of_stock", "unknown"],
                       "supplier_governorate": ["القاهرة"] * 4 + ["أسوان"], "service_radius_km": [50] * 5})
    r = bw.add_eligibility(df, "القاهرة")
    assert r["eligible"].tolist() == [True, False, False, False, False]


# ---------- real data ----------
@needs_data
def test_best_offers_never_unavailable():
    q = pd.read_csv(DATA / "agent_quotes.csv").set_index("quote_id")
    o = pd.read_csv(DATA / "best_offers_per_requirement.csv")
    for col in ("cheapest_quote_id", "fastest_quote_id"):
        ids = o[col].dropna()
        picked = q.loc[ids]
        assert picked["quote_status"].eq("متاح").all()
        assert picked["catalog_stock_status"].ne("out_of_stock").all()
        ok = [bw.supplier_serves(g, r, t) is True for g, r, t in
              zip(picked.supplier_governorate, picked.service_radius_km, picked.project_governorate)]
        assert all(ok)


@needs_data
def test_best_offer_is_really_cheapest_and_fastest():
    """Independent recomputation on a random sample of requirements (plain Python, no groupby)."""
    q = pd.read_csv(DATA / "agent_quotes.csv")
    o = pd.read_csv(DATA / "best_offers_per_requirement.csv")
    for req in o[o.status == "has_eligible_offer"].sample(300, random_state=1).requirement_id:
        rows = q[q.requirement_id == req]
        ok = [r for r in rows.itertuples()
              if r.quote_status == "متاح" and r.catalog_stock_status != "out_of_stock"
              and bw.supplier_serves(r.supplier_governorate, r.service_radius_km, r.project_governorate) is True]
        row = o[o.requirement_id == req].iloc[0]
        assert row.cheapest_quoted_unit_price_egp == min(r.quoted_unit_price_egp for r in ok)
        assert row.fastest_delivery_days == min(r.delivery_days for r in ok)


@needs_data
def test_supplier_win_rate_denominators():
    p = pd.read_csv(DATA / "supplier_performance.csv")
    assert (p.wins <= p.contested_eligible_quotes).all()
    assert (p.contested_eligible_quotes <= p.quotes_eligible).all()      # never counts ineligible quotes
    assert (p.quotes_eligible <= p.quotes_total).all()
    assert p.win_rate.dropna().between(0, 1).all()
    # every contested requirement has exactly one winner
    assert p.wins.sum() * 2 == p.contested_eligible_quotes.sum()          # data has exactly 2 quotes/requirement


@needs_data
def test_material_agent_offers_are_eligible_and_use_governorate():
    m = load_agent("material")
    out = m.run_agent({"built_area_m2": 1000, "governorate": "القاهرة"}, {})
    assert out["governorate_used"] == "القاهرة"
    for item in out["items"]:
        for key in ("cheapest_supplier", "fastest_supplier"):
            o = item[key]
            if o:
                row = m.QUOTES[m.QUOTES.quote_id == o["quote_id"]].iloc[0]
                assert row.quote_status == "متاح"
                assert bw.supplier_serves(row.supplier_governorate, row.service_radius_km, "القاهرة") is True


@needs_data
def test_material_agent_warns_without_governorate():
    out = load_agent("material").run_agent({"built_area_m2": 500}, {})
    assert out["governorate_warning"]


@needs_data
def test_planning_delay_factor_reflects_delays_and_passes_location():
    pl = load_agent("planning")
    assert pl.HISTORY["delay_factor"] > 1.02          # was exactly 1.0 (median of zero-inflated ratio)
    out = pl.run_agent({"land_area_m2": 600, "floors": 4, "built_area_m2": 1800, "governorate": "القاهرة"}, {})
    assert out["governorate"] == "القاهرة"


@needs_data
def test_risk_does_not_invent_most_delayed_phases():
    r = load_agent("risk")
    # phases are statistically indistinguishable in the data -> no phase may be named
    assert r.DELAYS["most_delayed_phases"] == []


def _report(revenue, budget, risk):
    ctx = {"previous_results": {
        "investment": {"data": {"estimated_revenue_egp": revenue, "roi_pct": 0}},
        "budget": {"data": {"total_budget_egp": budget}},
        "risk": {"data": {"overall_level": risk}},
        "planning": {"data": {"realistic_duration_months": 12}}}}
    return load_agent("report").run_agent({}, ctx)


def test_report_unrealistic_roi_is_not_proceed():
    assert _report(300, 100, "low")["decision"] == "review before proceeding"   # ROI 200% is flagged unrealistic
    assert _report(130, 100, "low")["decision"] == "proceed to detailed study"  # ROI 30%: sane and low risk
    assert _report(90, 100, "low")["decision"] == "not recommended"

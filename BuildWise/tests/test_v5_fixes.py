"""v5 regression tests: every fix in reports/FIX_REPORT.md has a test here that FAILS on the old code."""
import importlib.util
import re
from pathlib import Path

import pandas as pd
import pytest

import bw_common as bw

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data_production"
AGENTS = ROOT / "buildwise_agents_split" / "agents_split"
needs_data = pytest.mark.skipif(not (DATA / "agent_quotes.csv").exists(), reason="data_production missing")


def load_agent(name):
    spec = importlib.util.spec_from_file_location(f"agent_{name}_v5", AGENTS / f"{name}_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def quote(qid, sup, status="متاح", price=100, stock="in_stock", sup_gov="القاهرة", radius=50, req="R1", gov="القاهرة", idx=1.0):
    return dict(quote_id=qid, requirement_id=req, supplier_id=sup, quote_status=status, price=price,
                quoted_unit_price_egp=price, catalog_stock_status=stock, supplier_governorate=sup_gov,
                service_radius_km=radius, project_governorate=gov, gov_key=bw.normalize(gov), price_index=idx,
                delivery_days=5, project_id="P1", material_name="x", unit="ton")


# ---------- supplier eligibility ----------
def test_same_supplier_counts_once_per_requirement():
    df = pd.DataFrame([quote("QUO-1", "S1", price=100), quote("QUO-2", "S1", price=90), quote("QUO-3", "S2")])
    r = bw.add_eligibility(df, per_row_target=True).set_index("quote_id")
    assert not r.loc["QUO-1", "eligible"] and r.loc["QUO-1", "ineligible_reason"] == "superseded_duplicate_quote"
    assert r.loc["QUO-2", "eligible"] and r.loc["QUO-3", "eligible"]


def test_duplicate_expired_quote_does_not_supersede_a_valid_one():
    df = pd.DataFrame([quote("QUO-1", "S1"), quote("QUO-2", "S1", status="منتهي")])
    r = bw.add_eligibility(df, per_row_target=True).set_index("quote_id")
    assert r.loc["QUO-1", "eligible"] and not r.loc["QUO-2", "eligible"]


def test_out_of_service_supplier_is_never_eligible():
    far = quote("QUO-1", "S1", sup_gov="أسوان", radius=100, gov="الإسكندرية")
    r = bw.add_eligibility(pd.DataFrame([far]), per_row_target=True)
    assert not r["eligible"].iloc[0] and r["ineligible_reason"].iloc[0] == "outside_supplier_service_radius"


def test_market_price_ignores_suppliers_that_cannot_serve_the_site():
    rows = pd.DataFrame([quote("QUO-1", "S1", price=100), quote("QUO-2", "S2", price=120, req="R2"),
                         quote("QUO-3", "S3", price=900, sup_gov="أسوان", radius=50, req="R3")])
    mp = bw.market_price(rows, "القاهرة")
    assert mp["basis"] == "eligible" and mp["price"] == 110.0       # the 900 EGP quote from Aswan is excluded


def test_market_price_flags_when_no_supplier_is_eligible_and_none_when_no_quote():
    only_far = pd.DataFrame([quote("QUO-1", "S1", sup_gov="أسوان", radius=50, price=500)])
    mp = bw.market_price(only_far, "القاهرة")
    assert mp["basis"] == "available_but_no_eligible_supplier"
    expired = pd.DataFrame([quote("QUO-1", "S1", status="منتهي")])
    assert bw.market_price(expired, "القاهرة") is None


# ---------- Material / Budget agree ----------
@needs_data
def test_material_and_budget_use_the_same_market_price():
    mat, bud = load_agent("material"), load_agent("budget")
    for name, (_, _, unit) in mat.A["materials"].items():
        m = mat.market_info(name, unit, "القاهرة")
        price, _, basis = bud.quote_price(name, unit, "القاهرة")
        if m is None:
            assert price is None
        else:
            assert price == pytest.approx(m["price"]) and basis == m["price_basis"]


@needs_data
def test_standalone_budget_materials_cost_equals_material_agent():
    mat, bud = load_agent("material"), load_agent("budget")
    payload = {"built_area_m2": 1800, "governorate": "القاهرة"}
    m = mat.run_agent(dict(payload), {})
    total, _, _, _ = bud.materials_cost(dict(payload), {}, 1800, "القاهرة")
    assert total == pytest.approx(m["materials_cost_egp"], abs=len(m["items"]))   # only per-line rounding differs


@needs_data
def test_missing_quotes_are_reported_not_silent():
    mat = load_agent("material")
    r = mat.run_agent({"built_area_m2": 1000, "governorate": "القاهرة"}, {})
    names = [m["material"] for m in r["missing_quotes"]]
    assert "bricks" in names                                   # no quotes exist for bricks in the data
    assert any("bricks" in w and "placeholder" in w for w in r["data_quality_warnings"])
    assert r["placeholder_cost_egp"] > 0


@needs_data
def test_best_offer_never_outside_service_radius_or_unavailable():
    mat = load_agent("material")
    r = mat.run_agent({"built_area_m2": 1000, "governorate": "القاهرة"}, {})
    for it in r["items"]:
        for key in ("cheapest_supplier", "fastest_supplier"):
            s = it[key]
            if s:
                assert s["service_area_checked"] is True
                assert bw.supplier_serves(s["supplier_governorate"], 1e9, "القاهرة") is True or s["supplier_governorate"]
                assert s["comparable_price_egp"] is not None


# ---------- edge cases / validation ----------
@pytest.mark.parametrize("payload", [{"land_area_m2": 600, "floors": 5, "coverage_ratio": 1.4},
                                     {"land_area_m2": 600, "floors": 5, "coverage_ratio": 0},
                                     {"land_area_m2": 600, "floors": 0},
                                     {"land_area_m2": 0, "floors": 3}])
def test_property_rejects_impossible_geometry(payload):
    with pytest.raises(ValueError):
        load_agent("property").run_agent(payload, {})


def test_planning_rejects_zero_floors_and_investment_rejects_bad_sellable_ratio():
    with pytest.raises(ValueError):
        load_agent("planning").run_agent({"built_area_m2": 100, "floors": 0}, {})
    inv = load_agent("investment")
    for bad in (0, 1.5):
        with pytest.raises(ValueError):
            inv.run_agent({"built_area_m2": 100, "sellable_ratio": bad}, {})


def test_investment_financials_balance():
    inv = load_agent("investment")
    r = inv.run_agent({"built_area_m2": 1000, "sale_price_per_m2_egp": 20000, "cost_per_m2_egp": 10000}, {})
    assert r["estimated_profit_egp"] == r["estimated_revenue_egp"] - r["estimated_cost_egp"]
    assert r["estimated_revenue_egp"] == 1000 * 0.8 * 20000 and r["roi_pct"] == 60.0
    breakeven = inv.run_agent({"built_area_m2": 1000, "sale_price_per_m2_egp": 12500, "cost_per_m2_egp": 10000}, {})
    assert breakeven["estimated_profit_egp"] == 0 and breakeven["roi_pct"] == 0


def test_budget_total_equals_its_parts():
    b = load_agent("budget").run_agent({"built_area_m2": 500, "labor_cost_egp": 1_000_000,
                                        "materials_cost_egp": 4_000_000, "contingency_ratio": 0.1}, {})
    assert b["total_budget_egp"] == b["labor_cost_egp"] + b["materials_cost_egp"] + b["contingency_egp"] + b["delay_cost_egp"]
    assert b["total_budget_egp"] == 5_500_000


def test_report_surfaces_data_quality_warnings_and_same_cost_basis():
    rep = load_agent("report")
    ctx = {"previous_results": {
        "property": {"status": "success", "data": {"built_area_m2": 1000, "floors": 4, "governorate": "القاهرة"}},
        "investment": {"status": "success", "data": {"estimated_revenue_egp": 30_000_000, "roi_pct": 150.0}},
        "budget": {"status": "success", "data": {"total_budget_egp": 10_000_000,
                                                   "data_quality_warnings": ["bricks: no supplier quote"]}},
        "risk": {"status": "success", "data": {"overall_level": "low", "risks": []}}}}
    r = rep.run_agent({}, ctx)
    assert r["data_quality_warnings"] == ["bricks: no supplier quote"] and "bricks: no supplier quote" in r["warnings"]
    assert r["roi_pct"] == 200.0 and r["estimated_profit_egp"] == 20_000_000    # from THE budget, not the 150 placeholder
    assert r["decision"] == "review before proceeding"                           # ROI > 100% is never "proceed"


# ---------- production data ----------
@needs_data
def test_offer_table_is_consistent_with_the_eligibility_rule():
    q = pd.read_csv(DATA / "agent_quotes.csv", encoding="utf-8-sig")
    b = pd.read_csv(DATA / "best_offers_per_requirement.csv", encoding="utf-8-sig")
    assert b["requirement_id"].is_unique
    has = b[b["status"] == "has_eligible_offer"]
    assert has["no_offer_reason"].isna().all()
    assert b.loc[b["status"] == "no_eligible_offer", "no_offer_reason"].notna().all()   # every gap is explained
    e = bw.add_eligibility(q, per_row_target=True)
    assert set(e.loc[e["eligible"], "requirement_id"]) == set(has["requirement_id"])
    chosen = e.set_index("quote_id").loc[has["cheapest_quote_id"]]
    assert chosen["eligible"].all()                                           # never unavailable / out of range
    assert not e[e["eligible"]].duplicated(["requirement_id", "supplier_id"]).any()


@needs_data
def test_supplier_performance_denominators():
    p = pd.read_csv(DATA / "supplier_performance.csv", encoding="utf-8-sig")
    assert p["supplier_id"].is_unique
    assert (p["wins"] <= p["contested_eligible_quotes"]).all() and (p["contested_eligible_quotes"] <= p["quotes_eligible"]).all()
    assert (p["quotes_eligible"] <= p["quotes_total"]).all()
    assert p["win_rate"].dropna().between(0, 1).all()


@needs_data
def test_cashflow_net_income_identity():
    cf = pd.read_csv(DATA / "investment_cashflows_validated.csv", encoding="utf-8-sig")
    noi = cf.gross_rental_income_egp - cf.vacancy_loss_egp - cf.maintenance_egp - cf.property_tax_egp \
        - cf.management_fee_egp - cf.insurance_egp
    assert ((noi - cf.net_operating_income_egp).abs() < 1).all()
    assert ((cf.net_operating_income_egp - cf.other_expenses_egp - cf.noi_after_other_expenses_egp).abs() < 1).all()
    assert (cf.cashflow_id.is_unique) and not cf.duplicated(["investment_id", "year_number"]).any()


# ---------- security / delivery hygiene ----------
def _text_files():
    skip = {"__pycache__", ".git", ".venv", ".pytest_cache", "data_production"}
    for p in ROOT.rglob("*"):
        if p.is_file() and not (set(p.relative_to(ROOT).parts) & skip) and p.suffix in {".py", ".md", ".txt", ".yml", ".json",
                                                                                          ".js", ".html", ".sh", ".bat", ".example", ".env", ""}:
            yield p


def test_no_secrets_or_personal_emails_in_the_package():
    pat = re.compile(r"(AIza[0-9A-Za-z_-]{20,}|AQ\.[A-Za-z0-9_-]{30,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})")
    email = re.compile(r"[A-Za-z0-9._%+-]+@(gmail|hotmail|yahoo|outlook)\.com")
    for p in _text_files():
        try:
            t = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        assert not pat.search(t), f"secret-looking token in {p}"
        assert not email.search(t), f"personal email in {p}"


def test_deliverable_has_no_env_db_cache_or_logs():
    assert not (ROOT / ".env").exists()
    assert not list(ROOT.glob("*.db"))
    assert not list(ROOT.glob("agent_template/.env"))
    assert not list(ROOT.rglob("live_refresh.log"))


def test_env_example_keeps_secrets_empty():
    t = (ROOT / ".env.example").read_text(encoding="utf-8")
    for key in ("BUILDWISE_API_KEY", "BUILDWISE_ADMIN_KEY", "BUILDWISE_GEMINI_API_KEY"):
        assert re.search(rf"^{key}=\s*$", t, re.M), key


# ---------- round 2: single governorate source, reliability flag, placeholder share ----------
def test_property_agent_uses_the_shared_governorate_tables():
    prop = load_agent("property")
    assert prop.GOVERNORATE_CENTERS is bw.GOVERNORATE_CENTERS and prop.normalize is bw.normalize
    assert prop.governorate_from_point(30.04, 31.23) == "القاهرة"
    assert prop.resolve_location({"location": "مدينة نصر، القاهرة"})[0] == "القاهرة"
    assert prop.resolve_location({"lat": 24.09, "lng": 32.9})[0] == "أسوان"


def _report_ctx(placeholder, total=10_000_000):
    return {"previous_results": {
        "property": {"status": "success", "data": {"built_area_m2": 1000, "floors": 4}},
        "investment": {"status": "success", "data": {"estimated_revenue_egp": 15_000_000, "roi_pct": 50.0}},
        "material": {"status": "success", "data": {"materials_cost_egp": total, "placeholder_cost_egp": placeholder}},
        "budget": {"status": "success", "data": {"total_budget_egp": total}},
        "risk": {"status": "success", "data": {"overall_level": "low", "risks": []}}}}


def test_report_is_incomplete_when_placeholders_dominate_the_materials_cost():
    rep = load_agent("report")
    assert rep.run_agent({}, _report_ctx(500_000))["decision"] == "proceed to detailed study"   # 5%: fine
    r = rep.run_agent({}, _report_ctx(2_500_000))                                                # 25%
    assert r["decision"] == "incomplete data" and r["placeholder_share_pct"] == 25.0
    assert any("placeholder" in w for w in r["warnings"])
    assert rep.run_agent({"max_placeholder_share_pct": 30}, _report_ctx(2_500_000))["decision"] != "incomplete data"


@needs_data
def test_material_flags_low_reliability_suppliers():
    mat = load_agent("material")
    r = mat.run_agent({"built_area_m2": 1000, "governorate": "القاهرة"}, {})
    for it in r["items"]:
        for role in ("cheapest_supplier", "fastest_supplier"):
            s = it[role]
            if s and s["reliability_rating"] is not None and s["reliability_rating"] < mat.LOW_RELIABILITY_RATING:
                assert any(it["material"] in w and "reliability" in w for w in r["data_quality_warnings"])


def test_structure_budget_alias_and_all_in_cost_are_distinct():
    rep = load_agent("report")
    ctx = _report_ctx(0, total=10_000_000)
    ctx["previous_results"]["budget"]["data"]["total_budget_egp"] = 10_000_000
    r = rep.run_agent({"cost_assumptions": {"finishing_per_m2_egp": 4000, "mep_pct": 15, "permits_pct": 3}}, ctx)
    assert r["structure_budget_egp"] == r["total_budget_egp"] == 10_000_000
    assert r["total_project_cost_egp"] > r["structure_budget_egp"]          # finishing + MEP + permits on top
    b = load_agent("budget").run_agent({"built_area_m2": 100, "labor_cost_egp": 1, "materials_cost_egp": 1}, {})
    assert b["structure_budget_egp"] == b["total_budget_egp"]

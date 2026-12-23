"""Live-data layer: freshness rules, safe fallbacks and the agents that use it (no network needed)."""
import datetime as dt
import importlib.util
import json
from pathlib import Path

import pandas as pd
import pytest

import bw_common  # noqa: F401  (conftest puts _shared on sys.path)
import bw_live

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data_production"
AGENTS = ROOT / "buildwise_agents_split" / "agents_split"
needs_data = pytest.mark.skipif(not (DATA / "agent_quotes.csv").exists(),
                                reason="run tools/build_production_data.py first")
UTC = dt.timezone.utc
CAIRO = "القاهرة"


def load_agent(name):
    spec = importlib.util.spec_from_file_location(f"agent_{name}_live_t", AGENTS / f"{name}_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def _ts(hours_ago=0):
    return (dt.datetime.now(UTC) - dt.timedelta(hours=hours_ago)).replace(microsecond=0).isoformat()


def _csv(folder, name, rows):
    pd.DataFrame(rows).to_csv(folder / name, index=False, encoding="utf-8-sig")


def write_tables(d, fx_age_h=1, sync_age_h=1, wage=520, wage_date=None):
    """Write fake snapshot tables with the same columns the updater produces."""
    today = dt.date.today()
    _csv(d, "97_live_fx_rates.csv", [
        {"rate_date": today.isoformat(), "base": b, "quote": "EGP", "rate": r, "fetched_at_utc": _ts(fx_age_h),
         "source": "open.er-api.com", "verification_status": "third_party_verified_not_official_cbe"}
        for b, r in (("USD", 50.1), ("EUR", 54.0), ("SAR", 13.4))])
    _csv(d, "98_live_macro_indicators.csv", [
        {"indicator_code": bw_live.INFLATION, "indicator_name": "Inflation", "year": y, "value": v,
         "fetched_at_utc": _ts(1), "source": "World Bank API", "verification_status": "third_party_verified"}
        for y, v in ((2022, 13.9), (2023, 33.9))] + [
        {"indicator_code": bw_live.LENDING_RATE, "indicator_name": "Lending", "year": 2023, "value": 19.5,
         "fetched_at_utc": _ts(1), "source": "World Bank API", "verification_status": "third_party_verified"}])
    days = []
    for i in range(7):
        hot_rain = i == 2
        days.append({"governorate": CAIRO, "forecast_date": (today + dt.timedelta(days=i)).isoformat(),
                     "temp_max_c": 42.0 if hot_rain else 31.0, "temp_min_c": 20.0,
                     "precip_mm": 25.0 if hot_rain else 0.0, "wind_max_kmh": 20.0,
                     "fetched_at_utc": _ts(1), "source": "Open-Meteo.com", "verification_status": "third_party_verified"})
    _csv(d, "99_live_weather_forecast.csv", days)
    _csv(d, "100_live_sync_log.csv", [
        {"run_at_utc": _ts(sync_age_h), "source": s, "status": "ok", "rows_added": 1, "message": ""}
        for s in ("fx", "macro", "weather")])
    if wage is not None:
        _csv(d, "101_live_labor_wage_observations.csv", [
            {"trade": "عامل بناء", "skill_level": "skilled", "governorate": CAIRO, "daily_wage_egp": wage,
             "observed_at": wage_date or today.isoformat(), "data_source": "imported:wages.csv",
             "verification_status": "third_party_verified"}])


@pytest.fixture
def live_dir(tmp_path, monkeypatch):
    d = tmp_path / "live"
    d.mkdir()
    write_tables(d)
    monkeypatch.setenv("BUILDWISE_LIVE_DATA_DIR", str(d))
    bw_live.reset_live()
    yield d
    bw_live.reset_live()


@pytest.fixture
def no_live(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_LIVE_DATA_DIR", str(tmp_path / "does_not_exist"))
    bw_live.reset_live()
    yield
    bw_live.reset_live()


# ---------------- the bridge ----------------
def test_fx_and_macro_are_live_and_flagged_unofficial(live_dir):
    live = bw_live.LiveData()
    fx = live.fx("USD")
    assert fx["value"] == 50.1 and fx["is_live"] is True and fx["official_cbe_rate"] is False
    infl = live.macro(bw_live.INFLATION)
    assert infl["value"] == 33.9 and infl["is_live"] is True       # latest year wins


def test_stale_fx_is_not_live(live_dir):
    write_tables(live_dir, fx_age_h=200)                           # older than 2 x 48 h
    assert bw_live.LiveData().fx("USD")["is_live"] is False


def test_macro_needs_a_recent_sync(live_dir):
    write_tables(live_dir, sync_age_h=24 * 40)
    assert bw_live.LiveData().macro(bw_live.INFLATION)["is_live"] is False


def test_governorate_names_match_the_live_tables():
    for name in ("Cairo", "محافظة القاهرة", "القاهره", CAIRO):
        assert bw_live.canonical_governorate(name) == CAIRO
    assert bw_live.canonical_governorate("Atlantis") is None


def test_weather_alerts_for_extreme_days(live_dir):
    out = bw_live.LiveData().weather_outlook("Cairo")
    assert out["is_live"] and out["days_covered"] == 7
    assert {a["type"] for a in out["alerts"]} == {"extreme_heat", "heavy_rain"}
    assert bw_live.LiveData().weather_outlook("Atlantis")["is_live"] is False


def test_wage_is_used_only_when_live_recent_and_sane(live_dir):
    live = bw_live.LiveData()
    ok = live.wage("mason", "Cairo", reference=450)
    assert ok["usable"] and ok["value"] == 520
    assert live.wage("laborer", "Cairo", reference=300)["usable"] is False        # no matching trade
    assert live.wage("carpenter", "Cairo", reference=500)["usable"] is False      # nothing imported

    write_tables(live_dir, wage=9000)                                              # a monthly wage by mistake
    assert "outside" in bw_live.LiveData().wage("mason", "Cairo", reference=450)["reason"]

    old = (dt.date.today() - dt.timedelta(days=400)).isoformat()
    write_tables(live_dir, wage=520, wage_date=old)
    assert "older than" in bw_live.LiveData().wage("mason", "Cairo", reference=450)["reason"]


def test_everything_degrades_quietly_without_live_data(no_live):
    live = bw_live.get_live()
    assert live.available is False
    assert live.fx()["value"] is None and live.fx()["is_live"] is False
    assert live.weather_outlook("Cairo")["is_live"] is False
    assert live.wage("mason", "Cairo", reference=450)["usable"] is False
    assert live.context()["available"] is False
    assert bw_live.live_wage_for("mason", 450, "Cairo") == (450, "placeholder")


def test_half_written_table_does_not_raise(live_dir):
    (live_dir / "97_live_fx_rates.csv").write_text("rate_date,base\n2026-01-01", encoding="utf-8")  # columns missing
    assert bw_live.LiveData().fx("USD")["is_live"] is False


def test_refresh_tool_status(live_dir, capsys):
    spec = importlib.util.spec_from_file_location("refresh_live_data_t", ROOT / "tools" / "refresh_live_data.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    assert m.main(["--status", "--data-dir", str(live_dir)]) == 0
    status = json.loads(capsys.readouterr().out)
    assert status["available"] is True and status["last_sync_age_hours"]["fx"] is not None


# ---------------- the agents ----------------
@needs_data
def test_workforce_uses_live_wage_for_mapped_trade_only(live_dir):
    out = load_agent("workforce").run_agent({"built_area_m2": 1000, "total_work_days": 300, "governorate": "Cairo"}, {})
    rows = {r["trade"]: r for r in out["trades"]}
    assert rows["mason"]["daily_wage_egp"] == 520 and rows["mason"]["wage_source"].startswith("live")
    assert rows["laborer"]["daily_wage_egp"] == 300 and rows["laborer"]["wage_source"] == "placeholder"
    assert out["live_wages_used"] == 1


@needs_data
def test_workforce_unchanged_without_live_data(no_live):
    out = load_agent("workforce").run_agent({"built_area_m2": 1000, "total_work_days": 300, "governorate": "Cairo"}, {})
    assert out["live_wages_used"] == 0
    assert out["labor_cost_egp"] == round(1000 * (0.35 * 450 + 0.25 * 500 + 0.20 * 500 + 0.80 * 300))


@needs_data
def test_a_wage_given_by_the_user_beats_the_live_one(live_dir):
    payload = {"built_area_m2": 1000, "total_work_days": 300, "governorate": "Cairo", "trades": {"mason": (0.35, 600)}}
    row = load_agent("workforce").run_agent(payload, {})["trades"][0]
    assert row["daily_wage_egp"] == 600 and row["wage_source"] == "user input"


@needs_data
def test_budget_fallback_labor_uses_live_wage_and_exposes_context(live_dir):
    out = load_agent("budget").run_agent({"built_area_m2": 1000, "governorate": "Cairo"}, {})
    assert "1 live wage" in out["labor_source"]
    assert out["live_context"]["fx_usd_egp"]["value"] == 50.1


@needs_data
def test_investment_roi_unchanged_and_stress_test_is_a_downside(live_dir, monkeypatch):
    inv = load_agent("investment")
    payload = {"built_area_m2": 1000, "cost_per_m2_egp": 12000, "sale_price_per_m2_egp": 25000}
    ctx = {"previous_results": {"planning": {"data": {"duration_months": 24}}}}
    with_live = inv.run_agent(payload, ctx)
    monkeypatch.setenv("BUILDWISE_LIVE_DATA_DIR", "/nonexistent")
    bw_live.reset_live()
    without = inv.run_agent(payload, ctx)
    assert with_live["roi_pct"] == without["roi_pct"]                  # the headline number never moves
    assert "cost_inflation_stress" not in without
    stress = with_live["cost_inflation_stress"]
    assert stress["roi_pct"] < with_live["roi_pct"] and stress["estimated_cost_egp"] > with_live["estimated_cost_egp"]


@needs_data
def test_risk_adds_a_medium_weather_risk_without_raising_the_level_to_high(live_dir):
    out = load_agent("risk").run_agent({"duration_months": 6, "floors": 3, "governorate": "Cairo"}, {})
    weather = [r for r in out["risks"] if r["risk"].startswith("adverse site weather")]
    assert len(weather) == 1 and weather[0]["level"] == "medium"
    assert out["weather_outlook"]["is_live"] is True


@needs_data
def test_report_states_whether_numbers_are_live(live_dir):
    ctx = bw_live.LiveData().context()
    out = load_agent("report").run_agent({}, {"previous_results": {
        "budget": {"data": {"total_budget_egp": 1_000_000, "live_context": ctx}}}})
    assert out["live_data"]["fx_usd_egp"]["value"] == 50.1
    assert any("سعر الدولار" in line and "بيانات حية" in line for line in out["summary_ar"])


@needs_data
def test_report_stress_test_uses_the_reports_own_budget_and_leaves_roi_alone(live_dir):
    ctx = bw_live.LiveData().context()
    previous = {"budget": {"data": {"total_budget_egp": 1_000_000, "live_context": ctx}},
                "investment": {"data": {"estimated_revenue_egp": 1_300_000, "roi_pct": 99}},
                "planning": {"data": {"duration_months": 12}}}
    out = load_agent("report").run_agent({}, {"previous_results": previous})
    stress = out["live_data"]["cost_inflation_stress"]
    assert stress["budget_egp"] == 1_339_000                      # fixture inflation 33.9 %, 12 months
    assert stress["roi_pct"] == round((1_300_000 - 1_339_000) / 1_339_000 * 100, 1) < 0
    assert out["roi_pct"] == 30.0                                 # the headline ROI is untouched


# ---------------- dashboard endpoint helper ----------------
def test_dashboard_snapshot_hides_server_paths(live_dir):
    from app.live import live_snapshot
    snap = live_snapshot("Cairo")
    assert snap["available"] is True and snap["fx_usd_egp"]["value"] == 50.1
    assert "data_dir" not in snap["status"]                       # no server paths in an API response
    assert snap["weather_outlook"]["is_live"] is True


def test_dashboard_snapshot_without_live_data_says_so(no_live):
    from app.live import live_snapshot
    snap = live_snapshot()
    assert snap["available"] is False and "weather_outlook" not in snap


# ---------------- live material prices ----------------
def write_material(d, key="cement", unit="ton", price=9000, status="third_party_verified", observed=None, valid_until=""):
    _csv(d, "69_material_price_observations_template.csv", [{
        "material_id": key, "supplier_id": "S1", "governorate": CAIRO, "city_area": "x", "unit": unit,
        "unit_price_egp": price, "observed_at": observed or dt.date.today().isoformat(), "valid_until": valid_until,
        "verification_status": status, "data_source": "imported:prices.csv"}])


def test_material_price_is_used_only_when_live_same_unit_recent_and_sane(live_dir):
    write_material(live_dir)
    live = bw_live.LiveData()
    ok = live.material_price("cement", "ton", "Cairo", reference=9650)
    assert ok["usable"] and ok["value"] == 9000
    assert "unit mismatch" in live.material_price("cement", "m3", "Cairo", reference=9650)["reason"]
    assert live.material_price("steel", "ton", "Cairo", reference=1)["usable"] is False        # nothing imported
    assert "outside" in live.material_price("cement", "ton", "Cairo", reference=100)["reason"]


def test_synthetic_expired_or_old_material_prices_are_ignored(live_dir):
    write_material(live_dir, status="synthetic_demo")
    assert bw_live.LiveData().material_price("cement", "ton", "Cairo", reference=9650)["usable"] is False
    write_material(live_dir, valid_until="2020-01-01")
    assert bw_live.LiveData().material_price("cement", "ton", "Cairo", reference=9650)["usable"] is False
    write_material(live_dir, observed=(dt.date.today() - dt.timedelta(days=200)).isoformat())
    assert "older than" in bw_live.LiveData().material_price("cement", "ton", "Cairo", reference=9650)["reason"]


@needs_data
def test_material_agent_uses_a_live_price_and_says_so(live_dir):
    write_material(live_dir)
    out = load_agent("material").run_agent({"built_area_m2": 1000, "governorate": "Cairo"}, {})
    rows = {r["material"]: r for r in out["items"]}
    assert rows["cement"]["unit_price_egp"] == 9000 and rows["cement"]["price_source"].startswith("live import")
    assert not rows["steel"]["price_source"].startswith("live import")
    assert out["live_prices_used"] == 1


@needs_data
def test_material_agent_unchanged_without_live_data(no_live):
    out = load_agent("material").run_agent({"built_area_m2": 1000, "governorate": "Cairo"}, {})
    assert out["live_prices_used"] == 0

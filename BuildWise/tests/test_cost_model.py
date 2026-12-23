"""Full project cost: structure + finishing + MEP + permits (+ land, + financing) in the report."""
import importlib.util
from pathlib import Path

from app.security import ensure_production_safe

AGENTS = Path(__file__).resolve().parents[1] / "buildwise_agents_split" / "agents_split"


def report():
    spec = importlib.util.spec_from_file_location("agent_report_cost_t", AGENTS / "report_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def run(payload, structure=10_000_000, revenue=25_000_000, area=1000, lending=None, months=24):
    budget = {"total_budget_egp": structure}
    if lending is not None:
        budget["live_context"] = {"available": True, "lending_rate_pct": {"value": lending}}
    results = {"investment": {"data": {"estimated_revenue_egp": revenue}},
               "budget": {"data": budget}, "planning": {"data": {"duration_months": months}},
               "property": {"data": {"built_area_m2": area}}, "risk": {"data": {"overall_level": "low"}}}
    return report().run_agent(payload, {"previous_results": results})


def test_defaults_add_finishing_mep_and_permits():
    out = run({"cost_assumptions": {}})
    c = out["full_cost"]
    assert (c["finishing_egp"], c["mep_egp"], c["permits_egp"]) == (4_000_000, 1_500_000, 300_000)
    assert c["total_egp"] == 15_800_000 and c["land_included"] is False
    assert out["roi_pct"] == round((25_000_000 - 15_800_000) / 15_800_000 * 100, 1)
    assert any("Land price not entered" in w for w in out["warnings"])


def test_land_price_is_included_and_removes_the_warning():
    out = run({"cost_assumptions": {"land_price_egp": 5_000_000}})
    assert out["full_cost"]["total_egp"] == 20_800_000 and out["roi_pct"] == 20.2
    assert not [w for w in out["warnings"] if "Land price" in w]


def test_the_user_can_override_every_assumption():
    out = run({"cost_assumptions": {"finishing_per_m2_egp": 0, "mep_pct": 0, "permits_pct": 0}})
    assert out["full_cost"]["total_egp"] == 10_000_000


def test_without_cost_assumptions_the_old_behaviour_is_unchanged():
    out = run({})
    assert out["full_cost"] is None and out["total_project_cost_egp"] == 10_000_000
    assert out["roi_pct"] == 150.0 and out["decision"] == "review before proceeding"   # ROI > 100 guard


def test_full_cost_turns_an_unrealistic_roi_into_a_real_decision():
    out = run({"cost_assumptions": {"land_price_egp": 5_000_000}})
    assert out["roi_pct"] < 100 and out["decision"] == "proceed to detailed study"


def test_client_budget_is_compared_with_the_full_cost_not_the_structure_alone():
    out = run({"cost_assumptions": {}, "client_budget_egp": 12_000_000})      # covers the structure, not the total
    assert out["budget_check"]["status"] == "shortfall" and out["budget_check"]["estimated_budget_egp"] == 15_800_000
    assert out["decision"] == "review before proceeding"


def test_financing_uses_the_live_lending_rate():
    out = run({"cost_assumptions": {"financed_share_pct": 50}}, lending=25, months=24)
    base = 15_800_000
    assert out["full_cost"]["financing_egp"] == round(base * 0.5 * 0.25 * 2 * 0.5)
    no_rate = run({"cost_assumptions": {"financed_share_pct": 50}}, lending=None)
    assert no_rate["full_cost"]["financing_egp"] == 0 and any("financing not included" in w.lower() for w in no_rate["warnings"])


def test_arabic_summary_lists_the_cost_parts():
    line = run({"cost_assumptions": {"land_price_egp": 5_000_000}})["summary_ar"][0]
    assert "التكلفة الكلية" in line and "أرض" in line and "20,800,000" in line


# ---------------- production safety ----------------
def test_production_refuses_to_start_without_a_real_key():
    import pytest
    for key in (None, "", "   ", "short"):
        with pytest.raises(RuntimeError):
            ensure_production_safe("production", key)
    ensure_production_safe("production", "x" * 16)
    ensure_production_safe("development", None)      # local development stays frictionless


def test_inflation_stress_uses_the_same_cost_as_the_roi():
    out_budget = {"total_budget_egp": 10_000_000,
                  "live_context": {"available": True, "inflation_pct": {"value": 30}}}
    results = {"investment": {"data": {"estimated_revenue_egp": 25_000_000}}, "budget": {"data": out_budget},
               "planning": {"data": {"duration_months": 12}}, "property": {"data": {"built_area_m2": 1000}},
               "risk": {"data": {"overall_level": "low"}}}
    out = report().run_agent({"cost_assumptions": {}}, {"previous_results": results})
    stress = out["live_data"]["cost_inflation_stress"]
    assert stress["budget_egp"] == round(15_800_000 * 1.3)          # the full cost, not the 10 M structure
    assert stress["roi_pct"] < out["roi_pct"]                       # a downside can never look better


def test_invalid_cost_values_fall_back_to_defaults_instead_of_crashing():
    out = run({"cost_assumptions": {"finishing_per_m2_egp": "abc", "mep_pct": -5, "permits_pct": float("inf"),
                                    "land_price_egp": "x", "financed_share_pct": 500}})
    c = out["full_cost"]
    assert c["finishing_egp"] == 4_000_000 and c["mep_egp"] == 1_500_000 and c["permits_egp"] == 300_000
    assert c["land_included"] is False and c["assumptions"]["financed_share_pct"] == 100.0
    assert any("not a valid number" in w for w in out["warnings"])

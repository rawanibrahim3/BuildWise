"""The report compares the client's available budget with the estimated budget."""
import importlib.util
from pathlib import Path

AGENTS = Path(__file__).resolve().parents[1] / "buildwise_agents_split" / "agents_split"


def report():
    spec = importlib.util.spec_from_file_location("agent_report_budget_t", AGENTS / "report_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def run(client_budget, estimated=10_000_000, revenue=14_000_000, risk="low"):
    results = {"investment": {"data": {"estimated_revenue_egp": revenue, "roi_pct": 40}},
               "budget": {"data": {"total_budget_egp": estimated}},
               "planning": {"data": {"duration_months": 12}},
               "property": {"data": {}}, "risk": {"data": {"overall_level": risk}}}
    p = {} if client_budget is None else {"client_budget_egp": client_budget}
    return report().run_agent(p, {"previous_results": results})


def test_shortfall_turns_a_good_project_into_review_and_explains_why():
    out = run(8_000_000)
    assert out["decision"] == "review before proceeding"
    chk = out["budget_check"]
    assert chk["status"] == "shortfall" and chk["gap_egp"] == 2_000_000 and chk["coverage_pct"] == 80.0
    assert any("shortfall 2,000,000" in w for w in out["warnings"])
    assert "2,000,000" in out["summary_ar"][0] or "2,000,000" in out["summary_ar"][0].replace("،", ",")


def test_covered_budget_does_not_change_the_decision():
    out = run(12_000_000)
    assert out["decision"] == "proceed to detailed study"
    assert out["budget_check"]["status"] == "covered" and out["budget_check"]["margin_pct"] == 20.0
    assert not [w for w in out["warnings"] if "budget" in w.lower()]


def test_a_thin_margin_is_flagged_but_does_not_block():
    out = run(10_300_000)
    assert out["budget_check"]["status"] == "tight" and out["decision"] == "proceed to detailed study"
    assert any("only 3.0%" in w for w in out["warnings"])


def test_without_a_client_budget_nothing_changes():
    out = run(None)
    assert out["budget_check"] is None and out["decision"] == "proceed to detailed study"


def test_bad_values_are_ignored_not_fatal():
    for bad in ("abc", -1, 0):
        assert run(bad)["budget_check"] is None


def test_a_negative_roi_stays_not_recommended_even_if_the_budget_is_fine():
    assert run(20_000_000, revenue=8_000_000)["decision"] == "not recommended"

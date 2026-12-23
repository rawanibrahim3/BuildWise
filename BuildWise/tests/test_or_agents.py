"""The operations research results inside the agents (planning, workforce, material, budget, risk, investment)."""
import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data_production"
AGENTS = ROOT / "buildwise_agents_split" / "agents_split"
needs_data = pytest.mark.skipif(not (DATA / "agent_quotes.csv").exists(),
                                reason="run tools/build_production_data.py first")


def load_agent(name):
    spec = importlib.util.spec_from_file_location(f"agent_{name}_or", AGENTS / f"{name}_agent" / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def ctx(**results):
    return {"previous_results": {k: {"data": v} for k, v in results.items()}}


@pytest.fixture(scope="module")
def planned():
    plan = load_agent("planning").run_agent({"built_area_m2": 1800, "floors": 5, "target_months": 10},
                                            ctx(property={"governorate": "القاهرة"}))
    return plan


def test_planning_adds_cpm_risk_and_crashing(planned):
    orr = planned["operations_research"]
    assert planned["total_work_days"] == 390                      # the original answer is unchanged
    assert orr["optimized_days"] < orr["sequential_days"] == 390
    assert orr["critical_path"][0] == "foundations" and orr["critical_path"][-1] == "flooring_paint"
    assert orr["schedule_risk"]["p50_days"] <= orr["schedule_risk"]["p90_days"]
    trade = orr["time_cost_tradeoff"]
    assert trade["target_met"] and trade["final_days"] <= 10 * 26 and trade["extra_cost_egp"] > 0


def test_planning_without_target_has_no_crashing():
    plan = load_agent("planning").run_agent({"built_area_m2": 900, "floors": 3}, {})
    assert "time_cost_tradeoff" not in plan["operations_research"]


def test_workforce_crew_plan_never_raises_the_peak(planned):
    crews = load_agent("workforce").run_agent({}, ctx(planning=planned))["crew_plan"]
    assert crews["peak_after"] <= crews["peak_before"]
    assert set(crews["crew_by_activity"]) == set(planned["operations_research"]["network"])


def test_workforce_without_a_plan_still_works():
    out = load_agent("workforce").run_agent({"built_area_m2": 900, "total_work_days": 300}, {})
    assert out["labor_cost_egp"] > 0 and out["crew_plan"] is None


@needs_data
def test_material_procurement_respects_the_deadline(planned):
    agent = load_agent("material")
    free = agent.run_agent({}, ctx(planning=planned))["procurement_optimization"]
    fast = agent.run_agent({"max_delivery_days": 7}, ctx(planning=planned))["procurement_optimization"]
    assert free["available"] and fast["available"]
    assert fast["recommended"]["slowest_delivery_days"] <= 7
    assert fast["recommended"]["total_cost_egp"] >= free["recommended"]["total_cost_egp"]   # a constraint never helps


@needs_data
def test_material_supplier_limit_and_rating(planned):
    out = load_agent("material").run_agent({"max_suppliers": 2, "min_reliability": 3.5},
                                           ctx(planning=planned))["procurement_optimization"]
    assert len(out["consolidation"]["suppliers_used"]) <= 2
    assert all(p["reliability"] >= 3.5 for p in out["recommended"]["picks"])


@needs_data
def test_investment_simulation_and_portfolio():
    inv = load_agent("investment").run_agent(
        {"built_area_m2": 1800, "cost_per_m2_egp": 12000, "portfolio_budget_egp": 50_000_000,
         "portfolio_governorate": "القاهرة"}, ctx(property={"governorate": "القاهرة"}))
    sim = inv["roi_simulation"]
    assert sim["roi_pct_p10"] <= sim["roi_pct_p50"] <= sim["roi_pct_p90"]
    assert 0 <= sim["probability_of_loss"] <= 1
    port = inv["portfolio_optimization"]
    assert port["available"] and port["total_cost_egp"] <= 50_000_000
    assert port["three_year_net_income_egp"] >= port["greedy_by_yield"]["three_year_net_income_egp"]


def test_budget_cost_risk_and_risk_agent_pass_it_on(planned):
    budget = load_agent("budget").run_agent({"built_area_m2": 1800}, ctx(planning=planned))
    cr = budget["cost_risk"]
    assert cr["cost_p50_egp"] <= cr["cost_p80_egp"] <= cr["cost_p90_egp"]
    assert 0 <= cr["confidence_current_budget"] <= 1
    risk = load_agent("risk").run_agent({}, ctx(planning=planned, budget=budget))
    assert risk["quantified_risk"]["schedule"]["p80_days"] == planned["operations_research"]["schedule_risk"]["p80_days"]
    assert risk["quantified_risk"]["cost"]["cost_p80_egp"] == cr["cost_p80_egp"]

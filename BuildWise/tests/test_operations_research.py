"""Operations research toolkit (_shared/bw_or.py): every algorithm is checked against a case worked out by hand."""
import pytest

import bw_or  # conftest puts _shared on sys.path

NET = {"a": {"duration": 10, "preds": []}, "b": {"duration": 20, "preds": ["a"]},
       "c": {"duration": 5, "preds": ["a"]}, "d": {"duration": 7, "preds": ["b", "c"]}}


def test_cpm_duration_critical_path_and_slack():
    r = bw_or.cpm(NET)
    assert r["duration"] == 37
    assert r["critical_path"] == ["a", "b", "d"]
    assert r["activities"]["c"]["slack"] == 15 and not r["activities"]["c"]["critical"]
    assert r["activities"]["c"]["free_slack"] == 15


def test_cpm_rejects_cycles_unknown_predecessors_and_empty_networks():
    with pytest.raises(ValueError):
        bw_or.cpm({"a": {"duration": 1, "preds": ["b"]}, "b": {"duration": 1, "preds": ["a"]}})
    with pytest.raises(ValueError):
        bw_or.cpm({"a": {"duration": 1, "preds": ["zzz"]}})
    with pytest.raises(ValueError):
        bw_or.cpm({})


def test_monte_carlo_is_deterministic_and_ordered():
    one = bw_or.monte_carlo_schedule(NET, target_days=40)
    two = bw_or.monte_carlo_schedule(NET, target_days=40)
    assert one == two
    assert one["p50_days"] <= one["p80_days"] <= one["p90_days"]
    assert one["criticality_index"]["c"] < one["criticality_index"]["b"]
    assert one["criticality_index"]["b"] > 0.9
    assert 0 <= one["probability_meet_target"] <= 1


def test_monte_carlo_with_no_uncertainty_equals_the_plan():
    r = bw_or.monte_carlo_schedule(NET, optimistic=1.0, pessimistic=1.0, target_days=37)
    assert r["p50_days"] == r["p90_days"] == 37
    assert r["probability_meet_target"] == 1.0


def test_crashing_uses_the_cheapest_critical_activities():
    crash = {"a": {"max_days": 3, "cost_per_day": 500}, "b": {"max_days": 5, "cost_per_day": 1000},
             "d": {"max_days": 2, "cost_per_day": 2000}}
    r = bw_or.crash_schedule(NET, crash, 32)
    assert r["target_met"] and r["final_days"] == 32
    assert r["crashed_days"] == {"a": 3, "b": 2}          # cheapest first: 3 x 500 + 2 x 1000
    assert r["extra_cost_egp"] == 3500


def test_crashing_reports_when_the_target_is_impossible():
    r = bw_or.crash_schedule(NET, {"a": {"max_days": 1, "cost_per_day": 10}}, 10)
    assert not r["target_met"] and r["final_days"] == 36


def test_crashing_handles_two_parallel_critical_paths():
    net = {"x": {"duration": 10, "preds": []}, "y": {"duration": 10, "preds": []}}
    r = bw_or.crash_schedule(net, {"x": {"max_days": 2, "cost_per_day": 1}, "y": {"max_days": 2, "cost_per_day": 1}}, 8)
    assert r["target_met"] and r["extra_cost_egp"] == 4     # both paths must be shortened by 2 days


def test_resource_levelling_lowers_the_peak_without_moving_the_end():
    net = {"a": {"duration": 10, "preds": []}, "b": {"duration": 20, "preds": ["a"]},
           "c": {"duration": 5, "preds": ["a"]}, "e": {"duration": 5, "preds": ["a"]},
           "d": {"duration": 7, "preds": ["b", "c", "e"]}}
    sched = bw_or.cpm(net)
    r = bw_or.level_resources(sched, {"a": 2, "b": 3, "c": 6, "e": 6, "d": 2})
    assert r["peak_before"] == 15 and r["peak_after"] < r["peak_before"]
    for name, shift in r["shifted_days"].items():            # never beyond the free slack
        assert shift <= sched["activities"][name]["free_slack"]


REQ = [{"id": "cem", "quantity": 100}, {"id": "st", "quantity": 10}]
OFF = {"cem": [{"supplier_id": "S1", "unit_price": 10, "delivery_days": 9},
               {"supplier_id": "S2", "unit_price": 12, "delivery_days": 3},
               {"supplier_id": "S3", "unit_price": 11, "delivery_days": 5}],
       "st": [{"supplier_id": "S2", "unit_price": 100, "delivery_days": 4},
              {"supplier_id": "S1", "unit_price": 90, "delivery_days": 12}]}


def test_procurement_frontier_is_the_pareto_set():
    r = bw_or.procurement_frontier(REQ, OFF)
    assert [(f["delivery_cap_days"], f["total_cost"]) for f in r["frontier"]] == [(4, 2200), (5, 2100), (9, 2000), (12, 1900)]
    assert r["cheapest"]["total_cost"] == 1900 and r["fastest"]["delivery_cap_days"] == 4
    assert r["unsupplied"] == []


def test_procurement_lists_materials_with_no_offer():
    r = bw_or.procurement_frontier(REQ + [{"id": "gold", "quantity": 1}], OFF)
    assert r["unsupplied"] == ["gold"] and r["baseline"] == 1900


def test_consolidation_limits_suppliers_at_minimum_extra_cost():
    base = bw_or.procurement_frontier(REQ, OFF)["cheapest"]["picks"]
    one = bw_or.consolidate_suppliers(base, REQ, OFF, 1)
    assert one["suppliers_used"] == ["S1"] and one["total_cost"] == 1900
    fast = bw_or.consolidate_suppliers(base, REQ, OFF, 1, cap=5)
    assert fast["suppliers_used"] == ["S2"] and fast["total_cost"] == 2200   # only S2 delivers both within 5 days
    with pytest.raises(ValueError):
        bw_or.consolidate_suppliers(base, REQ, OFF, 1, cap=3)   # nobody delivers steel within 3 days


def test_knapsack_beats_greedy_and_respects_the_budget():
    items = [{"id": "x", "cost": 60, "value": 10}, {"id": "y", "cost": 50, "value": 7}, {"id": "z", "cost": 50, "value": 7}]
    r = bw_or.knapsack(items, 100)
    assert sorted(i["id"] for i in r["selected"]) == ["y", "z"]        # greedy by value would take only x
    assert r["total_value"] == 14 and r["total_cost"] <= 100


def test_knapsack_edge_cases():
    assert bw_or.knapsack([{"id": "big", "cost": 500, "value": 5}], 100)["selected"] == []
    with pytest.raises(ValueError):
        bw_or.knapsack([], 0)


def test_percentile_and_simulate():
    assert bw_or.percentile([1, 2, 3, 4, 5], 50) == 3
    sim = bw_or.simulate(lambda rng: rng.uniform(0, 1), runs=500)
    assert 0.4 < sim["mean"] < 0.6 and sim["p10"] < sim["p90"]


def test_resource_constrained_respects_cap_and_precedence():
    net = {"a": {"duration": 4, "preds": []}, "b": {"duration": 4, "preds": ["a"]}, "c": {"duration": 4, "preds": ["a"]}}
    demand = {"a": 2, "b": 3, "c": 3}
    free = bw_or.resource_constrained(net, demand, 6)
    assert free["duration"] == 8 and free["peak"] == 6          # b and c run together
    capped = bw_or.resource_constrained(net, demand, 3)
    assert capped["duration"] == 12 and capped["peak"] <= 3      # b then c
    assert capped["starts"]["b"] >= 4 and capped["starts"]["c"] >= 4
    with pytest.raises(ValueError):
        bw_or.resource_constrained(net, demand, 2)


def test_crew_cap_tradeoff_first_row_is_the_unconstrained_plan():
    net = {"a": {"duration": 4, "preds": []}, "b": {"duration": 4, "preds": ["a"]}, "c": {"duration": 4, "preds": ["a"]}}
    rows = bw_or.crew_cap_tradeoff(net, {"a": 2, "b": 3, "c": 3})
    assert rows[0]["extra_days"] == 0 and rows[0]["crew_cap"] == 6
    assert all(r["crew_cap"] >= 3 for r in rows) and rows[-1]["extra_days"] > 0
    assert [r["extra_days"] for r in rows] == sorted(r["extra_days"] for r in rows)

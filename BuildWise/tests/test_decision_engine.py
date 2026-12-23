"""Manual example: labour 100, materials 1000, contingency 110, market 600 vs supplier 500, total 2000."""
import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "buildwise_agents_split" / "agents_split" / "_shared"))
import bw_decision, bw_or

NET = {"a": {"duration": 10, "preds": []}, "b": {"duration": 10, "preds": []}}
OK = {"budget": {"labor_cost_egp": 100, "materials_cost_egp": 1000, "contingency_egp": 110,
                 "cost_risk": {"multipliers": {"labor": [1, 1, 1], "materials": [1, 1, 1]}}},
      "planning": {"operations_research": {"network": NET, "schedule_risk": {"p80_days": 11}}},
      "workforce": {"crew_by_activity": {"a": 5, "b": 5}},
      "material": {"procurement_optimization": {"market_median_cost_egp": 600, "unsupplied": ["bricks"],
                   "frontier": [{"slowest_delivery_days": 8, "total_cost_egp": 500}]}}}

def run(financing=0, **payload):
    return bw_decision.decide(OK, payload, 2000, 3000, financing)

class Decision(unittest.TestCase):
    def test_saving_counted_once(self):
        b = run()["recommended"]
        self.assertEqual(b["procurement_saving_egp"], 100)
        self.assertEqual(b["materials_cost_egp"], 900)          # 1000 - 100, unquoted part kept
        self.assertEqual(b["required_budget_egp"], 1790)        # 2000 - 110 - 100 + 0
        self.assertEqual(b["estimated_cost_egp"], 1890)         # 2000 - 100 * 1.1
    def test_missing_quotes_listed(self):
        self.assertEqual(run()["unquoted_materials"], ["bricks"])
    def test_worker_limit(self):
        b = run(max_workers=5)["recommended"]
        self.assertEqual((b["max_workers"], b["project_days"]), (5, 20))
        self.assertTrue(20 < b["p80_days"] <= 27)               # two 10-day tasks in series, each at most 13.5
        self.assertEqual(run(max_workers=4)["status"], "infeasible")
    def test_longer_schedule_costs_financing(self):
        rows = {r["max_workers"]: r for r in run(financing=200, max_workers=5)["scenarios"]}
        self.assertGreater(rows[5]["required_budget_egp"], rows[10]["required_budget_egp"])
    def test_deadline_vs_workers_infeasible(self):
        self.assertEqual(run(max_workers=5, max_p80_days=15)["status"], "infeasible")
    def test_precedence(self):
        net = {"a": {"duration": 3, "preds": []}, "b": {"duration": 2, "preds": ["a"]}}
        r = bw_or.resource_constrained(net, {"a": 1, "b": 1}, 5)
        self.assertGreaterEqual(r["starts"]["b"], r["starts"]["a"] + 3)
    def test_missing_output(self):
        self.assertEqual(bw_decision.decide({}, {}, 2000, 3000)["status"], "not_evaluated")

class Integration(unittest.TestCase):
    def test_delay_cost(self):
        self.assertIn("No delay cost given", " ".join(run()["explanation"]))
        a, b = run()["recommended"], run(delay_cost_per_day_egp=10)["recommended"]
        self.assertEqual(b["delay_penalty_egp"], round(10 * b["p80_days"]))
        self.assertEqual(a["required_budget_egp"], b["required_budget_egp"])  # never added to budget

    def test_report_values_consistent(self):
        import importlib.util, types
        try:
            import fastapi, pydantic  # noqa: F401  (use the real ones when installed)
        except ImportError:
            class App:
                def __init__(s, **k): pass
                def get(s, *a, **k): return lambda f: f
                post = get
            sys.modules["fastapi"] = types.SimpleNamespace(FastAPI=App)
            sys.modules["pydantic"] = types.SimpleNamespace(BaseModel=object, Field=lambda **k: None)
        path = Path(__file__).resolve().parents[1] / "buildwise_agents_split/agents_split/report_agent/main.py"
        spec = importlib.util.spec_from_file_location("report_under_test", path)
        m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        data = {**OK, "budget": {**OK["budget"], "total_budget_egp": 2000},
                "investment": {"estimated_revenue_egp": 3000}, "risk": {"overall_level": "low"}}
        r = m.run_agent({}, {"previous_results": {k: {"data": v} for k, v in data.items()}})
        best, c = r["or_decision"]["recommended"], r["comparison"]
        self.assertEqual(r["roi_pct"], c["original"]["roi_pct"])              # original preserved
        self.assertEqual(c["final"]["roi_pct"], best["roi_pct_at_p80"])
        self.assertEqual(c["final"]["budget_egp"], best["required_budget_egp"])
        self.assertEqual(c["final"]["decision"], r["decision"])

    def test_final_decision_uses_optimized_budget_affordability(self):
        import importlib.util, types
        try:
            import fastapi, pydantic  # noqa: F401
        except ImportError:
            class App:
                def __init__(s, **k): pass
                def get(s, *a, **k): return lambda f: f
                post = get
            sys.modules["fastapi"] = types.SimpleNamespace(FastAPI=App)
            sys.modules["pydantic"] = types.SimpleNamespace(BaseModel=object, Field=lambda **k: None)
        path = Path(__file__).resolve().parents[1] / "buildwise_agents_split/agents_split/report_agent/main.py"
        spec = importlib.util.spec_from_file_location("report_budget_check", path)
        m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        data = {**OK, "budget": {**OK["budget"], "total_budget_egp": 2000},
                "investment": {"estimated_revenue_egp": 3000}, "risk": {"overall_level": "low"}}
        context = {"previous_results": {k: {"data": v} for k, v in data.items()}}
        # The original estimate is short by EGP 200, but OR reduces required budget to EGP 1,790.
        covered = m.run_agent({"client_budget_egp": 1970}, context)
        self.assertEqual(covered["budget_check"]["status"], "shortfall")
        self.assertEqual(covered["optimized_budget_check"]["status"], "covered")
        self.assertEqual(covered["decision"], "proceed to detailed study")
        # If the optimized budget is still above the client's limit, the final decision must remain review.
        short = m.run_agent({"client_budget_egp": 1700}, context)
        self.assertEqual(short["or_decision"]["status"], "infeasible")
        self.assertEqual(short["decision"], "not feasible under constraints")

    def test_dashboard_has_decision_section(self):
        html = (Path(__file__).resolve().parents[1] / "app/static/index.html").read_text(encoding="utf-8")
        for text in ("function decisionHtml", "+decisionHtml(r)", "Original estimate", "rejected_because"):
            self.assertIn(text, html)

if __name__ == "__main__":
    unittest.main()

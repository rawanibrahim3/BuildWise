# BuildWise v4 — OR decision and audit fixes

## Changes

1. **Final decision uses optimized affordability.** The Decision & Report agent now checks the client's available budget against the selected OR scenario's P80 required budget. An original-estimate shortfall no longer incorrectly overrides an optimized scenario that is actually affordable; if no OR candidate satisfies the hard budget constraint, the report marks the project as infeasible under the supplied constraints.
2. **Arabic summary ordering.** Client-budget coverage and full cost breakdown are shown before the OR recommendation, so the first summary lines communicate the financial constraint and cost components.
3. **Delay-cost meaning documented.** `delay_cost_per_day_egp` is explicitly an economic ranking allowance per P80 project day, used only to rank scenarios. It is not a late penalty and is not added to reported budget or ROI. A contractual penalty needs a deadline-aware calculation and must not be entered as this field.
4. **Knapsack claims corrected.** The implementation is described as conservative grid-based 0/1 dynamic programming. It is exact to the pound only when `grid_egp == 1`; a coarser grid preserves budget feasibility but does not guarantee the globally optimal portfolio.
5. **Documentation updated.** OR decision integration, exposed/API-only constraints, and heuristic limitations are documented in `docs/OPERATIONS_RESEARCH.md`.
6. **Regression coverage added.** A report integration test checks both an original shortfall that becomes affordable after OR optimization and a budget that leaves no feasible OR candidate.

## Verification

- Focused regression suite: **52 passed** (`test_decision_engine`, `test_client_budget`, `test_cost_model`, `test_operations_research`, `test_or_agents`).
- Full project suite: attempted, but exceeded the execution time limit in this environment; it is not claimed as passing.
- Run locally from the project root: `python -m pytest -q`.

## Important modeling limits

- Crew-constrained scheduling and crashing are heuristic candidate-generation methods, not proofs of global optimality.
- P80 is a simulation percentile based on the model's assumptions; it is not a guaranteed completion date.
- Supplier and cash-flow data may be synthetic or estimated; verify quotes and assumptions before treating outputs as market facts.

# Operations research in BuildWise

All algorithms live in one file with no extra dependencies: `buildwise_agents_split/agents_split/_shared/bw_or.py`.
Each agent calls it and adds new keys to its result. **No existing key changed**, and if an OR step fails the agent still
returns its normal answer (the error is reported inside the new key).

> **ملخص بالعربي:** أضفنا بحوث العمليات في كل agent. الـ Planning بيحسب المسار الحرج وبيعمل محاكاة مخاطر الجدول وبيلاقي أرخص طريقة لتقصير المدة. الـ Workforce بيوزّع العمال ويقلل الذروة. الـ Material بيختار أرخص موردين بشرط وقت التوريد. الـ Investment بيحاكي العائد وبيختار أفضل عقارات في ميزانية معينة. الـ Budget بيحسب ثقة الميزانية والـ contingency المناسب. كل الأرقام assumptions واضحة في الـ output.

| Agent | New key | Method | Optional inputs (payload) |
|---|---|---|---|
| Planning | `operations_research` | CPM (critical path, slack), Monte Carlo schedule risk (P50/P80/P90, criticality index), time-cost trade-off (crashing) | `target_months` |
| Workforce | `crew_plan` | Crew size per activity from the CPM network + resource levelling inside free slack | none (uses the Planning result) |
| Material | `procurement_optimization` | Cost vs delivery-time Pareto frontier, deadline / rating constraints, supplier consolidation | `max_delivery_days`, `min_reliability`, `max_suppliers` |
| Investment | `roi_simulation`, `portfolio_optimization` | Monte Carlo ROI (P10/P50/P90, chance of loss, break-even price); exact 0/1 knapsack for choosing properties | `portfolio_budget_egp`, `portfolio_governorate` |
| Budget | `cost_risk` | Monte Carlo on labour and materials: confidence of the current budget, contingency for 80% / 90% confidence | none |
| Risk | `quantified_risk` | Passes the schedule and cost simulations on as evidence | none |
| Decision & Report | `or_decision`, `comparison` | Enumerates feasible schedule / crew / procurement scenarios, applies hard constraints, then selects the lowest objective | `client_budget_egp`, `max_workers`, `max_p80_days`, `max_delivery_days`, `delay_cost_per_day_egp` |

The dashboard shows the OR decision and original-versus-optimized comparison in the project report. The first four optional
constraints are exposed in the project form when supported by that form version. `delay_cost_per_day_egp` is currently an
API input (not a visible form field); pass it in the workflow request when applicable.

## How each method works

**CPM.** Forward and backward pass over the activity network. Planning splits the 3 phases into 7 activities (structure in two
halves, finishing in four trades) so masonry and MEP can start after the lower floors. This overlap is an assumption listed in the
output (`assumptions`); `sequential_days` keeps the old sum of phases.

**Schedule risk.** Every duration is triangular (0.95x, 1x, pessimistic x). The pessimistic ratio comes from the historical delay factor
(`max(1.15, 1 + 3 x (factor - 1))`). `probability_meet_target` is the chance of finishing within the planned (overlapped) duration.
It is usually low, because a plan built on most-likely durations is met rarely: read P80 as the realistic date.

**Time-cost trade-off.** Greedy crashing: one day at a time from the cheapest critical activity (or the cheapest pair when two
critical paths run in parallel). Cost per crashed day = built m2 x 15 EGP (placeholder), up to 20% of an activity. Change both in
`A` of the planning agent.

**Resource levelling.** Non-critical activities are delayed only inside their *free* slack, so no successor moves and the end
date never changes.

**Procurement.** Materials are independent, so for every delivery cap the cheapest offer per material is exact. Raw quote prices of one
material differ ~4x (different specs), so offers are compared on the price index (quote / list price), like the existing
"cheapest supplier" rule, then converted to EGP with the material's market price. Quantity limits of single quotes are not checked.
With `max_suppliers`, small cases (<= 14 suppliers) are solved exactly, larger ones greedily.

**Portfolio.** 0/1 knapsack (dynamic programming) over at most the 600 highest-yield properties that have both a price and a cash-flow
scenario. Value = 3-year net operating income. Costs are rounded up to a grid, so the selected set never exceeds the budget.
When `grid_egp` is 1 EGP, the cost representation is exact to the pound; when the grid is larger, the method is conservative
and feasible but is not guaranteed to find the globally optimal portfolio. The result is compared with the usual
"best yield first" greedy choice (`gain_vs_greedy_egp`). The cash flows in the data are synthetic scenarios.

**Integrated decision.** The Decision & Report agent now uses the best feasible OR candidate to populate `comparison.final` and
the report's final budget / ROI / duration. It also re-checks the client's available budget against the optimized P80 budget.
`delay_cost_per_day_egp` is interpreted as an economic ranking allowance per P80 project day: it contributes to
`required_budget_egp + rate * P80_days` for scenario ranking only; it is not added to the reported budget or ROI. Do not use
this field for a contractual late penalty unless the payload is extended with a contractual deadline and the penalty is
calculated only for days beyond that deadline.

## Honest limits

* The uncertainty ranges (`OR_A`, `COST_RISK`, `schedule risk`) are assumptions, not fitted to your data. They are printed in every result.
* Simulations treat activities and cost blocks as independent. Real delays are correlated, so real spreads are wider.
* Crew-limited scheduling and crashing are heuristic candidate generation, not a proof of global optimality.
* The integrated decision chooses the best feasible candidate among the generated scenarios; it is not a global optimum proof.
* `delay_cost_per_day_egp` is a ranking allowance, not a contractual delay penalty and not part of the reported cost / ROI.

Tests: `tests/test_operations_research.py` (algorithms, worked by hand), `tests/test_or_agents.py` (agents),
`tests/test_decision_engine.py` (scenario selection and report integration), plus the full project test suite.

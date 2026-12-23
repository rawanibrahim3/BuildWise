# BuildWise – Data Quality Report

Reproduce: `python tools/audit_data.py --library <FINAL_PRO_AGENT/FINAL_PRO_AGENT>` → `reports/data_quality_findings.csv`.
Scope: 54 unique CSV contents (80 files; the rest are byte-identical copies in several agent folders), ~1.4 GB.

## 0. The single most important fact
**All data is synthetic** (the project README says so; columns such as `data_source`, `missing_document_simulated`,
`unverified_synthetic_mapping` confirm it). Categorical columns are near-uniform and statuses are mutually independent.
Conclusions drawn from it are demonstrations of the pipeline, not market facts.

## 1. What passed (executed, not assumed)
* Primary keys unique & non-null: property, project, quote, requirement, phase, task (all 0 violations).
* Foreign keys resolve: quotes→requirements, quotes→suppliers, phases→projects, tasks→phases, investments→properties,
  cashflows→investments, budgets→projects (0 orphans).
* Every quote matches its requirement's project, material and quantity; exactly 2 quotes per requirement.
* Arithmetic identities hold: price = price/m² × area; budget total = sum of components; requirement line = qty × price;
  phase dates ordered; phase spans ≈ planned duration (0.99×).
* **Checked and NOT defects** (my first formulas were wrong): gross yield is computed on purchase + renovation cost;
  risk_score = probability × impact weight within rounding.
* Inventory movement signs, worker trade vs assignment trade: consistent.

## 2. Defects found (counts from the audit script)
| ID | Sev | Finding | Violations |
|---|---|---|---|
| Q8a | High | Quotes that are not `متاح` (available): 43,403 pending + 43,414 expired | 86,817 / 130,236 |
| Q8b | High | AVAILABLE quotes from suppliers whose own `service_radius_km` cannot reach the project's governorate (capital-to-capital approximation) | 30,476 / 43,419 |
| Q8c | Med | AVAILABLE quotes for a pair the catalog marks `out_of_stock` | 10 |
| Q7 | High | Catalog rows with `stock_status = unknown` (synthetic "relationship repair"): stock cannot be verified for 99.94 % of quoted pairs | 129,806 / 149,806 |
| Q1 | High | Property linked to more than one project | 200 / 3,500 links |
| Q1b/c | High | "Project site" links to non-land properties / area outside 0.5–2× the project's land | 1,001 and 1,023 / 1,150 |
| Q2 | High | `net_operating_income_egp` excludes `other_expenses_egp` (NOI overstated, ≈442 M EGP over 60,000 rows) | 59,136 / 60,000 |
| Q4a/b | High | Project status independent of phase status: every "planned" project has started phases; no "completed" project has all phases completed | 2,549 / 2,549; 2,546 / 2,546 |
| Q6a/b | High | Requirement totals exceed budget materials cost by >1.5× (mean 4.4×, max 66.9×); lines > 100 M EGP | 5,468 / 10,000; 967 |
| Q9 | High | Decision alternative marked `selected` but `not_feasible` | 1,599 / 5,000 |
| Q3 | Med | `variance_egp` cannot be reproduced from planned/committed/actual | 49,998 / 50,000 |
| Q5 | Med | Tasks `not_started` with actual duration > 0 | 60,040 |
| Q10 | Med | Land with building age > 0 (5,950); title deed "yes" but legal document missing (8,398) | – |
| Q11 | Info | 75 % of phases have zero delay – any median-based delay statistic is degenerate | 59,990 / 80,000 |

## 3. Sources referenced but missing from the delivered library
`13_project_property_links.csv`, `73_property_master_enriched.csv`, `75_property_valuation_scenarios.csv` (used to build the merged
files) and the live-tool tables `55_`, `69_`, `97–101_` are **not present**. The merged outputs exist; their sources cannot be re-verified.

## 4. What was and was not changed
No source row was deleted, edited or invented. Defects are exposed as **flags or additional columns in new tables**
(`data_production/project_property_links_validated.csv`, `investment_cashflows_validated.csv`) and through the agents'
eligibility rules. Unfixable-without-fabrication items (Q3, Q4, Q5, Q6, Q9, Q10) are **documented, not repaired** – repairing them
would require inventing values. Two are encoded as strict `xfail` tests so they fail loudly when the data is regenerated correctly.

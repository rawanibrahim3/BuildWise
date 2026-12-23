# BuildWise – Business Logic Verification

Each row: what the original did → evidence → what v4 does. All numbers come from executed code (tests in `tests/test_business_logic.py`).

| # | Original behaviour | Evidence | v4 behaviour |
|---|---|---|---|
| B1 | "Usable" quote = anything not expired. Pending-confirmation quotes set prices and could be the "cheapest/fastest supplier". | 86,822 kept; 43,403 (50 %) pending. | Only `متاح` counts (market price and offers). Test: `test_only_available_status_counts`, `test_best_offers_never_unavailable`. |
| B2 | Supplier service radius and catalog stock never consulted. | 70 % of available quotes (30,476/43,419) are outside the supplier's radius; 10 are out of stock. | Offers must be in radius (when governorate known) and not out of stock. `excluded_quotes` is reported per material. |
| B3 | "Cheapest supplier" = min of per-supplier median, usually of **one** quote; mixes ~1,200 different cement/steel SKUs (4× price spread). | `quotes: 1` in agent output; p95/p5 price ≈ 4×. | Offers compared by **price index** = quote / list price of the same SKU; output states the offer's quote id, validity, index. |
| B4 | Governorate lost in the documented pipeline (Material depends only on Planning; Planning dropped it). Prices silently became "all governorates" (cement 8,780 → 4,999 EGP/t). | Run output before/after. | Planning passes governorate/city/type through; Material also accepts it from the payload; explicit `governorate_warning` if absent. |
| B5 | Fallback price = requirement's price from a *different* supplier. | Quote supplier equals requirement supplier in 79/130,236 rows. | Removed. No eligible data → documented placeholder. |
| B6 | Planning `delay_factor` = median of per-phase ratio ⇒ always 1.000. | Mean project-level ratio = 1.053; avg delay 31 days/project. | Mean project-level ratio (1.053): example project 15.0 → 15.8 months. Test: `test_planning_delay_factor_…`. |
| B7 | Risk "most delayed phases" ranked by median (all 0) ⇒ arbitrary tie order ("electrical, finishing, foundation"). | Mean delay per phase 3.80–3.94 days: no real differences. | Ranks by mean; names a phase only if >15 % above the average, otherwise says "no phase stands out". |
| B8 | Investment priced a residential project from all property types and from 3× duplicated rows. | Cairo EGP/m²: land 20.8k, apartment 28.7k, villa 39.0k, coastal 44.1k. | Filters to comparable types (≥20 rows) and one row per property. |
| B9 | Report said "proceed" even when it had flagged ROI > 100 % as unrealistic. | Code path. | ROI > 100 % ⇒ "review before proceeding". Test: `test_report_unrealistic_roi_is_not_proceed`. |

## Supplier win rate (new, because none existed)
The project contains **no win-rate calculation**; the brief's example was built as `data_production/supplier_performance.csv`.
Definition: a win exists only in a *contested* requirement (≥2 **eligible** quotes); the winner is the cheapest eligible quote.
`win_rate = wins / eligible quotes entered in contested requirements`. Never divided by all quotes (expired/pending/out-of-range
quotes and uncontested requirements are not competitions). Verified: wins ≤ contested ≤ eligible ≤ total for every supplier, and
sum(wins)×2 = sum(contested). **Result: only 749 requirements are contested, 36 suppliers have ≥5 contested quotes → `sample_ok`.
Most win rates are not statistically meaningful.** Also: 52,929 of 65,118 requirements (81 %) have **no** eligible offer.

## Not verified / out of scope
* ML: none exists in the project (no models, no sklearn/torch) – nothing to tune; no metrics invented.
* The ROI placeholder cost (12,000 EGP/m²) and per-m² material factors are hard-coded assumptions of the original authors; untested against any ground truth.
* Capital-to-capital distance approximates the service-radius test; suppliers near governorate borders may be wrongly excluded.

#!/usr/bin/env python3
"""Build the BuildWise v4 production tables from the ORIGINAL data library (never modifies it).

    python tools/build_production_data.py --library <path>/FINAL_PRO_AGENT/FINAL_PRO_AGENT [--out data_production]

Outputs (data_production/):
  agent_quotes.csv                       130,236 quotes + supplier/geo/stock/price-index columns (agents' fast path)
  agent_properties.csv                   50,000 properties, one row each (property + investment agents)
  agent_phases.csv                       80,000 phases (planning + risk agents)
  agent_workforce_projects.csv / agent_workers.csv   workforce agent (no national_id)
  best_offers_per_requirement.csv        cheapest / fastest AVAILABLE, ELIGIBLE offer per requirement
  supplier_performance.csv               win rate etc. with explicit, correct denominators
  project_property_links_validated.csv   original links + validity flags (nothing deleted)
  investment_cashflows_validated.csv     original cashflows + NOI that includes other_expenses
Everything is derived from the source files; no record is invented.
"""
import argparse
import sys
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "buildwise_agents_split" / "agents_split" / "_shared"))
import bw_common as bw  # noqa: E402

SITE = "موقع المشروع"        # relationship_type: the property IS the project site
SITE_AREA_RATIO_RANGE = (0.5, 2.0)   # property area / project land area considered a plausible site match
LAND_TYPES = {"أرض سكنية"}


def rd(path, **kw):
    return pd.read_csv(path, encoding="utf-8-sig", low_memory=False, **kw)


def find(lib, name):
    hits = sorted(lib.glob(f"*/CLEANED_DATA/{name}"))
    if not hits:
        raise FileNotFoundError(name)
    return hits[0]


def best_offers(quotes: pd.DataFrame) -> pd.DataFrame:
    """Per requirement: cheapest and fastest eligible offer; never an unavailable one.

    v5: uses the SAME eligibility rule as the agents (``bw.add_eligibility`` against each quote's own project
    governorate, one quote per supplier per requirement) and compares offers by PRICE INDEX like the Material
    agent does.  Before, this table ranked raw prices of different SKUs, so it could name a different
    'cheapest' quote than the agent shows.  Every requirement without an offer now says WHY
    (``no_offer_reason``), so missing quotes are classified instead of just counted.
    """
    q = bw.add_eligibility(quotes, per_row_target=True)
    q["in_service_range"] = q["ineligible_reason"].ne("outside_supplier_service_radius")
    q["ineligible_reason"] = q["ineligible_reason"].str.replace(r"\(.*\)", "", regex=True)
    e = q[q["eligible"]]
    cheapest = (e.sort_values(["requirement_id", "price_index", "delivery_days", "quoted_unit_price_egp", "supplier_id"])
                .groupby("requirement_id").first())
    fastest = (e.sort_values(["requirement_id", "delivery_days", "price_index", "quoted_unit_price_egp", "supplier_id"])
               .groupby("requirement_id").first())
    out = q.groupby("requirement_id").agg(project_id=("project_id", "first"), material_id=("material_id", "first"),
                                          quotes_total=("quote_id", "size"), quotes_eligible=("eligible", "sum"))
    out = out.join(cheapest[["quote_id", "supplier_id", "quoted_unit_price_egp", "delivery_days"]]
                   .add_prefix("cheapest_")).join(fastest[["quote_id", "supplier_id", "quoted_unit_price_egp", "delivery_days"]]
                                                  .add_prefix("fastest_"))
    out["status"] = out["quotes_eligible"].map(lambda n: "has_eligible_offer" if n > 0 else "no_eligible_offer")

    def why(g):
        if g["eligible"].any():
            return ""
        avail = g[g["quote_status"].map(bw.is_available_status)]
        if avail.empty:
            return "no_available_quote"            # every quote is pending or expired
        reasons = set(avail["ineligible_reason"])
        if reasons == {"outside_supplier_service_radius"}:
            return "all_available_quotes_outside_service_radius"
        if reasons == {"catalog_out_of_stock"}:
            return "all_available_quotes_out_of_stock"
        return "available_quotes_not_usable(" + "+".join(sorted(reasons)) + ")"

    out["no_offer_reason"] = q.groupby("requirement_id").apply(why, include_groups=False)
    return out.reset_index(), q


def supplier_performance(q: pd.DataFrame) -> pd.DataFrame:
    """Per supplier.  DENOMINATOR RULE: a win can only be earned in a *contested* requirement, i.e. one with
    >= 2 eligible quotes.  win_rate = wins / eligible quotes the supplier entered in contested requirements.
    (Dividing by all quotes -- including expired, pending, out-of-range quotes and uncontested requirements --
    would understate every supplier.)"""
    e = q[q["eligible"]].copy()
    n_el = e.groupby("requirement_id")["quote_id"].transform("size")
    contested = e[n_el >= 2].copy()
    contested = contested.sort_values(["requirement_id", "price_index", "delivery_days", "quoted_unit_price_egp", "supplier_id"])
    contested["win"] = ~contested.duplicated("requirement_id", keep="first")
    base = q.groupby("supplier_id").agg(supplier_name=("supplier_name", "first"),
                                        reliability_rating=("reliability_rating", "first"),
                                        quotes_total=("quote_id", "size"),
                                        quotes_eligible=("eligible", "sum"),
                                        median_price_index_all=("price_index", "median"),
                                        median_delivery_days=("delivery_days", "median"))
    c = contested.groupby("supplier_id").agg(contested_eligible_quotes=("quote_id", "size"), wins=("win", "sum"),
                                             median_price_index_contested=("price_index", "median"))
    out = base.join(c).fillna({"contested_eligible_quotes": 0, "wins": 0})
    out["contested_eligible_quotes"] = out["contested_eligible_quotes"].astype(int)
    out["wins"] = out["wins"].astype(int)
    out["win_rate"] = (out["wins"] / out["contested_eligible_quotes"]).where(out["contested_eligible_quotes"] > 0)
    out["eligible_rate"] = out["quotes_eligible"] / out["quotes_total"]
    out["sample_ok"] = out["contested_eligible_quotes"] >= 5   # win_rate is not meaningful below this
    return out.reset_index()


def link_validation(lib: Path) -> pd.DataFrame:
    links = rd(lib / "00_MERGED_DATA_LIBRARY" / "properties_with_project_links.csv")
    links = links[links["project_id"].notna()].copy()
    proj = rd(find(lib, "02_project_planning_agent.csv"), usecols=["project_id", "land_area_m2", "governorate"]
              ).rename(columns={"governorate": "project_governorate"})
    links = links.merge(proj, on="project_id", how="left")
    n_proj = links.groupby("property_id")["project_id"].transform("nunique")
    links["flag_property_in_multiple_projects"] = n_proj > 1
    is_site = links["relationship_type"].eq(SITE)
    links["site_area_ratio"] = (links["area_m2"] / links["land_area_m2"]).round(4)
    links["flag_site_not_land"] = is_site & ~links["property_type"].isin(LAND_TYPES)
    lo, hi = SITE_AREA_RATIO_RANGE
    links["flag_site_area_mismatch"] = is_site & ~links["site_area_ratio"].between(lo, hi)
    links["flag_governorate_mismatch"] = links["governorate"].map(bw.normalize) != links["project_governorate"].map(bw.normalize)
    flags = [c for c in links.columns if c.startswith("flag_")]
    links["link_valid"] = ~links[flags].any(axis=1)
    return links


def cashflow_validation(lib: Path) -> pd.DataFrame:
    cf = rd(find(lib, "17_investment_cashflows.csv"))
    cf["noi_after_other_expenses_egp"] = (cf["gross_rental_income_egp"] - cf["vacancy_loss_egp"] - cf["maintenance_egp"]
                                         - cf["property_tax_egp"] - cf["management_fee_egp"] - cf["insurance_egp"]
                                         - cf["other_expenses_egp"]).round(2)
    return cf


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", type=Path, help="original FINAL_PRO_AGENT library (full rebuild)")
    ap.add_argument("--from-production", action="store_true",
                    help="only rebuild best_offers_per_requirement.csv and supplier_performance.csv from the "
                         "existing data_production/agent_quotes.csv (the library is not needed)")
    ap.add_argument("--out", type=Path, default=ROOT / "data_production")
    a = ap.parse_args()
    lib, out = a.library, a.out
    out.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    if a.from_production:
        quotes = rd(out / "agent_quotes.csv")
        offers, q_elig = best_offers(quotes)
        offers.to_csv(out / "best_offers_per_requirement.csv", index=False, encoding="utf-8-sig")
        supplier_performance(q_elig).to_csv(out / "supplier_performance.csv", index=False, encoding="utf-8-sig")
        print(f"rebuilt offer tables from agent_quotes.csv in {time.time() - t0:.1f}s")
        return
    if lib is None:
        ap.error("--library is required unless --from-production is given")

    quotes = bw.build_quotes_table(lib / "07_MATERIAL_AGENT" / "CLEANED_DATA")
    quotes.to_csv(out / "agent_quotes.csv", index=False, encoding="utf-8-sig")

    base = rd(find(lib, "01_property_agent.csv"))
    ext = rd(find(lib, "14_property_extended.csv"), usecols=lambda c: c in bw.PROPERTY_COLUMNS)
    props = base.merge(ext, on="property_id", how="left", suffixes=("", "_ext"))
    props[[c for c in bw.PROPERTY_COLUMNS if c in props.columns]].to_csv(out / "agent_properties.csv", index=False, encoding="utf-8-sig")

    ph = rd(find(lib, "15_project_phases.csv"), usecols=lambda c: c in bw.PHASE_COLUMNS)
    ph.to_csv(out / "agent_phases.csv", index=False, encoding="utf-8-sig")

    wf = lib / "04_WORKFORCE_AGENT" / "MERGED_DATA"
    pj = rd(wf / "projects_with_workforce_assignments.csv",
            usecols=["project_id", "governorate_parent", "project_type", "trade", "assigned_headcount", "planned_work_days"])
    pj.to_csv(out / "agent_workforce_projects.csv", index=False, encoding="utf-8-sig")
    wk = rd(wf / "workers_with_assignments.csv",     # national_id is deliberately never copied
            usecols=["worker_id", "primary_skill", "certification_status", "years_in_trade"]).drop_duplicates("worker_id")
    wk.to_csv(out / "agent_workers.csv", index=False, encoding="utf-8-sig")

    offers, q_elig = best_offers(quotes)
    offers.to_csv(out / "best_offers_per_requirement.csv", index=False, encoding="utf-8-sig")
    perf = supplier_performance(q_elig)
    perf.to_csv(out / "supplier_performance.csv", index=False, encoding="utf-8-sig")
    link_validation(lib).to_csv(out / "project_property_links_validated.csv", index=False, encoding="utf-8-sig")
    cashflow_validation(lib).to_csv(out / "investment_cashflows_validated.csv", index=False, encoding="utf-8-sig")
    print(f"built {len(list(out.glob('*.csv')))} tables in {time.time() - t0:.1f}s -> {out}")


if __name__ == "__main__":
    main()

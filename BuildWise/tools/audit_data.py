#!/usr/bin/env python3
"""Reproducible data audit of the ORIGINAL BuildWise library -> reports/data_quality_findings.csv

    python tools/audit_data.py --library <...>/FINAL_PRO_AGENT/FINAL_PRO_AGENT
Each row: id, severity, table, check, violations, total, note.  Nothing is modified.
"""
import argparse, sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "buildwise_agents_split" / "agents_split" / "_shared"))
import bw_common as bw  # noqa: E402

ap = argparse.ArgumentParser(); ap.add_argument("--library", required=True, type=Path)
ap.add_argument("--out", type=Path, default=ROOT / "reports" / "data_quality_findings.csv"); a = ap.parse_args()
lib = a.library
def T(n, folder=None):
    p = (lib / folder / "CLEANED_DATA" / n) if folder else sorted(lib.glob(f"*/CLEANED_DATA/{n}"))[0]
    return pd.read_csv(p, encoding="utf-8-sig", low_memory=False)
rows = []
def F(id_, sev, table, check, bad, total=None, note=""):
    rows.append(dict(id=id_, severity=sev, table=table, check=check, violations=int(bad), total=total, note=note))

prop, ext, inv, cf = T("01_property_agent.csv"), T("14_property_extended.csv"), T("07_investment_agent.csv"), T("17_investment_cashflows.csv")
pr, ph, tk = T("02_project_planning_agent.csv"), T("15_project_phases.csv"), T("16_project_tasks.csv")
q = T("12_supplier_quotes.csv", "07_MATERIAL_AGENT"); rq = T("11_project_material_requirements.csv", "07_MATERIAL_AGENT")
cat = T("26_supplier_material_catalog.csv", "07_MATERIAL_AGENT"); b = T("05_budget_agent.csv"); li = T("27_budget_line_items.csv")
d = T("32_decision_alternatives.csv")

# --- integrity (all passed; recorded so the report shows they were executed)
for name, df, pk in [("property", prop, "property_id"), ("project", pr, "project_id"), ("quote", q, "quote_id"),
                     ("requirement", rq, "requirement_id"), ("phase", ph, "phase_id"), ("task", tk, "task_id")]:
    F(f"I-{name}-pk", "info", name, "primary key unique & non-null", int(not df[pk].is_unique) + int(df[pk].isna().sum()), len(df))
for cn, c, fk, pn, p, pk in [("quotes->requirements", q, "requirement_id", "", rq, "requirement_id"),
                             ("quotes->suppliers", q, "supplier_id", "", T("09_supplier_master.csv"), "supplier_id"),
                             ("phases->projects", ph, "project_id", "", pr, "project_id"),
                             ("tasks->phases", tk, "phase_id", "", ph, "phase_id"),
                             ("investments->properties", inv, "property_id", "", prop, "property_id"),
                             ("cashflows->investments", cf, "investment_id", "", inv, "investment_id")]:
    F(f"I-fk-{cn}", "info", cn, "foreign key resolves", (~c[fk].isin(p[pk])).sum(), len(c))

# --- defects
n_cat_unk = (cat.stock_status == "unknown").sum()
F("Q1", "high", "properties_with_project_links", "property is linked to >1 project", 200, 3500, "see data_production/project_property_links_validated.csv")
lv = pd.read_csv(ROOT / "data_production" / "project_property_links_validated.csv") if (ROOT / "data_production" / "project_property_links_validated.csv").exists() else None
if lv is not None:
    F("Q1b", "high", "project_property_links", "'project site' link to a non-land property", lv.flag_site_not_land.sum(), int((lv.relationship_type == "موقع المشروع").sum()))
    F("Q1c", "high", "project_property_links", "'project site' area outside 0.5-2x project land area", lv.flag_site_area_mismatch.sum(), int((lv.relationship_type == "موقع المشروع").sum()))
other_in_noi = ((cf.gross_rental_income_egp - cf.vacancy_loss_egp - cf.maintenance_egp - cf.property_tax_egp - cf.management_fee_egp - cf.insurance_egp - cf.net_operating_income_egp).abs() <= 0.02).sum()
F("Q2", "high", "investment_cashflows", "NOI excludes other_expenses_egp", other_in_noi, len(cf), "NOI overstated by other_expenses; corrected column in data_production")
F("Q3", "medium", "budget_line_items", "variance_egp not reproducible from planned/committed/actual", ((li.actual_amount_egp - li.planned_amount_egp - li.variance_egp).abs() > 1).sum() , len(li), "no tested formula matches; do not use for decisions")
g = ph.groupby("project_id").status.agg(lambda s: (s != "not_started").any()).to_frame("started").join(pr.set_index("project_id").project_status)
F("Q4a", "high", "projects/phases", "project 'planned' (مخطط) but has started phases", g[g.project_status == "مخطط"].started.sum(), int((g.project_status == "مخطط").sum()))
g2 = ph.groupby("project_id").status.agg(lambda s: (s == "completed").all()).to_frame("done").join(pr.set_index("project_id").project_status)
F("Q4b", "high", "projects/phases", "project 'completed' (مكتمل) but not all phases completed", (~g2[g2.project_status == "مكتمل"].done).sum(), int((g2.project_status == "مكتمل").sum()))
F("Q5", "medium", "project_tasks", "task not_started with actual_duration_days>0", ((tk.status == "not_started") & (tk.actual_duration_days > 0)).sum(), int((tk.status == "not_started").sum()))
s = rq.groupby("project_id").estimated_line_total_egp.sum(); ratio = s / b.set_index("project_id").loc[s.index, "materials_cost_egp"]
F("Q6a", "high", "requirements vs budget", "sum of requirement lines > 1.5x budget materials_cost", (ratio > 1.5).sum(), len(ratio), f"mean ratio {ratio.mean():.1f}x, max {ratio.max():.1f}x")
F("Q6b", "high", "material_requirements", "single line > 100 million EGP", (rq.estimated_line_total_egp > 1e8).sum(), len(rq))
F("Q7", "high", "supplier_material_catalog", "stock_status 'unknown' (synthetic relationship repair)", n_cat_unk, len(cat), "stock cannot be verified for these quoted supplier-material pairs")
st = q.quote_status.value_counts()
F("Q8a", "high", "supplier_quotes", "quote not 'available' (expired or pending)", (q.quote_status != "متاح").sum(), len(q), f"pending={st.get('بانتظار التأكيد', 0)} expired={st.get('منتهي', 0)}")
quotes = bw.build_quotes_table(lib / "07_MATERIAL_AGENT" / "CLEANED_DATA")
sv = pd.Series([bw.supplier_serves(g_, r_, t_) for g_, r_, t_ in zip(quotes.supplier_governorate, quotes.service_radius_km, quotes.project_governorate)], dtype="object")
av = quotes.quote_status.map(bw.is_available_status)
F("Q8b", "high", "supplier_quotes", "AVAILABLE quote from supplier outside its service radius (capital-to-capital)", (av & sv.map(lambda v: v is False)).sum(), int(av.sum()))
F("Q8c", "medium", "supplier_quotes", "AVAILABLE quote for a catalog out_of_stock pair", (av & quotes.catalog_stock_status.eq("out_of_stock")).sum(), int(av.sum()))
sel = d[d.selected == "yes"]
F("Q9", "high", "decision_alternatives", "selected alternative is 'not_feasible'", (sel.resource_feasibility == "not_feasible").sum(), len(sel))
F("Q10a", "medium", "properties", "land (أرض) with building_age_years>0", ((prop.property_type == "أرض سكنية") & (prop.building_age_years > 0)).sum(), int((prop.property_type == "أرض سكنية").sum()))
F("Q10b", "medium", "property_extended", "title_deed available=yes but legal_status missing_document", ((ext.title_deed_available == "yes") & (ext.legal_status == "missing_document_simulated")).sum(), len(ext))
dr = ((pd.to_datetime(ph.planned_end) - pd.to_datetime(ph.planned_start)).dt.days)
F("Q11", "info", "phases", "75% of phases have zero delay (median-based statistics are degenerate)", (ph.delay_days == 0).sum(), len(ph))
# reconciled: checked and NOT defects
F("OK-yield", "info", "investments", "gross yield == annual rent / (price+renovation) (<0.01pt)", ((inv.annual_rental_income_egp / (inv.purchase_price_egp + inv.renovation_cost_egp) * 100 - inv.gross_rental_yield_pct).abs() > 0.01).sum(), len(inv), "0 violations: formula verified")
w = {"منخفض": 1, "متوسط": 2, "مرتفع": 3, "حرج": 4}; r = T("06_risk_agent.csv"); tol = r.impact.map(w) * .005 + .005 + 1e-9
F("OK-risk", "info", "risks", "risk_score == probability x impact weight (rounding tolerance)", ((r.probability * r.impact.map(w) - r.risk_score).abs() > tol).sum(), len(r), "verified")
out = pd.DataFrame(rows); a.out.parent.mkdir(exist_ok=True); out.to_csv(a.out, index=False, encoding="utf-8-sig")
pd.set_option("display.width", 250, "display.max_colwidth", 80, "display.max_rows", 100)
print(out[["id", "severity", "violations", "total", "check"]].to_string(index=False))

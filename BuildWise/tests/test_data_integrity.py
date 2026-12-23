"""Integrity tests on the ORIGINAL library (skipped when it is not available).

Set BUILDWISE_LIBRARY_DIR=<...>/FINAL_PRO_AGENT/FINAL_PRO_AGENT to run them.
"""
import os
from pathlib import Path

import pandas as pd
import pytest

LIB = os.environ.get("BUILDWISE_LIBRARY_DIR")
pytestmark = pytest.mark.skipif(not LIB or not Path(LIB).exists(), reason="BUILDWISE_LIBRARY_DIR not set")


def T(name):
    hits = sorted(Path(LIB).glob(f"*/CLEANED_DATA/{name}"))
    return pd.read_csv(hits[0], encoding="utf-8-sig", low_memory=False)


@pytest.mark.parametrize("name,pk", [
    ("01_property_agent.csv", "property_id"), ("02_project_planning_agent.csv", "project_id"),
    ("07_investment_agent.csv", "investment_id"), ("05_budget_agent.csv", "project_id"),
    ("09_supplier_master.csv", "supplier_id"), ("12_supplier_quotes.csv", "quote_id"),
    ("11_project_material_requirements.csv", "requirement_id"), ("15_project_phases.csv", "phase_id"),
    ("16_project_tasks.csv", "task_id"), ("22_worker_profiles.csv", "worker_id")])
def test_primary_keys_unique_and_not_null(name, pk):
    df = T(name)
    assert df[pk].notna().all() and df[pk].is_unique


@pytest.mark.parametrize("child,fk,parent,pk", [
    ("12_supplier_quotes.csv", "requirement_id", "11_project_material_requirements.csv", "requirement_id"),
    ("12_supplier_quotes.csv", "supplier_id", "09_supplier_master.csv", "supplier_id"),
    ("11_project_material_requirements.csv", "project_id", "02_project_planning_agent.csv", "project_id"),
    ("15_project_phases.csv", "project_id", "02_project_planning_agent.csv", "project_id"),
    ("16_project_tasks.csv", "phase_id", "15_project_phases.csv", "phase_id"),
    ("07_investment_agent.csv", "property_id", "01_property_agent.csv", "property_id"),
    ("17_investment_cashflows.csv", "investment_id", "07_investment_agent.csv", "investment_id"),
    ("05_budget_agent.csv", "project_id", "02_project_planning_agent.csv", "project_id")])
def test_foreign_keys(child, fk, parent, pk):
    assert T(child)[fk].isin(T(parent)[pk]).all()


def test_quotes_consistent_with_requirements():
    m = T("12_supplier_quotes.csv").merge(T("11_project_material_requirements.csv"), on="requirement_id", suffixes=("", "_r"))
    assert (m.project_id == m.project_id_r).all() and (m.material_id == m.material_id_r).all()
    assert ((m.quoted_quantity - m.required_quantity).abs() < 0.01).all()


def test_arithmetic_identities():
    p = T("01_property_agent.csv")
    assert ((p.estimated_price_per_m2_egp * p.area_m2 / p.estimated_sale_price_egp - 1).abs() < 0.02).all()
    b = T("05_budget_agent.csv")
    comp = b.materials_cost_egp + b.labor_cost_egp + b.equipment_cost_egp + b.transport_cost_egp + b.contingency_egp
    assert ((comp - b.estimated_total_budget_egp).abs() <= 1).all()
    r = T("11_project_material_requirements.csv")
    assert ((r.required_quantity * r.quoted_unit_price_egp - r.estimated_line_total_egp).abs() <= 1).all()


def test_dates_ordered():
    ph = T("15_project_phases.csv")
    assert (pd.to_datetime(ph.planned_end) >= pd.to_datetime(ph.planned_start)).all()


@pytest.mark.xfail(strict=True, reason="KNOWN DATA DEFECT (reports/DATA_QUALITY_REPORT.md Q4): synthetic project "
                                       "status is independent of phase status")
def test_planned_projects_have_no_started_phases():
    pr, ph = T("02_project_planning_agent.csv"), T("15_project_phases.csv")
    planned = set(pr[pr.project_status == "مخطط"].project_id)
    assert not ph[ph.project_id.isin(planned) & ph.status.ne("not_started")].shape[0]


@pytest.mark.xfail(strict=True, reason="KNOWN DATA DEFECT (Q6): requirement totals exceed budgets by 4.4x on average")
def test_requirement_totals_reconcile_with_budget():
    b = T("05_budget_agent.csv").set_index("project_id")
    s = T("11_project_material_requirements.csv").groupby("project_id").estimated_line_total_egp.sum()
    assert (s / b.loc[s.index, "materials_cost_egp"]).between(0.5, 1.5).mean() > 0.9

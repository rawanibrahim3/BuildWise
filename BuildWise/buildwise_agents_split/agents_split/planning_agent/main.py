"""Project Planning Agent:  uvicorn main:app --port 9103
بيحسب مراحل المشروع ومدته، وبيضيف نسبة التأخير المعتادة من داتا BuildWise V6 (synthetic).
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Project Planning Agent"

A = {
    "coverage_ratio": 0.6,           # نسبة البناء من الأرض
    "cost_per_m2_egp": 12000,        # تكلفة المتر لو مفيش تفاصيل
    "sale_price_per_m2_egp": 20000,
    "sellable_ratio": 0.8,
    "days_per_floor": 30,
    "foundation_days": 90,
    "finishing_days": 150,
    "work_days_per_month": 26,
    "contingency_ratio": 0.1,
    # Operations research assumptions (placeholders, not market data)
    "finishing_split": {"masonry": 0.20, "mep": 0.30, "plaster": 0.20, "flooring_paint": 0.30},
    "max_crash_ratio": 0.20,           # an activity can be shortened by at most 20% (extra crews / overtime)
    "crash_cost_per_m2_day_egp": 15,   # extra cost of shortening an activity by one day, per built m2
    "trades": {  # اسم المهنة: (يوم عمل لكل م2، أجر اليوم)
        "mason": (0.35, 450), "carpenter": (0.25, 500),
        "steel_fixer": (0.20, 500), "laborer": (0.80, 300),
    },
    "materials": {  # اسم الخامة: (كمية لكل م2، سعر الوحدة، الوحدة)
        "cement": (0.35, 4000, "ton"), "steel": (0.045, 40000, "ton"),
        "sand": (0.45, 200, "m3"), "bricks": (60, 2, "piece"),
    },
}

# ---------------- الداتا ----------------
AGENT_FOLDER = "03_PLANNING_AGENT"
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from bw_common import load_phases, prev  # noqa: E402
import bw_or  # noqa: E402  (operations research toolkit, no extra dependencies)


def load_history():
    """From historical phases: typical duration/delay of every phase and the overall delay factor."""
    df, source = load_phases(AGENT_FOLDER)
    if df is None:
        print(f"[{AGENT_NAME}] phase data not found -> no delay history")
        return None
    start = pd.to_datetime(df["planned_start"], errors="coerce")
    end = pd.to_datetime(df["planned_end"], errors="coerce")
    df["planned_days"] = (end - start).dt.days
    df["delay_days"] = pd.to_numeric(df["delay_days"], errors="coerce")
    df["phase_sequence"] = pd.to_numeric(df["phase_sequence"], errors="coerce")
    valid = df[(df["planned_days"] > 0) & df["delay_days"].notna() & (df["delay_days"] >= 0)]
    if valid.empty:
        print(f"[{AGENT_NAME}] no usable phase rows")
        return None
    # v4 FIX: the delay factor used to be the MEDIAN of per-phase ratios.  75% of phases have zero delay,
    # so that median was always exactly 1.0 and "realistic" duration == planned duration.  Phases run one
    # after another, so a project's delay is the SUM of its phase delays; the factor is the mean of the
    # project-level ratio (planned + delay) / planned.
    if "project_id" in valid.columns:
        per_project = valid.groupby("project_id").agg(planned=("planned_days", "sum"), delay=("delay_days", "sum"))
        factor = float(((per_project["planned"] + per_project["delay"]) / per_project["planned"]).mean())
        basis = f"mean project-level delay ratio over {len(per_project)} projects"
    else:  # no project ids: aggregate ratio (also unbiased, unlike the median)
        factor = float((valid["planned_days"] + valid["delay_days"]).sum() / valid["planned_days"].sum())
        basis = "aggregate delay ratio"
    by_phase = (valid.groupby("phase_name")
                .agg(order=("phase_sequence", "median"),
                     median_planned_days=("planned_days", "median"),
                     median_delay_days=("delay_days", "median"),
                     mean_delay_days=("delay_days", "mean"),
                     delayed_share=("delay_days", lambda s: (s > 0).mean()),
                     phases_count=("phase_id", "count"))
                .sort_values("order").reset_index())
    phases = [{"phase_name": r.phase_name,
               "median_planned_days": round(float(r.median_planned_days)),
               "median_delay_days": round(float(r.median_delay_days)),
               "mean_delay_days": round(float(r.mean_delay_days), 1),
               "delayed_pct": round(float(r.delayed_share) * 100, 1),
               "phases_count": int(r.phases_count)} for r in by_phase.itertuples()]
    history = {"delay_factor": round(max(1.0, factor), 3), "delay_factor_basis": basis,
               "phases_analyzed": int(len(valid)), "historical_phases": phases}
    print(f"[{AGENT_NAME}] analyzed {len(valid)} phases from {source} (delay factor {history['delay_factor']})")
    return history


HISTORY = load_history()  # بتتحسب مرة واحدة لما الـ agent يشتغل
# ----------------------------------------


def val(payload, key, *sources):
    """الأولوية: payload ثم نتائج الـ agents السابقة ثم الافتراضات."""
    for source in (payload, *sources, A):
        if source.get(key) is not None:
            return source[key]
    raise ValueError(f"missing input: {key}")


def num(payload, key, *sources):
    try:
        x = float(val(payload, key, *sources))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"missing or invalid number: {key}") from exc
    if not 0 <= x < float("inf"):
        raise ValueError(f"{key} must be a positive number")
    return x


def schedule_optimization(p, phases, area, per_month, factor):
    """CPM + schedule risk + time-cost trade-off on an overlapped network built from the 3 phases.

    The network splits structure in two halves and finishing in four trades, so masonry and MEP can start
    once the lower floors are done.  That overlap is an ASSUMPTION (shown in the output), not history.
    """
    days = {x["name"]: x["days"] for x in phases}
    lower = max(1, round(days["structure"] / 2))
    fin = days["finishing"]
    split = val(p, "finishing_split")
    net = {
        "foundations": {"duration": days["foundations"], "preds": []},
        "structure_lower": {"duration": lower, "preds": ["foundations"]},
        "structure_upper": {"duration": max(0, days["structure"] - lower), "preds": ["structure_lower"]},
        "masonry": {"duration": round(fin * split["masonry"]), "preds": ["structure_lower"]},
        "mep": {"duration": round(fin * split["mep"]), "preds": ["masonry"]},
        "plaster": {"duration": round(fin * split["plaster"]), "preds": ["masonry", "structure_upper"]},
        "flooring_paint": {"duration": round(fin * split["flooring_paint"]), "preds": ["mep", "plaster"]},
    }
    sched = bw_or.cpm(net)
    sequential = sum(days.values())
    pessimistic = round(max(1.15, 1 + 3 * (factor - 1)) if factor else 1.25, 2)
    # The planned (CPM) date is the plan's best case, so the chance of hitting it exactly is low by design.
    # The meaningful commitment date is the user's target, or the plan stretched by the historical delay factor.
    target_m = p.get("target_months")
    if target_m is not None:
        target_days, target_basis = num(p, "target_months") * per_month, "your target"
    else:
        target_days, target_basis = round(sched["duration"] * (factor or 1.0)), "plan x historical delay factor"
    risk = bw_or.monte_carlo_schedule(net, optimistic=0.95, pessimistic=pessimistic, runs=1500,
                                      target_days=target_days)
    risk["target_basis"] = target_basis
    risk["optimistic"], risk["pessimistic"] = 0.95, pessimistic
    risk["probability_meet_plan"] = bw_or.monte_carlo_schedule(
        net, optimistic=0.95, pessimistic=pessimistic, runs=1500, target_days=sched["duration"])["probability_meet_target"]
    out = {"network": {n: {"duration": r["duration"], "start_day": r["es"], "finish_day": r["ef"],
                          "slack_days": r["slack"], "free_slack_days": r["free_slack"],
                          "critical": r["critical"], "preds": list(net[n]["preds"])}
                       for n, r in sched["activities"].items()},
           "critical_path": sched["critical_path"],
           "sequential_days": sequential, "optimized_days": sched["duration"],
           "optimized_months": round(sched["duration"] / per_month, 1),
           "days_saved_by_overlap": round(sequential - sched["duration"], 1),
           "schedule_risk": risk,
           "assumptions": ["structure is split in two halves; masonry starts after the lower half",
                           "MEP follows masonry; plaster needs masonry and the upper structure",
                           "flooring and paint need MEP and plaster",
                           "overlap needs separate crews: see the Workforce agent for the crew peak"]}
    target_m = p.get("target_months")
    if target_m is not None:
        target_days = num(p, "target_months") * per_month
        ratio = val(p, "max_crash_ratio")
        unit = val(p, "crash_cost_per_m2_day_egp") * area
        crashable = {n: {"max_days": int(a["duration"] * ratio), "cost_per_day": unit}
                     for n, a in net.items() if a["duration"] >= 5}
        out["time_cost_tradeoff"] = bw_or.crash_schedule(net, crashable, target_days)
        out["time_cost_tradeoff"]["target_months"] = float(target_m)
        out["time_cost_tradeoff"]["assumption"] = (
            f"crashing an activity by one day costs {unit:,.0f} EGP (placeholder), up to {ratio:.0%} of its duration")
    return out


def run_agent(p, c):
    s = prev(c, "property")
    area, floors = num(p, "built_area_m2", s), num(p, "floors", s)
    if area <= 0 or floors < 1:
        raise ValueError("built_area_m2 must be > 0 and floors >= 1")
    phases = [
        {"name": "foundations", "days": round(num(p, "foundation_days"))},
        {"name": "structure", "days": round(floors * num(p, "days_per_floor"))},
        {"name": "finishing", "days": round(num(p, "finishing_days"))},
    ]
    days = sum(x["days"] for x in phases)
    per_month = num(p, "work_days_per_month")
    if not 0 < per_month <= 31:
        raise ValueError("work_days_per_month must be > 0 and <= 31")
    result = {"built_area_m2": area, "floors": floors, "phases": phases, "total_work_days": days,
              "duration_months": round(days / per_month, 1)}

    # المدة الواقعية = المدة المخططة × نسبة التأخير المعتادة في المشاريع اللي في الداتا
    if HISTORY:
        factor = HISTORY["delay_factor"]
        result.update({
            "delay_factor": factor,
            "realistic_work_days": round(days * factor),
            "realistic_duration_months": round(days * factor / per_month, 1),
            "delay_source": f"{HISTORY['phases_analyzed']} historical phases (synthetic); {HISTORY['delay_factor_basis']}",
            "historical_phases": HISTORY["historical_phases"][:10],
        })
    # Operations research: CPM, schedule risk (Monte Carlo) and optional time-cost trade-off.
    try:
        result["operations_research"] = schedule_optimization(
            p, phases, area, per_month, result.get("delay_factor") or 1.0)
    except (ValueError, KeyError) as exc:   # never let the OR extras break the base plan
        result["operations_research"] = {"error": str(exc)}
    # v4: pass the location through, so agents that depend only on planning (material, budget, ...) still
    # know the governorate.  Before, it was silently lost and prices fell back to "all governorates".
    for key in ("governorate", "city_area", "project_type", "location"):
        value = p.get(key) or s.get(key)
        if value is not None:
            result[key] = value
    return result


class AgentRequest(BaseModel):
    task_id: UUID
    workflow_id: UUID
    task_type: str
    payload: dict[str, Any]
    context: dict[str, Any] = Field(default_factory=dict)


class AgentResponse(BaseModel):
    task_id: UUID
    agent_name: str
    status: Literal["success", "error"]
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


app = FastAPI(title=AGENT_NAME)


@app.get("/health")
def health():
    return {"status": "healthy", "agent": AGENT_NAME, "data_loaded": HISTORY is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
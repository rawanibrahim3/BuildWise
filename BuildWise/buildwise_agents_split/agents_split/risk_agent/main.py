"""Risk Agent:  uvicorn main:app --port 9106
قواعد بسيطة + مخاطر التأخير المحسوبة من مراحل المشاريع في داتا BuildWise V6 (synthetic).
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Risk Agent"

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
AGENT_FOLDER = "06_RISK_AGENT"
SEVERE_DELAY_DAYS = 30  # delays longer than this count as severe
# A phase is only named as "most delayed" when it clearly stands out from the average phase.
STANDOUT_RELATIVE_MARGIN = 0.15
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
from bw_common import load_phases, prev  # noqa: E402

try:  # live data is optional: the agent works exactly as before without it
    from bw_live import INFLATION, get_live  # noqa: E402
except Exception:  # noqa: BLE001
    get_live = INFLATION = None


def load_delay_stats():
    """From historical phases: share delayed, share severely delayed, and which phases (if any) stand out."""
    df, source = load_phases(AGENT_FOLDER)
    if df is None:
        print(f"[{AGENT_NAME}] phase data not found -> rules only")
        return None
    df["delay_days"] = pd.to_numeric(df["delay_days"], errors="coerce")
    df = df[df["delay_days"].notna() & (df["delay_days"] >= 0)]
    if df.empty:
        return None
    # v4 FIX: phases used to be ranked by MEDIAN delay.  The median is 0 for every phase (75% of phases are
    # never delayed), so the "most delayed" list was just tie order.  Rank by mean delay and only name
    # phases that exceed the all-phase average by STANDOUT_RELATIVE_MARGIN.
    by_phase = df.groupby("phase_name")["delay_days"].mean().sort_values(ascending=False)
    overall = float(df["delay_days"].mean())
    standouts = by_phase[by_phase > overall * (1 + STANDOUT_RELATIVE_MARGIN)] if overall > 0 else by_phase.iloc[0:0]
    stats = {"phases_analyzed": int(len(df)),
             "delayed_pct": round(float((df["delay_days"] > 0).mean() * 100), 1),
             "severe_delay_pct": round(float((df["delay_days"] > SEVERE_DELAY_DAYS).mean() * 100), 1),
             "mean_delay_days": round(overall, 2),
             "most_delayed_phases": [{"phase_name": n, "mean_delay_days": round(float(d), 1)}
                                     for n, d in standouts.head(3).items()],
             "delay_pattern": ("some phases are delayed more than average" if len(standouts)
                               else "delays are spread evenly: no phase stands out"),
             "data_source": source}
    print(f"[{AGENT_NAME}] analyzed {len(df)} phases from {source}: {stats['delayed_pct']}% delayed")
    return stats


DELAYS = load_delay_stats()  # بتتحسب مرة واحدة لما الـ agent يشتغل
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


def run_agent(p, c):
    plan, budget = prev(c, "planning"), prev(c, "budget")
    # المدة الواقعية (بالتأخير) لو موجودة، وإلا المخططة
    months = num(p, "realistic_duration_months", plan) if (
        p.get("realistic_duration_months") is not None
        or plan.get("realistic_duration_months") is not None
    ) else num(p, "duration_months", plan)
    floors = num(p, "floors", plan)
    risks = []

    live = get_live() if get_live else None
    if months > 12:
        evidence = f"expected duration {months} months"
        infl = live.macro(INFLATION) if live else {}
        if infl.get("value") is not None:  # same rule as before; the live figure is only added as evidence
            evidence += f"; latest annual CPI inflation {infl['value']}% ({infl.get('as_of')})"
        risks.append({"risk": "price inflation over a long schedule", "level": "high",
                      "action": "lock supplier prices early", "evidence": evidence})
    if floors > 8:
        risks.append({"risk": "high-rise complexity", "level": "medium",
                      "action": "review structure and safety plan",
                      "evidence": f"{floors:g} floors"})

    # الميزانية: بنقارن بس لو الاتنين موجودين (بدل ما يقف بإيرور لو الـ Budget ما اشتغلش)
    limit = p.get("available_budget_egp")
    total = p.get("total_budget_egp") or budget.get("total_budget_egp")
    if limit is not None and total is not None:
        if float(total) > num(p, "available_budget_egp"):
            risks.append({"risk": "budget exceeds available funds", "level": "high",
                          "action": "reduce scope or add funding",
                          "evidence": f"budget {round(float(total))} > available {limit}"})

    # من الداتا: المشاريع اللي زيه بتتأخر قد إيه
    if DELAYS:
        delayed, severe = DELAYS["delayed_pct"], DELAYS["severe_delay_pct"]
        level = ("high" if severe >= 25 or delayed >= 50
                 else "medium" if delayed >= 20 else "low")
        phases = ", ".join(x["phase_name"] for x in DELAYS["most_delayed_phases"])
        action = (f"add time buffer, especially for: {phases}" if phases
                  else "add a general time buffer (no single phase stands out)")
        risks.append({"risk": "schedule delay (historical)", "level": level,
                      "action": action,
                      "evidence": f"{delayed}% of {DELAYS['phases_analyzed']} phases were delayed, "
                                  f"{severe}% by more than {SEVERE_DELAY_DAYS} days"})
    # Live 7-day weather: extreme conditions raise a MEDIUM risk at most (a week says little about a
    # multi-month schedule), so a forecast alone can never flip the report's decision.
    outlook = None
    if live:
        outlook = live.weather_outlook(p.get("governorate") or plan.get("governorate")
                                       or prev(c, "property").get("governorate"))
        if outlook.get("alerts"):
            kinds = sorted({a["type"] for a in outlook["alerts"]})
            first = outlook["alerts"][0]
            risks.append({"risk": "adverse site weather in the next 7 days", "level": "medium",
                          "action": "re-sequence outdoor work (concrete, excavation, cranes) around the alert days",
                          "evidence": f"{', '.join(kinds)}; first on {first['date']} ({first['type']} = {first['value']}); "
                                      f"source {outlook.get('source')}"})
    # Quantified risk from the operations research results of earlier agents (extra evidence only: it never
    # adds a risk item, so the report's decision cannot change because of a simulation)
    quantified = {}
    sched = (plan.get("operations_research") or {}).get("schedule_risk")
    if sched:
        quantified["schedule"] = {
            "planned_days": sched.get("planned_days"), "p50_days": sched.get("p50_days"),
            "p80_days": sched.get("p80_days"), "p90_days": sched.get("p90_days"),
            "probability_meet_planned": sched.get("probability_meet_plan", sched.get("probability_meet_target")),
            "probability_meet_target": sched.get("probability_meet_target"),
            "target_days": sched.get("target_days"), "target_basis": sched.get("target_basis"),
            "most_critical_activities": [n for n, v in sorted((sched.get("criticality_index") or {}).items(),
                                                              key=lambda kv: -kv[1])[:3] if v >= 0.5]}
    cost_sim = budget.get("cost_risk")
    if cost_sim and "cost_p80_egp" in cost_sim:
        quantified["cost"] = {k: cost_sim[k] for k in ("cost_p50_egp", "cost_p80_egp", "cost_p90_egp",
                                                       "confidence_current_budget", "contingency_for_p80_egp")}
    levels = [r["level"] for r in risks]
    overall = "high" if "high" in levels else "medium" if "medium" in levels else "low"
    return {"overall_level": overall, "risks": risks,
            "quantified_risk": quantified or None,
            "historical_delays": DELAYS,
            "weather_outlook": outlook,
            "note": "rules + synthetic historical data" + ("; live weather forecast" if outlook and outlook.get("is_live") else "")}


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
    return {"status": "healthy", "agent": AGENT_NAME, "data_loaded": DELAYS is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
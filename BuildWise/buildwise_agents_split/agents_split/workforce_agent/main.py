"""Workforce Agent:  uvicorn main:app --port 9104
بيحسب العمالة المطلوبة، وبيضيف من داتا BuildWise V6 (synthetic):
حجم الفرق في مشاريع مشابهة، وعدد العمال المتاحين لكل مهنة.
الرقم القومي (national_id) مش بيتقري خالص (Data Minimization).
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
import math
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Workforce Agent"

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
AGENT_FOLDER = "04_WORKFORCE_AGENT"
PROJECTS_FILE = "projects_with_workforce_assignments.csv"
PROJECTS_COLUMNS = ["project_id", "governorate_parent", "project_type",
                    "trade", "assigned_headcount", "planned_work_days"]
WORKERS_FILE = "workers_with_assignments.csv"
WORKERS_COLUMNS = ["worker_id", "primary_skill", "certification_status", "years_in_trade"]
SENSITIVE_COLUMNS = {"national_id"}  # ممنوع يدخل الـ agent

# أسماء المحافظات بالإنجليزي -> بالعربي زي ما هي في الداتا
GOVERNORATES_EN = {
    "cairo": "القاهرة", "giza": "الجيزة", "alexandria": "الإسكندرية",
    "assiut": "أسيوط", "asyut": "أسيوط", "matrouh": "مطروح", "marsa matrouh": "مطروح",
    "dakahlia": "الدقهلية", "damietta": "دمياط", "qalyubia": "القليوبية",
    "south sinai": "جنوب سيناء", "north sinai": "شمال سيناء", "beheira": "البحيرة",
    "sohag": "سوهاج", "minya": "المنيا", "suez": "السويس", "monufia": "المنوفية",
    "menoufia": "المنوفية", "aswan": "أسوان", "red sea": "البحر الأحمر",
    "beni suef": "بني سويف", "luxor": "الأقصر", "sharqia": "الشرقية",
    "sharkia": "الشرقية", "faiyum": "الفيوم", "fayoum": "الفيوم",
    "gharbia": "الغربية", "qena": "قنا", "kafr el sheikh": "كفر الشيخ",
    "kafr elsheikh": "كفر الشيخ", "new valley": "الوادي الجديد",
    "ismailia": "الإسماعيلية", "port said": "بورسعيد",
}


def normalize(text):
    """بيوحّد شكل الاسم: عربي أو إنجليزي، بهمزة أو من غير، بكلمة محافظة أو من غير."""
    t = str(text).strip().lower()
    for word in ("governorate", "gov.", "محافظة", "محافظه"):
        t = t.replace(word, "")
    t = " ".join(t.replace("-", " ").replace("_", " ").split())
    t = GOVERNORATES_EN.get(t, t)
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي")):
        t = t.replace(a, b)
    return t.replace(" ", "")


def find_data_folder():
    """بيدور على فولدر FINAL_PRO_AGENT في الفولدرات اللي فوق الملف ده."""
    for parent in Path(__file__).resolve().parents:
        for candidate in (
            parent / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT",
            parent / "BuildWise_Live_Data_Tools" / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT",
        ):
            if (candidate / AGENT_FOLDER).exists():
                return candidate / AGENT_FOLDER
    return None


def read_safe(path, wanted):
    """بيقرا الأعمدة المطلوبة بس، ومستحيل يقرا عمود حساس حتى لو اتطلب بالغلط."""
    return pd.read_csv(path, usecols=lambda c: c in wanted and c not in SENSITIVE_COLUMNS,
                       encoding="utf-8-sig", low_memory=False)


def load_data():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
    from bw_common import resolve_data_file   # v4: slim production tables first, original library second
    projects = workers = None

    p_path, _ = resolve_data_file("agent_workforce_projects.csv", AGENT_FOLDER, "MERGED_DATA/" + PROJECTS_FILE)
    w_path, _ = resolve_data_file("agent_workers.csv", AGENT_FOLDER, "MERGED_DATA/" + WORKERS_FILE)
    if p_path is None and w_path is None:
        print(f"[{AGENT_NAME}] workforce data not found -> placeholders")
        return None, None
    if p_path is not None:
        projects = read_safe(p_path, PROJECTS_COLUMNS)
        for col in ("assigned_headcount", "planned_work_days"):
            projects[col] = pd.to_numeric(projects[col], errors="coerce")
        projects["gov_key"] = projects["governorate_parent"].map(normalize)
        projects["type_key"] = projects["project_type"].map(normalize)
        print(f"[{AGENT_NAME}] loaded {len(projects)} assignments from {p_path.name}")

    if w_path is not None:
        workers = read_safe(w_path, WORKERS_COLUMNS)
        # الملف فيه صف لكل تكليف -> كل عامل مرة واحدة
        workers = workers.drop_duplicates(subset="worker_id")
        workers["years_in_trade"] = pd.to_numeric(workers["years_in_trade"], errors="coerce")
        print(f"[{AGENT_NAME}] loaded {len(workers)} workers from {w_path.name} "
              f"(national_id excluded)")
    return projects, workers


PROJECTS, WORKERS = load_data()  # بتتحمل مرة واحدة لما الـ agent يشتغل


def similar_crews(governorate=None, project_type=None):
    """متوسط حجم الفريق لكل مهنة في المشاريع المشابهة (نفس المحافظة ونوع المشروع)."""
    if PROJECTS is None or PROJECTS.empty:
        return None
    rows, filters = PROJECTS, []
    if governorate:
        g = rows[rows["gov_key"] == normalize(governorate)]
        if not g.empty:
            rows = g
            filters.append(f"governorate={g['governorate_parent'].iloc[0]}")
    if project_type:
        t = rows[rows["type_key"] == normalize(project_type)]
        if not t.empty:
            rows = t
            filters.append(f"project_type={t['project_type'].iloc[0]}")
    crews = (rows.groupby("trade")
             .agg(median_headcount=("assigned_headcount", "median"),
                  median_work_days=("planned_work_days", "median"),
                  projects=("project_id", "nunique"))
             .sort_values("projects", ascending=False).reset_index())
    return {"source": (", ".join(filters) or "all projects") +
                      f" ({rows['project_id'].nunique()} projects)",
            "crews": [{"trade": r.trade,
                       "median_headcount": None if pd.isna(r.median_headcount)
                       else round(float(r.median_headcount)),
                       "median_work_days": None if pd.isna(r.median_work_days)
                       else round(float(r.median_work_days)),
                       "projects": int(r.projects)} for r in crews.head(15).itertuples()]}


def worker_pool():
    """عدد العمال لكل مهنة، وأكتر حالة اعتماد، ومتوسط سنين الخبرة. أرقام إجمالية بس."""
    if WORKERS is None or WORKERS.empty:
        return None
    pool = []
    for skill, grp in WORKERS.groupby("primary_skill"):
        cert = grp["certification_status"].dropna().astype(str).value_counts()
        years = grp["years_in_trade"].median()
        pool.append({"trade": skill, "workers": int(len(grp)),
                     "most_common_certification": cert.index[0] if not cert.empty else None,
                     "median_years_in_trade": None if pd.isna(years) else round(float(years), 1)})
    pool.sort(key=lambda x: x["workers"], reverse=True)
    return pool[:15]
# ----------------------------------------


import sys as _sys  # noqa: E402
_sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
import bw_or  # noqa: E402  (operations research toolkit)

# which schedule activities each trade works in (assumption; unknown trades work on every activity)
TRADE_ACTIVITIES = {
    "steel_fixer": ["foundations", "structure_lower", "structure_upper"],
    "carpenter": ["structure_lower", "structure_upper"],
    "mason": ["masonry", "plaster"],
}


def crew_plan(rows, plan):
    """Crew size per activity from the planning network, then resource levelling.

    Crew of a trade = man-days / days the trade is active.  Levelling delays non-critical activities
    inside their slack so the crews do not all peak together; the project end date does not move.
    """
    net = (plan.get("operations_research") or {}).get("network")
    if not net:
        return None
    activities = {n: {"duration": a["duration"], "es": a["start_day"], "slack": a["slack_days"],
                      "free_slack": a.get("free_slack_days", 0), "critical": a["critical"]} for n, a in net.items()}
    demand = {n: 0.0 for n in net}
    per_trade = []
    for r in rows:
        names = [n for n in TRADE_ACTIVITIES.get(r["trade"], list(net)) if n in net and net[n]["duration"] > 0]
        active = sum(net[n]["duration"] for n in names)
        if not names or active <= 0:
            continue
        crew = max(1, math.ceil(r["man_days"] / active))
        per_trade.append({"trade": r["trade"], "crew_while_active": crew, "active_days": round(active),
                          "activities": names})
        for n in names:
            demand[n] += crew
    horizon = max(a["es"] + a["duration"] for a in activities.values())
    schedule = {"duration": horizon, "activities": activities}
    leveled = bw_or.level_resources(schedule, demand)
    out = {"crew_by_activity": {n: round(v) for n, v in demand.items()}, "per_trade": per_trade, **leveled}
    note = ("peak_before = every activity starts at its earliest date; peak_after = non-critical "
            "activities delayed inside their free slack (project end date unchanged).")
    if all("preds" in a for a in net.values()):
        try:
            rc = bw_or.crew_cap_tradeoff({n: {"duration": a["duration"], "preds": a["preds"]} for n, a in net.items()}, demand)
            out["crew_cap_tradeoff"] = rc
            if leveled["peak_after"] >= leveled["peak_before"] and any(r["extra_days"] > 0 for r in rc):
                note += (" The peak cannot be lowered without delaying the project: the busiest activities must "
                         "overlap. The table shows what each lower crew limit costs in extra days (heuristic).")
        except ValueError:
            pass
    out["note"] = note
    return out


def prev(context, name):
    return context.get("previous_results", {}).get(name, {}).get("data", {})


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


def _live_wage(trade, placeholder, governorate):
    """Imported live wage (tools/refresh_live_data.py --import-csv wages ...) or the placeholder."""
    try:
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
        from bw_live import live_wage_for
        return live_wage_for(trade, placeholder, governorate)
    except Exception as exc:  # noqa: BLE001  (live data must never break the agent)
        return placeholder, f"placeholder (live layer error: {str(exc)[:60]})"


def run_agent(p, c):
    s = prev(c, "planning")
    prop = prev(c, "property")
    area, days = num(p, "built_area_m2", s), num(p, "total_work_days", s)
    if days <= 0:
        raise ValueError("total_work_days must be > 0")
    governorate = p.get("governorate") or prop.get("governorate") or s.get("governorate")
    project_type = p.get("project_type") or prop.get("project_type")
    rows = []
    for trade, (per_m2, placeholder_wage) in val(p, "trades").items():
        man_days = area * per_m2
        # the user can still force a wage via payload["trades"]; live wages only replace the default one
        wage, wage_source = (placeholder_wage, "user input") if p.get("trades") else \
            _live_wage(trade, placeholder_wage, governorate)
        rows.append({"trade": trade, "man_days": round(man_days),
                     "average_headcount": max(1, round(man_days / days)),
                     "daily_wage_egp": wage, "wage_source": wage_source,
                     "cost_egp": round(man_days * wage)})
    try:
        crews = crew_plan(rows, s)
    except (ValueError, KeyError, TypeError) as exc:   # OR extras must never break the base result
        crews = {"error": str(exc)}
    return {"trades": rows, "labor_cost_egp": sum(r["cost_egp"] for r in rows),
            "crew_plan": crews,
            "live_wages_used": sum(1 for r in rows if r["wage_source"].startswith("live")),
            "similar_projects_crews": similar_crews(governorate, project_type),
            "available_workers": worker_pool()}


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
    return {"status": "healthy", "agent": AGENT_NAME,
            "data_loaded": PROJECTS is not None or WORKERS is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic",
                                              "privacy": "national_id excluded"})
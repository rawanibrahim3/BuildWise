"""Decision & Report Agent:  uvicorn main:app --port 9108
بيجمع نتايج كل الـ agents ويطلع القرار + ملخص بالعربي.
العائد بيتحسب على الميزانية الفعلية من الـ Budget Agent مش على تكلفة المتر الافتراضية.
الأرقام تقديرية والداتا synthetic."""
import sys
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

from fastapi import FastAPI
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
try:  # operations research toolkit is optional here: without it the simulation is simply left out
    import bw_or  # noqa: E402
except Exception:  # pragma: no cover
    bw_or = None
try:
    import bw_decision  # noqa: E402
except Exception:  # pragma: no cover
    bw_decision = None

AGENT_NAME = "Decision & Report Agent"
# Same uncertainty ranges the Investment agent uses (low, high, most likely): assumptions, not measurements.
SIM_COST_MULT = (0.95, 1.30, 1.05)
SIM_PRICE_MULT = (0.85, 1.10, 1.00)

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
    "min_roi_pct": 15,               # أقل عائد مقبول
    "trades": {  # اسم المهنة: (يوم عمل لكل م2، أجر اليوم)
        "mason": (0.35, 450), "carpenter": (0.25, 500),
        "steel_fixer": (0.20, 500), "laborer": (0.80, 300),
    },
    "materials": {  # اسم الخامة: (كمية لكل م2، سعر الوحدة، الوحدة)
        "cement": (0.35, 4000, "ton"), "steel": (0.045, 40000, "ton"),
        "sand": (0.45, 200, "m3"), "bricks": (60, 2, "piece"),
    },
}

REQUIRED = ["property", "investment", "planning", "budget", "risk"]


def prev(context, name):
    return context.get("previous_results", {}).get(name, {}).get("data", {})


def collect_results(p, c):
    """النتايج ممكن تيجي في payload.task_results أو في context.previous_results."""
    ok, failed = {}, []
    for r in p.get("task_results", []) or []:
        name = r.get("task_type")
        if not name:
            continue
        if r.get("status") == "success":
            ok[name] = r.get("data", {}) or {}
        else:
            failed.append(name)
    for name, r in (c.get("previous_results", {}) or {}).items():
        if name in ok or name in failed:
            continue
        if r.get("status", "success") == "success":
            ok[name] = r.get("data", {}) or {}
        else:
            failed.append(name)
    return ok, failed


def fmt(x):
    return f"{round(x):,}" if isinstance(x, (int, float)) else "-"


def fmt_floors(x):
    """The floors may be missing or a string: never let a format error take the whole report down."""
    return f"{x:g}" if isinstance(x, (int, float)) else "-"


def roi_simulation_full(revenue, total_cost, sale_price=None, runs=3000):
    """Monte Carlo ROI on the SAME cost the headline ROI uses (full project cost).

    The Investment agent runs its own simulation on its structure-only cost, which makes the ROI look far
    higher than the report's. This one keeps the whole report on a single cost basis."""
    if bw_or is None or not revenue or not total_cost or total_cost <= 0:
        return None
    c_lo, c_hi, c_mode = SIM_COST_MULT
    p_lo, p_hi, p_mode = SIM_PRICE_MULT

    def draw(rng):
        c = total_cost * rng.triangular(c_lo, c_hi, c_mode)
        r = revenue * rng.triangular(p_lo, p_hi, p_mode)
        return (r - c) / c * 100

    sim = bw_or.simulate(draw, runs=runs)
    losses = sum(1 for v in sim["values"] if v < 0) / len(sim["values"])
    out = {"runs": sim["runs"], "roi_pct_p10": round(sim["p10"], 1), "roi_pct_p50": round(sim["p50"], 1),
           "roi_pct_p90": round(sim["p90"], 1), "roi_pct_mean": round(sim["mean"], 1),
           "probability_of_loss": round(losses, 3), "cost_basis": "full project cost (same as the report ROI)",
           "assumption": f"cost x triangular{SIM_COST_MULT}, sale price x triangular{SIM_PRICE_MULT} "
                         "(low, high, most likely); independent"}
    if sale_price:
        out["break_even_sale_price_per_m2_egp"] = round(sale_price * total_cost / revenue)
    return out


def summary_lines(ok, roi, months, budget):
    """ملخص قصير بالعربي للتقرير."""
    lines = []
    prop, inv = ok.get("property", {}), ok.get("investment", {})
    if prop.get("built_area_m2"):
        loc = prop.get("governorate") or prop.get("location") or ""
        lines.append(f"مساحة البناء {fmt(prop['built_area_m2'])} م² على {fmt_floors(prop.get('floors'))} أدوار"
                     + (f" في {loc}" if loc else "") + ".")
    if inv.get("sale_price_per_m2_egp"):
        lines.append(f"سعر بيع المتر المتوقع {fmt(inv['sale_price_per_m2_egp'])} جنيه "
                     f"(المصدر: {inv.get('sale_price_source', '-')}).")
    if budget:
        lines.append(f"الميزانية الإجمالية {fmt(budget)} جنيه.")
    if roi is not None:
        lines.append(f"العائد المتوقع على الاستثمار {roi}%.")
    if months:
        lines.append(f"المدة المتوقعة {months} شهر.")
    for r in ok.get("risk", {}).get("risks", []):
        if r.get("level") == "high":
            lines.append(f"خطر عالي: {r.get('risk')} — الإجراء: {r.get('action')}.")
    for item in ok.get("material", {}).get("items", []):
        s = item.get("cheapest_supplier")
        if s and s.get("supplier_name"):
            line = (f"أرخص مورد لـ {item['material']}: {s['supplier_name']} "
                    f"(عرضه {fmt(s.get('median_price_egp'))} جنيه/{item['unit']}")
            if s.get("comparable_price_egp"):   # same-spec price: the raw offer can exceed the market median
                line += f"، وبنفس مواصفات سعر السوق {fmt(s['comparable_price_egp'])} جنيه"
            lines.append(line + ").")
    lines += live_lines(ok, budget)
    return lines


def live_context(ok):
    """The live macro snapshot attached by the budget/investment agents (None if they ran without it)."""
    for name in ("budget", "investment"):
        ctx = ok.get(name, {}).get("live_context")
        if ctx and ctx.get("available"):
            return ctx
    return None


WEATHER_AR = {"extreme_heat": "حرارة شديدة", "heavy_rain": "أمطار غزيرة", "strong_wind": "رياح قوية"}


def inflation_stress(ok, total_cost=None):
    """Downside: the project cost grows with the latest annual inflation, revenue stays flat.

    ``total_cost`` is the cost the report's ROI uses (full project cost when cost assumptions were given)."""
    ctx, inv, plan = live_context(ok) or {}, ok.get("investment", {}), ok.get("planning", {})
    infl = (ctx.get("inflation_pct") or {}).get("value")
    revenue, budget = inv.get("estimated_revenue_egp"), total_cost or ok.get("budget", {}).get("total_budget_egp")
    months = plan.get("realistic_duration_months") or plan.get("duration_months")
    if infl is None or not revenue or not budget or not months:
        return None
    cost = budget * (1 + float(infl) / 100) ** (float(months) / 12)
    return {"inflation_pct": infl, "months": months, "budget_egp": round(cost),
            "roi_pct": round((revenue - cost) / cost * 100, 1),
            "assumption": "budget grows with the latest annual inflation while sale prices stay flat "
                          "(a downside scenario, not a forecast)"}


# Costs the other agents do not estimate. Used ONLY when the request carries "cost_assumptions";
# the dashboard shows these same numbers in its form (keep them in sync with COST_DEFAULTS in index.html).
COST_DEFAULTS = {"finishing_per_m2_egp": 4000, "mep_pct": 15, "permits_pct": 3, "financed_share_pct": 0}
AVG_DRAWN = 0.5  # a construction loan is drawn gradually: on average about half is outstanding


def full_cost(assumptions, structure, area, months, lending_rate_pct):
    """Structure budget + finishing + MEP + permits + land (+ financing)."""
    given = {k: v for k, v in (assumptions or {}).items() if v is not None}
    notes = []

    def num(key, default):
        """A usable number >= 0, else the default (the orchestrator validates, but agents can be called directly)."""
        if key not in given:
            return default
        try:
            x = float(given[key])
            if 0 <= x < float("inf"):
                return x
        except (TypeError, ValueError):
            pass
        notes.append(f"{key} is not a valid number: default used")
        return default

    rate, mep_pct, permits_pct = (num("finishing_per_m2_egp", COST_DEFAULTS["finishing_per_m2_egp"]),
                                  num("mep_pct", COST_DEFAULTS["mep_pct"]), num("permits_pct", COST_DEFAULTS["permits_pct"]))
    share, land = min(num("financed_share_pct", COST_DEFAULTS["financed_share_pct"]), 100.0), num("land_price_egp", 0.0)
    finishing = 0.0
    if area:
        finishing = area * rate
    else:
        notes.append("built area unknown: finishing cost not included")
    mep, permits = structure * mep_pct / 100, structure * permits_pct / 100
    base = structure + finishing + mep + permits + land
    financing = 0.0
    if share > 0:
        if lending_rate_pct is not None and months:
            financing = base * share / 100 * (float(lending_rate_pct) / 100) * (float(months) / 12) * AVG_DRAWN
        else:
            notes.append("financing not included: lending rate or duration unknown")
    return {"structure_egp": round(structure), "finishing_egp": round(finishing), "mep_egp": round(mep),
            "permits_egp": round(permits), "land_egp": round(land), "financing_egp": round(financing),
            "total_egp": round(base + financing), "land_included": land > 0,
            "assumptions": {"land_price_egp": land or None, "finishing_per_m2_egp": rate, "mep_pct": mep_pct,
                            "permits_pct": permits_pct, "financed_share_pct": share}, "notes": notes}


def cost_lines(cost, roi):
    if not cost:
        return []
    parts = [f"هيكل {fmt(cost['structure_egp'])}", f"تشطيب {fmt(cost['finishing_egp'])}",
             f"كهرباء وسباكة ومصاعد {fmt(cost['mep_egp'])}", f"تراخيص {fmt(cost['permits_egp'])}"]
    if cost["land_included"]:
        parts.append(f"أرض {fmt(cost['land_egp'])}")
    if cost["financing_egp"]:
        parts.append(f"تمويل {fmt(cost['financing_egp'])}")
    line = f"التكلفة الكلية المقدّرة {fmt(cost['total_egp'])} جنيه ({' + '.join(parts)})"
    if roi is not None:
        line += f"، والعائد بعد كل التكاليف {roi}%"
    line += "." if cost["land_included"] else " (سعر الأرض لم يُدخل، فهو غير محسوب)."
    return [line]


TIGHT_MARGIN_PCT = 10  # covered by less than this margin = "tight" (estimates exclude land, permits, equipment)


def budget_check(client_budget, estimated):
    """Compare what the client can spend with the estimated budget (None if either is missing/invalid)."""
    try:
        client_budget = float(client_budget)
    except (TypeError, ValueError):
        return None
    if client_budget <= 0 or not estimated or estimated <= 0:
        return None
    gap = estimated - client_budget
    out = {"client_budget_egp": round(client_budget), "estimated_budget_egp": round(estimated),
           "gap_egp": round(gap), "coverage_pct": round(client_budget / estimated * 100, 1)}
    if gap > 0:
        out["status"] = "shortfall"
    else:
        out["margin_pct"] = round(-gap / estimated * 100, 1)
        out["status"] = "tight" if out["margin_pct"] < TIGHT_MARGIN_PCT else "covered"
    return out


def budget_check_lines(chk):
    if not chk:
        return []
    cb, eb = fmt(chk["client_budget_egp"]), fmt(chk["estimated_budget_egp"])
    if chk["status"] == "shortfall":
        return [f"ميزانيتك المتاحة {cb} جنيه تغطي {chk['coverage_pct']}% فقط من الميزانية المقدّرة ({eb} جنيه)، "
                f"بعجز {fmt(chk['gap_egp'])} جنيه."]
    line = (f"ميزانيتك المتاحة {cb} جنيه تغطي الميزانية المقدّرة ({eb} جنيه) بفائض "
            f"{fmt(-chk['gap_egp'])} جنيه ({chk['margin_pct']}%).")
    if chk["status"] == "tight":
        line += " الهامش ضيق: التقدير لا يشمل الأرض والتراخيص والمعدات."
    return [line]


def budget_check_warning(chk):
    if not chk or chk["status"] == "covered":
        return None
    if chk["status"] == "shortfall":
        return (f"Your budget ({chk['client_budget_egp']:,} EGP) covers {chk['coverage_pct']}% of the estimated "
                f"{chk['estimated_budget_egp']:,} EGP: shortfall {chk['gap_egp']:,} EGP")
    return (f"Your budget leaves only {chk['margin_pct']}% above the estimate, and the estimate excludes land, "
            "permits and equipment")


def live_lines(ok, total_cost=None):
    """Arabic lines about the live data, always saying whether a number is live."""
    lines, ctx = [], live_context(ok)
    if ctx:
        fx, infl = ctx.get("fx_usd_egp", {}), ctx.get("inflation_pct", {})
        if fx.get("value") is not None:
            lines.append(f"سعر الدولار {fx['value']} جنيه ({'بيانات حية' if fx.get('is_live') else 'بيانات غير محدّثة'}؛ "
                         f"المصدر: {fx.get('source', '-')}، وليس سعر البنك المركزي الرسمي).")
        if infl.get("value") is not None:
            lines.append(f"آخر تضخم سنوي منشور {infl['value']}% ({infl.get('as_of', '-')}).")
    stress = inflation_stress(ok, total_cost)
    if stress:
        lines.append(f"سيناريو متحفظ: لو زادت الميزانية بمعدل التضخم خلال {stress['months']} شهر والأسعار ثابتة، "
                     f"يبقى العائد {stress['roi_pct']}%.")
    alerts = (ok.get("risk", {}).get("weather_outlook") or {}).get("alerts") or []
    if alerts:
        days = "، ".join(f"{a['date']}: {WEATHER_AR.get(a['type'], a['type'])} ({a['value']})" for a in alerts[:3])
        lines.append(f"تنبيه طقس خلال الأسبوع القادم: {days}.")
    return lines


def run_agent(p, c):
    ok, failed = collect_results(p, c)
    inv, budget_data, plan = ok.get("investment", {}), ok.get("budget", {}), ok.get("planning", {})

    # العائد الصح: الإيراد من الـ Investment ÷ الميزانية الفعلية من الـ Budget
    revenue = inv.get("estimated_revenue_egp")
    budget = budget_data.get("total_budget_egp")
    months = plan.get("realistic_duration_months") or plan.get("duration_months")
    cost = None
    if isinstance(p.get("cost_assumptions"), dict) and budget:
        lending = ((live_context(ok) or {}).get("lending_rate_pct") or {}).get("value")
        cost = full_cost(p["cost_assumptions"], budget, ok.get("property", {}).get("built_area_m2"), months, lending)
    total_cost = cost["total_egp"] if cost else budget   # what the project is expected to cost in total
    if revenue is not None and total_cost:
        roi = round((revenue - total_cost) / total_cost * 100, 1)
        roi_source = ("investment revenue vs full project cost (structure + finishing + MEP + permits"
                      + (" + land" if cost["land_included"] else "") + ")") if cost \
            else "investment revenue vs actual budget"
    else:
        roi = inv.get("roi_pct")
        roi_source = "investment agent (placeholder cost per m2)"

    chk = budget_check(p.get("client_budget_egp"), total_cost)
    warnings = []
    if budget_check_warning(chk):
        warnings.append(budget_check_warning(chk))
    if cost:
        if not cost["land_included"]:
            warnings.append("Land price not entered: the cost and ROI exclude the land")
        warnings += [n.capitalize() for n in cost["notes"]]
    if roi is not None and roi > 100:
        warnings.append("ROI above 100% is unrealistic: check the sale price and the cost inputs" if cost else
                        "ROI above 100% is unrealistic: budget excludes land, finishing, "
                        "equipment and permits")

    # v5: data-quality warnings of the Material / Budget agents (missing quotes, no eligible supplier) must reach
    # the report instead of dying inside the task details
    quality = list(dict.fromkeys((ok.get("material", {}).get("data_quality_warnings") or [])
                                 + (budget_data.get("data_quality_warnings") or [])))
    warnings += quality
    mat = ok.get("material", {})
    mat_cost, ph_cost = mat.get("materials_cost_egp"), mat.get("placeholder_cost_egp")
    ph_share = round(ph_cost / mat_cost * 100, 1) if mat_cost and ph_cost else 0.0
    try:
        max_ph = float(p.get("max_placeholder_share_pct", 10))
    except (TypeError, ValueError):
        max_ph = 10.0
    too_much_placeholder = ph_share > max_ph
    if too_much_placeholder:
        warnings.append(f"{ph_share}% of the materials cost uses placeholder prices (limit {max_ph:g}%): "
                        "the result is not reliable until supplier quotes exist for those materials")

    risk = ok.get("risk", {}).get("overall_level")
    missing = [x for x in REQUIRED if x not in ok]
    min_roi = float(p.get("min_roi_pct", A["min_roi_pct"]))

    if failed or roi is None or risk is None or too_much_placeholder:
        decision = "incomplete data"
    elif roi <= 0:
        decision = "not recommended"
    elif (roi < min_roi or risk == "high" or roi > 100  # v4: an ROI flagged as unrealistic needs review
          or (chk and chk["status"] == "shortfall")):    # the client cannot cover the estimated budget
        decision = "review before proceeding"
    else:
        decision = "proceed to detailed study"

    ord_ = bw_decision.decide(ok, p, total_cost, revenue, cost["financing_egp"] if cost else 0) if bw_decision else {"status": "not_evaluated"}
    best = ord_.get("recommended")
    if ord_["status"] == "infeasible":
        decision = "not feasible under constraints" if decision != "incomplete data" else decision
        warnings.append("OR: no scenario satisfies the hard constraints")
    elif best and decision == "proceed to detailed study" and best["roi_pct_at_p80"] is not None \
            and best["roi_pct_at_p80"] < min_roi:
        decision = "review before proceeding"
        warnings.append(f"OR: ROI at P80 cost is {best['roi_pct_at_p80']}%, below the minimum {min_roi:g}%")
    final = {"basis": "original_estimate", "budget_egp": total_cost, "roi_pct": roi, "p80_days": None}
    optimized_chk = None
    if best:
        final = {"basis": "or_optimized", "budget_egp": best["required_budget_egp"],
                 "roi_pct": best["roi_pct_at_p80"], "p80_days": best["p80_days"]}
        # Re-check affordability against the optimized P80 budget, not the original estimate.
        optimized_chk = budget_check(p.get("client_budget_egp"), final["budget_egp"])
        if decision != "incomplete data":
            r_ = final["roi_pct"]
            decision = ("not recommended" if r_ is None or r_ <= 0 else
                        "review before proceeding" if (r_ < min_roi or r_ > 100 or risk == "high"
                                                        or (optimized_chk and optimized_chk["status"] == "shortfall")) else
                        "proceed to detailed study")
    final["decision"] = decision
    comparison = {"original": {"budget_egp": total_cost, "roi_pct": roi,
                               "p80_days": (ord_.get("baseline") or {}).get("p80_days")},
                  "optimized": {k: best[k] for k in ("required_budget_egp", "estimated_cost_egp", "roi_pct_at_p80",
                                "p80_days", "max_workers", "procurement_saving_egp")} if best else None,
                  "final": final}
    or_lines = []
    if best:
        or_lines = [f"السيناريو الموصى به (بحوث العمليات): تكلفة مقدّرة {fmt(best['estimated_cost_egp'])} جنيه، "
                    f"توفير الموردين {fmt(best['procurement_saving_egp'])} جنيه، حد العمالة {best['max_workers']}، "
                    f"ميزانية مطلوبة بثقة 80% {fmt(best['required_budget_egp'])} جنيه، مدة P80 {best['p80_days']} يوم عمل."]
    elif ord_["status"] == "infeasible":
        or_lines = ["لا يوجد سيناريو يحقق القيود الإلزامية (الميزانية/المدة/التوريد)."]

    if best:
        or_lines += [f"التقدير الأصلي: تكلفة {fmt(total_cost)} جنيه، عائد {roi}%.",
                     f"تقدير بحوث العمليات: ميزانية {fmt(final['budget_egp'])} جنيه، عائد {final['roi_pct']}%."]
    or_lines.append(f"القرار النهائي: {decision}.")

    return {"comparison": comparison, "or_decision": ord_, "decision": decision, "roi_pct": roi, "roi_source": roi_source,
            "investment_agent_roi_pct": inv.get("roi_pct"),
            "risk_level": risk, "total_budget_egp": budget, "budget_check": chk,
            "optimized_budget_check": optimized_chk,
            # v5: total_budget_egp is the Budget agent's STRUCTURE budget (no finishing/MEP/permits/land); the
            # all-in cost is total_project_cost_egp.  The clearer name is added, the old key is kept.
            "structure_budget_egp": budget,
            "full_cost": cost, "total_project_cost_egp": total_cost,
            "estimated_revenue_egp": revenue,
            "roi_simulation_full": roi_simulation_full(revenue, total_cost, inv.get("sale_price_per_m2_egp")),
            "estimated_profit_egp": round(revenue - total_cost) if revenue is not None and total_cost else None,
            "duration_months": months,
            "failed_tasks": failed, "missing_tasks": missing, "warnings": warnings,
            "data_quality_warnings": quality, "placeholder_share_pct": ph_share,
            "summary_ar": (budget_check_lines(chk) + cost_lines(cost, roi) + or_lines
                           + (budget_check_lines(optimized_chk) if optimized_chk and optimized_chk != chk else [])
                           + summary_lines(ok, roi, months, total_cost)
                           + ([f"تنبيه جودة البيانات: {len(quality)} بند يعتمد على سعر افتراضي أو لا يوجد له مورد مؤهل "
                               "(التفاصيل في data_quality_warnings)."] if quality else [])),
            "live_data": ({**live_context(ok), "cost_inflation_stress": inflation_stress(ok, total_cost)} if live_context(ok)
                          else {"available": False,
                                "note": "no live data attached (run tools/refresh_live_data.py)"}),
            "details": ok,
            "disclaimer": "preliminary estimate; synthetic data, not verified market prices"}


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
    return {"status": "healthy", "agent": AGENT_NAME}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
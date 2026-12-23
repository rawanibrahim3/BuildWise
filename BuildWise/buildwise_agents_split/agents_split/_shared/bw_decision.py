"""OR decision engine: one feasible (schedule, crew limit, procurement) scenario. No weights.

saving(f)   = market cost of quoted materials - supplier cost(f); unquoted materials stay at market price
structure   = labour + (materials - saving) + delay allowance; other costs are unchanged
expected    = baseline total - saving*(1 + contingency ratio) + crash + change in financing
required    = baseline total - contingency - saving + re-simulated P80 contingency + crash + change in financing
Constraints: required <= client budget, P80 days, delivery days, workers, activity precedence.
Objective:    min required + delay_cost_per_day_egp * P80 days; ties: fewer days.
"""
import math

import bw_or


def schedules(plan):
    orx = plan.get("operations_research") or {}
    net, risk = orx.get("network"), orx.get("schedule_risk") or {}
    if not net or not risk.get("p80_days"):
        return []
    work = {n: {"duration": a["duration"], "preds": a["preds"]} for n, a in net.items()}
    base = bw_or.monte_carlo_schedule(work)["p80_days"]
    out, extra = [{"step": 0, "crash_cost": 0, "p80_days": risk["p80_days"]}], 0
    for i, st in enumerate((orx.get("time_cost_tradeoff") or {}).get("steps", []), 1):
        for n in st["crashed"]:
            work[n]["duration"] -= 1
        extra += st["extra_cost_egp"]
        ratio = bw_or.monte_carlo_schedule(work)["p80_days"] / base
        out.append({"step": i, "crash_cost": extra, "p80_days": round(risk["p80_days"] * ratio, 1)})
    return out


def crews(ok, payload, plan_net):
    """[(cap, days, starts_ok, within_limit)] for every crew limit worth testing."""
    demand = next((v["crew_by_activity"] for v in (ok.get("workforce") or {}).values()
                   if isinstance(v, dict) and "crew_by_activity" in v), None) \
        or (ok.get("workforce") or {}).get("crew_by_activity")
    if not demand:
        return None
    demand = {n: math.ceil(demand.get(n, 0) * plan_net[n]["base"] / plan_net[n]["duration"])
              if plan_net[n]["duration"] else 0 for n in plan_net}  # crashed work keeps its man-days
    floor = max(demand.values())
    unlimited = bw_or.crew_cap_tradeoff(plan_net, demand, (1.0,))
    peak = unlimited[0]["crew_cap"] if unlimited else floor
    caps = {max(floor, math.floor(peak * x)) for x in (1.0, 0.9, 0.8, 0.7, 0.6)}
    limit = payload.get("max_workers")
    if limit is not None and limit >= floor:
        caps.add(math.floor(limit))
    out = []
    for cap in sorted(caps, reverse=True):
        r = bw_or.resource_constrained(plan_net, demand, cap)
        ordered = all(r["starts"][n] >= r["starts"][q] + round(plan_net[q]["duration"])
                      for n, a in plan_net.items() for q in a["preds"])
        out.append((cap, r["duration"], ordered and r["peak"] <= cap, limit is None or cap <= limit, demand))
    return out


def decide(ok, payload, total, revenue, financing=0):
    budget = ok.get("budget") or {}
    risk = budget.get("cost_risk") or {}
    labor, mats, cont = (budget.get(k) for k in ("labor_cost_egp", "materials_cost_egp", "contingency_egp"))
    sch = schedules(ok.get("planning") or {})
    missing = [n for n, v in (("total cost", total), ("labor_cost_egp", labor), ("materials_cost_egp", mats),
                              ("contingency_egp", cont), ("cost_risk multipliers", risk.get("multipliers")),
                              ("schedule risk", sch or None)) if v is None]
    if payload.get("max_workers") is not None and not (ok.get("workforce") or {}):
        missing.append("workforce demand")
    if missing:
        return {"status": "not_evaluated", "missing": missing}
    delay = budget.get("delay_cost_egp") or 0
    proc = (ok.get("material") or {}).get("procurement_optimization") or {}
    market = proc.get("market_median_cost_egp")
    front = proc.get("frontier") or []
    buys = [(f["slowest_delivery_days"], f["total_cost_egp"], market - f["total_cost_egp"])
            for f in front] if market else []
    buys = buys or [(None, None, 0)]

    def limit(key):
        v = payload.get(key)
        return None if v is None else float(v)

    client, deadline, delivery = limit("client_budget_egp"), limit("max_p80_days"), limit("max_delivery_days")
    rate = limit("delay_cost_per_day_egp") or 0.0
    cache = {}

    def p80_contingency(m):
        if m not in cache:
            x, y = risk["multipliers"]["labor"], risk["multipliers"]["materials"]
            sim = bw_or.simulate(lambda g: labor * g.triangular(*x) + m * g.triangular(*y) + delay, runs=3000)
            cache[m] = max(0.0, sim["p80"] - labor - m - delay)
        return cache[m]

    net = ok["planning"]["operations_research"]["network"]
    work = {n: {"duration": a["duration"], "base": a["duration"], "preds": a["preds"]} for n, a in net.items()}
    steps = (ok["planning"]["operations_research"].get("time_cost_tradeoff") or {}).get("steps", [])
    plan_days = bw_or.cpm(work)["duration"]
    other = total - financing
    rows = []
    for s in sch:
        if s["step"]:
            for n in steps[s["step"] - 1]["crashed"]:
                work[n]["duration"] -= 1
        cpm = bw_or.cpm(work)
        for cap, days, valid, allowed, demand in crews(ok, payload, work) or [(None, cpm["duration"], True, True, None)]:
            sr = ok["planning"]["operations_research"]["schedule_risk"]
            p80_days = s["p80_days"] if cap is None else bw_or.monte_carlo_constrained(
                work, demand, cap, sr.get("optimistic", 0.95), sr.get("pessimistic", 1.35))
            for ddays, supplier, saving in buys:
                m = mats - saving
                p80c = p80_contingency(m)
                expected = other - saving * (1 + cont / (labor + mats)) + s["crash_cost"]
                need = other - cont - saving + p80c + s["crash_cost"]
                fin_e = financing * expected / other * days / plan_days
                fin = financing * need / other * days / plan_days
                expected, need = expected + fin_e, need + fin
                broken = [name for name, bad in (
                    ("budget", client is not None and need > client),
                    ("deadline", deadline is not None and p80_days > deadline),
                    ("delivery", delivery is not None and (ddays is None or ddays > delivery)),
                    ("workers", not allowed), ("precedence", not valid)) if bad]
                rows.append({"crash_step": s["step"], "max_workers": cap, "project_days": days,
                             "p80_days": p80_days, "critical_path": cpm["critical_path"],
                             "delivery_days": ddays, "supplier_cost_egp": supplier,
                             "procurement_saving_egp": round(saving), "labor_cost_egp": labor,
                             "materials_cost_egp": round(m), "delay_allowance_egp": delay,
                             "contingency_p80_egp": round(p80c), "crash_cost_egp": s["crash_cost"],
                             "financing_egp": round(fin), "estimated_cost_egp": round(expected),
                             "required_budget_egp": round(need), "violations": broken,
                             "roi_pct_expected": round((revenue - expected) / expected * 100, 1) if revenue else None,
                             "roi_pct_at_p80": round((revenue - need) / need * 100, 1) if revenue else None,
                             "delay_penalty_egp": round(rate * p80_days),
                             "budget_feasible": None if client is None else need <= client,
                             "objective": round(need + rate * p80_days)})
    feasible = [r for r in rows if not r["violations"]]
    best = min(feasible, key=lambda r: (r["objective"], r["p80_days"]), default=None)
    for r in rows:
        r["rejected_because"] = None if r is best else (
            "violates " + ", ".join(r["violations"]) if r["violations"]
            else f"objective higher by {r['objective'] - best['objective']:,} EGP" if r["objective"] > best["objective"]
            else f"same objective, not faster than selected ({r['p80_days']} P80 days)")
    unquoted = proc.get("unsupplied") or []
    missing_inputs = ["idle-time / hiring cost of a larger crew (labour is costed per man-day, so it does not change)"]
    if not rate:
        missing_inputs.append("delay_cost_per_day_egp: cost of a longer project beyond financing")
    if best is None:
        status, explanation = "infeasible", ["Every scenario breaks a hard constraint."]
    else:
        status = "best_of_heuristic_candidates"
        explanation = [
            f"Selected: up to {best['max_workers']} workers, {best['p80_days']} P80 days, crash step {best['crash_step']}.",
            f"Lowest required budget plus delay cost among {len(feasible)} feasible of {len(rows)} scenarios.",
            f"Supplier saving of {best['procurement_saving_egp']:,} EGP is deducted from materials once.",
            f"Kept at market estimate (no quotes): {', '.join(unquoted) or 'none'}.",
            (f"Delay cost {rate:g} EGP x P80 days is added to the ranking objective only, not to budget or ROI."
             if rate else "No delay cost given: the lowest required budget wins (crew sizes differ only through "
             "financing); ties go to fewer P80 days."),
            f"Required budget {best['required_budget_egp']:,} EGP; expected cost {best['estimated_cost_egp']:,} EGP."]
    return {"status": status, "explanation": explanation, "recommended": best,
            "baseline": {"total_cost_egp": total, "roi_pct": round((revenue - total) / total * 100, 1) if revenue else None,
                         "p80_days": sch[0]["p80_days"]},
            "scenarios": rows, "unquoted_materials": unquoted, "missing_inputs": missing_inputs,
            "limitations": ["crew-limited schedules and crashing are heuristics",
                            "crew-limited P80 is a 1000-run Monte Carlo over a heuristic scheduler",
                            "delivery days are not linked to activity start dates"]}

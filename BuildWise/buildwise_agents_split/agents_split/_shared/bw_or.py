"""Operations research toolkit for the BuildWise agents (pure Python, no extra dependencies).

Contents
--------
* ``cpm``                    critical path method: ES/EF/LS/LF, slack, critical path
* ``monte_carlo_schedule``   schedule risk with triangular durations: P50/P80/P90, criticality index
* ``crash_schedule``         time-cost trade-off: the cheapest way to shorten the schedule
* ``level_resources``        resource levelling: shift non-critical work inside its slack to cut the peak crew
* ``resource_constrained``   schedule under a daily crew limit; ``crew_cap_tradeoff``: crew limit vs project days
* ``procurement_frontier``   cost versus delivery-time trade-off when choosing suppliers (Pareto frontier)
* ``consolidate_suppliers``  limit the number of suppliers at the smallest extra cost
* ``knapsack``               exact 0/1 knapsack (dynamic programming) for budget allocation
* ``simulate``               generic Monte Carlo helper with percentiles

Every function is deterministic (a seed is always used) and raises ``ValueError`` on bad input,
so the agents can turn that into a clean ``status: "error"`` response.
"""
from __future__ import annotations

import math
import random
from typing import Any, Callable, Iterable


# --------------------------------------------------------------------------------------
# Critical path method
# --------------------------------------------------------------------------------------
def cpm(activities: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Critical path method.

    ``activities`` maps a name to ``{"duration": days, "preds": [names]}``.
    Returns the schedule of every activity, the project duration and one critical path.
    """
    if not activities:
        raise ValueError("at least one activity is required")
    for name, a in activities.items():
        if float(a.get("duration", -1)) < 0:
            raise ValueError(f"activity '{name}' has a negative or missing duration")
        for pred in a.get("preds", []):
            if pred not in activities:
                raise ValueError(f"activity '{name}' depends on unknown activity '{pred}'")

    order: list[str] = []
    state: dict[str, int] = {}

    def visit(node: str) -> None:
        if state.get(node) == 2:
            return
        if state.get(node) == 1:
            raise ValueError("the activity network contains a cycle")
        state[node] = 1
        for pred in activities[node].get("preds", []):
            visit(pred)
        state[node] = 2
        order.append(node)

    for name in activities:
        visit(name)

    es: dict[str, float] = {}
    ef: dict[str, float] = {}
    for name in order:
        preds = activities[name].get("preds", [])
        es[name] = max((ef[p] for p in preds), default=0.0)
        ef[name] = es[name] + float(activities[name]["duration"])
    duration = max(ef.values())

    succs: dict[str, list[str]] = {n: [] for n in activities}
    for name, a in activities.items():
        for pred in a.get("preds", []):
            succs[pred].append(name)
    ls: dict[str, float] = {}
    lf: dict[str, float] = {}
    for name in reversed(order):
        lf[name] = min((ls[s] for s in succs[name]), default=duration)
        ls[name] = lf[name] - float(activities[name]["duration"])

    rows = {}
    for name in order:
        slack = round(ls[name] - es[name], 6)
        free = min((es[s_] for s_ in succs[name]), default=duration) - ef[name]
        rows[name] = {"duration": float(activities[name]["duration"]),
                      "es": round(es[name], 2), "ef": round(ef[name], 2),
                      "ls": round(ls[name], 2), "lf": round(lf[name], 2),
                      "slack": max(0.0, round(slack, 2)),
                      # free slack: how far it can slip WITHOUT delaying any successor's earliest start
                      "free_slack": max(0.0, round(free, 2)), "critical": slack <= 1e-6}

    # one critical path: walk back from a critical activity that finishes last
    path: list[str] = []
    current = next((n for n in reversed(order) if rows[n]["critical"] and abs(ef[n] - duration) < 1e-6), None)
    while current is not None:
        path.append(current)
        preds = [p for p in activities[current].get("preds", []) if rows[p]["critical"]
                 and abs(ef[p] - es[current]) < 1e-6]
        current = preds[0] if preds else None
    path.reverse()
    return {"duration": round(duration, 2), "activities": rows, "critical_path": path, "order": order}


# --------------------------------------------------------------------------------------
# Monte Carlo helpers
# --------------------------------------------------------------------------------------
def percentile(values: list[float], q: float) -> float:
    """Linear-interpolated percentile, q in [0, 100]."""
    if not values:
        raise ValueError("no values")
    data = sorted(values)
    pos = (len(data) - 1) * q / 100
    low, high = math.floor(pos), math.ceil(pos)
    return data[low] + (data[high] - data[low]) * (pos - low)


def simulate(draw: Callable[[random.Random], float], runs: int = 2000, seed: int = 42) -> dict[str, Any]:
    """Run ``draw`` many times; return mean and the P10/P50/P80/P90 percentiles."""
    rng = random.Random(seed)
    values = [draw(rng) for _ in range(max(100, int(runs)))]
    return {"runs": len(values), "mean": sum(values) / len(values),
            "p10": percentile(values, 10), "p50": percentile(values, 50),
            "p80": percentile(values, 80), "p90": percentile(values, 90),
            "min": min(values), "max": max(values), "values": values}


def monte_carlo_schedule(activities: dict[str, dict[str, Any]], optimistic: float = 0.95,
                         pessimistic: float = 1.35, runs: int = 2000, seed: int = 42,
                         target_days: float | None = None) -> dict[str, Any]:
    """Schedule risk: every duration is triangular(optimistic*d, d, pessimistic*d).

    Returns P50/P80/P90 of the project duration, the chance of meeting ``target_days`` and the
    criticality index (share of runs in which an activity is on the critical path).
    """
    if not 0 < optimistic <= 1 <= pessimistic:
        raise ValueError("need 0 < optimistic <= 1 <= pessimistic")
    base = cpm(activities)
    order = base["order"]
    rng = random.Random(seed)
    totals: list[float] = []
    critical_hits = {n: 0 for n in activities}
    runs = max(200, int(runs))
    for _ in range(runs):
        ef: dict[str, float] = {}
        es: dict[str, float] = {}
        for name in order:
            d = float(activities[name]["duration"])
            dur = rng.triangular(d * optimistic, d * pessimistic, d) if d > 0 else 0.0
            es[name] = max((ef[p] for p in activities[name].get("preds", [])), default=0.0)
            ef[name] = es[name] + dur
        total = max(ef.values())
        totals.append(total)
        # trace one critical chain back from the last finisher
        node = max(ef, key=ef.get)
        while node is not None:
            critical_hits[node] += 1
            preds = activities[node].get("preds", [])
            node = max(preds, key=lambda p: ef[p]) if preds else None
    out = {"runs": runs, "planned_days": base["duration"],
           "mean_days": round(sum(totals) / runs, 1),
           "p50_days": round(percentile(totals, 50), 1), "p80_days": round(percentile(totals, 80), 1),
           "p90_days": round(percentile(totals, 90), 1),
           "criticality_index": {n: round(h / runs, 3) for n, h in critical_hits.items()},
           "assumption": f"durations ~ triangular({optimistic}x, 1x, {pessimistic}x) of the plan; "
                         "activities are treated as independent"}
    if target_days is not None:
        out["target_days"] = float(target_days)
        out["probability_meet_target"] = round(sum(1 for t in totals if t <= target_days) / runs, 3)
    return out


# --------------------------------------------------------------------------------------
# Time-cost trade-off (crashing)
# --------------------------------------------------------------------------------------
def crash_schedule(activities: dict[str, dict[str, Any]], crash: dict[str, dict[str, float]],
                   target_days: float) -> dict[str, Any]:
    """Shorten the project to ``target_days`` at minimum extra cost.

    ``crash[name] = {"max_days": d, "cost_per_day": c}``. Each step removes one day from the
    cheapest critical activity (or, if parallel critical paths block it, the cheapest pair).
    This is the classic greedy time-cost algorithm; it is optimal for linear costs on a single
    critical path and a good heuristic when several paths are critical.
    """
    work = {n: {"duration": float(a["duration"]), "preds": list(a.get("preds", []))} for n, a in activities.items()}
    limits = {n: int(crash[n].get("max_days", 0)) for n in crash if n in work}
    slopes = {n: float(crash[n].get("cost_per_day", 0)) for n in crash if n in work}
    used = {n: 0 for n in work}
    steps: list[dict[str, Any]] = []
    extra_cost = 0.0
    start = cpm(work)["duration"]
    guard = 0
    while cpm(work)["duration"] > target_days + 1e-9 and guard < 2000:
        guard += 1
        current = cpm(work)
        crit = [n for n, r in current["activities"].items() if r["critical"]
                and used.get(n, 0) < limits.get(n, 0) and work[n]["duration"] >= 1]
        options: list[tuple[float, list[str]]] = []
        for n in crit:                                   # single activity
            trial = {k: dict(v) for k, v in work.items()}
            trial[n]["duration"] -= 1
            if cpm(trial)["duration"] < current["duration"] - 1e-9:
                options.append((slopes[n], [n]))
        if not options:                                  # parallel critical paths: try pairs
            for i, a in enumerate(crit):
                for b in crit[i + 1:]:
                    trial = {k: dict(v) for k, v in work.items()}
                    trial[a]["duration"] -= 1
                    trial[b]["duration"] -= 1
                    if cpm(trial)["duration"] < current["duration"] - 1e-9:
                        options.append((slopes[a] + slopes[b], [a, b]))
        if not options:
            break
        cost, picked = min(options, key=lambda o: o[0])
        for n in picked:
            work[n]["duration"] -= 1
            used[n] += 1
        extra_cost += cost
        steps.append({"crashed": picked, "extra_cost_egp": round(cost),
                      "duration_after": cpm(work)["duration"]})
    final = cpm(work)["duration"]
    return {"start_days": start, "target_days": float(target_days), "final_days": final,
            "target_met": final <= target_days + 1e-9, "extra_cost_egp": round(extra_cost),
            "days_saved": round(start - final, 1),
            "crashed_days": {n: d for n, d in used.items() if d}, "steps": steps}


# --------------------------------------------------------------------------------------
# Resource levelling
# --------------------------------------------------------------------------------------
def _histogram(spans: dict[str, tuple[int, int]], demand: dict[str, float], horizon: int) -> list[float]:
    hist = [0.0] * max(1, horizon)
    for name, (s, e) in spans.items():
        for day in range(max(0, s), min(horizon, e)):
            hist[day] += demand.get(name, 0.0)
    return hist


def level_resources(schedule: dict[str, Any], demand: dict[str, float]) -> dict[str, Any]:
    """Cut the peak demand by delaying non-critical activities inside their free slack
    (so no successor is pushed and the end date never moves).

    ``schedule`` is the result of :func:`cpm`; ``demand[name]`` is the crew size of an activity.
    Returns the daily peak/average before and after, and the new start of every shifted activity.
    """
    rows = schedule["activities"]
    horizon = int(math.ceil(schedule["duration"]))
    spans = {n: (int(round(r["es"])), int(round(r["es"] + r["duration"]))) for n, r in rows.items()}
    before = _histogram(spans, demand, horizon)
    shifted: dict[str, int] = {}
    # biggest, most flexible activities first
    for name in sorted((n for n, r in rows.items() if not r["critical"] and r.get("free_slack", r["slack"]) >= 1),
                       key=lambda n: -demand.get(n, 0.0) * rows[n]["duration"]):
        s0, e0 = spans[name]
        length, room = e0 - s0, int(rows[name].get("free_slack", rows[name]["slack"]))
        best_shift, best_key = 0, None
        for shift in range(0, room + 1):
            trial = dict(spans)
            trial[name] = (s0 + shift, s0 + shift + length)
            hist = _histogram(trial, demand, horizon)
            key = (max(hist), sum(h * h for h in hist))     # lower peak first, then smoother
            if best_key is None or key < best_key:           # ties keep the smallest shift
                best_shift, best_key = shift, key
        if best_shift:
            spans[name] = (s0 + best_shift, s0 + best_shift + length)
            shifted[name] = best_shift
    after = _histogram(spans, demand, horizon)
    active = [h for h in before if h > 0] or [0.0]
    return {"peak_before": round(max(before), 1), "peak_after": round(max(after), 1),
            "average_crew": round(sum(active) / len(active), 1),
            "peak_reduction_pct": round((max(before) - max(after)) / max(before) * 100, 1) if max(before) else 0.0,
            "shifted_days": shifted,
            "levelled_starts": {n: s for n, (s, _) in spans.items()}}


def resource_constrained(activities: dict[str, dict[str, Any]], demand: dict[str, float], cap: float) -> dict[str, Any]:
    """Schedule with a daily crew limit (serial schedule generation, latest-start priority).

    Every activity starts at the earliest day where all its predecessors are done AND the daily crew stays
    within ``cap`` for its whole duration.  It is a heuristic (not guaranteed optimal) but it always
    respects precedence and the cap.  Raises ``ValueError`` if one activity alone needs more than ``cap``.
    """
    base = cpm(activities)
    dur = {n: int(round(float(a["duration"]))) for n, a in activities.items()}
    for n, d in demand.items():
        if n in dur and dur[n] > 0 and d > cap + 1e-9:
            raise ValueError(f"activity '{n}' needs {d:g} workers, more than the cap of {cap:g}")
    load: list[float] = []
    start: dict[str, int] = {}
    finish: dict[str, int] = {}
    todo = set(activities)
    while todo:
        ready = [n for n in todo if all(p in finish for p in activities[n].get("preds", []))]
        name = min(ready, key=lambda n: (base["activities"][n]["ls"], base["activities"][n]["es"], n))
        t = max((finish[p] for p in activities[name].get("preds", [])), default=0)
        need, d = float(demand.get(name, 0.0)), dur[name]
        while d > 0 and need > 0:
            while len(load) < t + d:
                load.append(0.0)
            if all(load[day] + need <= cap + 1e-9 for day in range(t, t + d)):
                break
            t += 1
        for day in range(t, t + d):
            while len(load) <= day:
                load.append(0.0)
            load[day] += need
        start[name], finish[name] = t, t + d
        todo.discard(name)
    return {"cap": cap, "duration": max(finish.values()), "starts": start,
            "peak": round(max(load), 1) if load else 0.0}


def crew_cap_tradeoff(activities: dict[str, dict[str, Any]], demand: dict[str, float],
                      shares: tuple[float, ...] = (1.0, 0.9, 0.8, 0.7, 0.6)) -> list[dict[str, Any]]:
    """Project duration for several daily crew limits (share of the unconstrained peak).

    The first row is the unconstrained plan.  Caps below the biggest single activity are skipped.
    """
    base = cpm(activities)
    spans = {n: (int(round(r["es"])), int(round(r["es"] + r["duration"]))) for n, r in base["activities"].items()}
    peak = max(_histogram(spans, demand, int(math.ceil(base["duration"]))) or [0.0])
    floor = max((d for n, d in demand.items() if n in activities and activities[n]["duration"] > 0), default=0.0)
    rows, seen = [], set()
    for share in shares:
        cap = max(floor, math.floor(peak * share))
        if cap in seen or cap <= 0:
            continue
        seen.add(cap)
        res = resource_constrained(activities, demand, cap)
        rows.append({"crew_cap": cap, "project_days": res["duration"],
                     "extra_days": round(res["duration"] - base["duration"], 1)})
    return rows


def monte_carlo_constrained(activities, demand, cap, optimistic=0.95, pessimistic=1.35, runs=1000, seed=42):
    """P80 days under a crew limit: sample triangular durations, then reschedule each run within the cap."""
    order = cpm(activities)["order"]
    rng = random.Random(seed)
    totals = []
    for _ in range(runs):
        trial = {}
        for n in order:
            d = float(activities[n]["duration"])
            trial[n] = {"duration": rng.triangular(d * optimistic, d * pessimistic, d) if d > 0 else 0.0,
                        "preds": activities[n].get("preds", [])}
        totals.append(resource_constrained(trial, demand, cap)["duration"])
    return round(percentile(totals, 80), 1)


# --------------------------------------------------------------------------------------
# Procurement: cost versus delivery time
# --------------------------------------------------------------------------------------
def _best_under_cap(requirements: list[dict[str, Any]], offers: dict[str, list[dict[str, Any]]],
                    cap: float | None) -> tuple[list[dict[str, Any]], float] | None:
    picks, total = [], 0.0
    for req in requirements:
        pool = [o for o in offers.get(req["id"], []) if cap is None or o["delivery_days"] <= cap]
        if not pool:
            return None
        best = min(pool, key=lambda o: (o["unit_price"], o["delivery_days"]))
        cost = best["unit_price"] * req["quantity"]
        picks.append({"requirement": req["id"], "supplier_id": best["supplier_id"],
                      "supplier_name": best.get("supplier_name"), "unit_price": best["unit_price"],
                      "delivery_days": best["delivery_days"], "cost": cost,
                      "reliability": best.get("reliability")})
        total += cost
    return picks, total


def procurement_frontier(requirements: list[dict[str, Any]], offers: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """Pareto frontier of (total cost, slowest delivery) over every delivery cap.

    ``requirements``: ``[{"id", "quantity"}]``; ``offers[id]``: ``[{"supplier_id", "unit_price",
    "delivery_days", "reliability"?}]``. For each possible cap the cheapest compliant offer is chosen
    per material (exact, because materials are independent). Requirements with no offer are listed
    in ``unsupplied`` and left out of the optimisation.
    """
    covered = [r for r in requirements if offers.get(r["id"])]
    unsupplied = [r["id"] for r in requirements if not offers.get(r["id"])]
    if not covered:
        return {"frontier": [], "unsupplied": unsupplied, "baseline": None}
    caps = sorted({o["delivery_days"] for r in covered for o in offers[r["id"]]})
    frontier: list[dict[str, Any]] = []
    for cap in caps:
        res = _best_under_cap(covered, offers, cap)
        if res is None:
            continue
        picks, total = res
        slowest = max(p["delivery_days"] for p in picks)
        if frontier and total >= frontier[-1]["total_cost"] - 0.5:
            continue                                      # slower and not cheaper: dominated
        frontier.append({"delivery_cap_days": slowest, "total_cost": round(total), "picks": picks})
    fastest = frontier[0] if frontier else None
    cheapest = frontier[-1] if frontier else None
    return {"frontier": frontier, "unsupplied": unsupplied,
            "cheapest": cheapest, "fastest": fastest,
            "baseline": cheapest["total_cost"] if cheapest else None}


def consolidate_suppliers(picks: list[dict[str, Any]], requirements: list[dict[str, Any]],
                          offers: dict[str, list[dict[str, Any]]], max_suppliers: int,
                          cap: float | None = None) -> dict[str, Any]:
    """Reduce the number of different suppliers to ``max_suppliers`` at the smallest extra cost.

    Greedy: while there are too many suppliers, drop the supplier whose removal raises the total
    cost the least (all its materials move to the cheapest remaining offer). Exact when the
    suppliers can be enumerated (<= 14), otherwise a good heuristic.
    """
    if max_suppliers < 1:
        raise ValueError("max_suppliers must be at least 1")
    qty = {r["id"]: r["quantity"] for r in requirements}
    allowed = {o["supplier_id"] for rid in qty for o in offers.get(rid, [])}

    def cost_with(suppliers: set[str]):
        out, total = [], 0.0
        for rid, q in qty.items():
            pool = [o for o in offers.get(rid, []) if o["supplier_id"] in suppliers
                    and (cap is None or o["delivery_days"] <= cap)]
            if not pool:
                return None
            best = min(pool, key=lambda o: (o["unit_price"], o["delivery_days"]))
            out.append({"requirement": rid, "supplier_id": best["supplier_id"],
                        "supplier_name": best.get("supplier_name"), "unit_price": best["unit_price"],
                        "delivery_days": best["delivery_days"], "cost": best["unit_price"] * q,
                        "reliability": best.get("reliability")})
            total += best["unit_price"] * q
        return out, total

    current = cost_with(allowed)
    if current is None:
        raise ValueError("no feasible supplier selection under the delivery cap")
    chosen = {p["supplier_id"] for p in current[0]}
    base_total = current[1]
    if len(allowed) <= 14:
        from itertools import combinations
        best = None
        for k in range(1, max_suppliers + 1):
            for combo in combinations(sorted(allowed), k):
                res = cost_with(set(combo))
                if res and (best is None or res[1] < best[1] - 1e-9):
                    best = res
        # a larger set can only be cheaper or equal, so also check exactly max_suppliers
        if best is None:
            raise ValueError("cannot serve every material with so few suppliers")
        current = best
    else:
        while len({p["supplier_id"] for p in current[0]}) > max_suppliers:
            used = {p["supplier_id"] for p in current[0]}
            trials = []
            for s in used:
                res = cost_with(chosen - {s}) if len(chosen - {s}) >= 1 else None
                if res:
                    trials.append((res[1], s, res))
            if not trials:
                raise ValueError("cannot serve every material with so few suppliers")
            _, drop, res = min(trials, key=lambda t: t[0])
            chosen.discard(drop)
            current = res
    picks_out, total = current
    return {"suppliers_used": sorted({p["supplier_id"] for p in picks_out}), "picks": picks_out,
            "total_cost": round(total), "extra_cost_vs_unconstrained": round(total - base_total),
            "max_suppliers": max_suppliers}


# --------------------------------------------------------------------------------------
# Knapsack
# --------------------------------------------------------------------------------------
def knapsack(items: Iterable[dict[str, Any]], budget: float, max_cells: int = 2_000_000) -> dict[str, Any]:
    """Conservative 0/1 knapsack DP. ``items``: ``[{"id", "cost", "value"}]``.

    Costs are rounded UP to a grid so the chosen set never exceeds the budget; the grid is only as
    coarse as needed to keep the table under ``max_cells`` (reported as ``grid_egp``). The result is
    exact to the pound only when ``grid_egp == 1``; a coarser grid preserves feasibility but may
    exclude otherwise affordable combinations and is not guaranteed globally optimal.
    """
    items = [i for i in items if i["cost"] > 0 and i["value"] > 0 and i["cost"] <= budget]
    if budget <= 0:
        raise ValueError("budget must be above 0")
    if not items:
        return {"selected": [], "total_cost": 0, "total_value": 0, "budget": budget, "grid_egp": 0,
                "unused_budget": budget}
    grid = max(1.0, math.ceil(budget * len(items) / max_cells))
    cap = int(budget // grid)
    weights = [max(1, int(math.ceil(i["cost"] / grid))) for i in items]
    best = [0.0] * (cap + 1)
    take = [[False] * (cap + 1) for _ in items]
    for idx, item in enumerate(items):
        w, v = weights[idx], float(item["value"])
        for c in range(cap, w - 1, -1):
            if best[c - w] + v > best[c]:
                best[c] = best[c - w] + v
                take[idx][c] = True
    selected, c = [], cap
    for idx in range(len(items) - 1, -1, -1):
        if take[idx][c]:
            selected.append(items[idx])
            c -= weights[idx]
    selected.reverse()
    total_cost = sum(i["cost"] for i in selected)
    return {"selected": selected, "total_cost": round(total_cost),
            "total_value": round(sum(i["value"] for i in selected), 2), "budget": budget,
            "unused_budget": round(budget - total_cost), "grid_egp": grid}

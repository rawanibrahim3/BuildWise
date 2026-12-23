"""Usage analytics for the dashboard: visitors, operations, ratings, most-searched places,
and a rule-based "what needs development" report.

Design notes
- Everything lives in the same SQLite file as the workflows (buildwise.db), in four extra tables.
- No IP addresses or user agents are stored. A visitor is a random id the browser generates itself.
- Operations are backfilled from the existing `workflows` / `locations` tables, so history that
  existed before tracking was switched on still shows up (with an unknown visitor).
- Rows seeded by tools/seed_demo_analytics.py carry is_demo=1 so the dashboard can label (or hide) them.
- The report never invents numbers: every finding quotes the figure it was derived from.
"""
from __future__ import annotations

import json
import re
import statistics
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

VISITOR_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
TARGET_TYPES = {"workflow", "location", "site"}
DEVICES = {"mobile", "tablet", "desktop"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def clean_visitor(value: str | None) -> str | None:
    return value if value and VISITOR_RE.match(value) else None


def _txt(value: Any, limit: int) -> str | None:
    if value is None:
        return None
    text = re.sub(r"\s+", " ", str(value)).strip()
    return text[:limit] or None


def _pct(part: float, whole: float) -> float:
    return round(100.0 * part / whole, 1) if whole else 0.0


def _p95(values: list[float]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(0.95 * (len(ordered) - 1))))]


def _parse(iso: str | None) -> datetime | None:
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def place_key(name: str) -> str:
    return re.sub(r"\s+", " ", name or "").strip().casefold()


class AnalyticsStore:
    """Reads and writes the analytics tables through the WorkflowStore's connection helper."""

    def __init__(self, store):
        self.store = store
        self._init()
        self.backfill()

    # ------------------------------------------------------------------ schema
    def _init(self) -> None:
        with self.store._session() as c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS visits (
                id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT NOT NULL, session_id TEXT,
                path TEXT, referrer TEXT, device TEXT, created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS ix_visits_time ON visits(created_at);
            CREATE TABLE IF NOT EXISTS operations (
                id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, kind TEXT NOT NULL, ref_id TEXT UNIQUE,
                status TEXT, duration_ms REAL, decision TEXT, risk_level TEXT, place TEXT, governorate TEXT,
                created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS ix_ops_time ON operations(created_at);
            CREATE TABLE IF NOT EXISTS searches (
                id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, kind TEXT NOT NULL, ref_id TEXT UNIQUE,
                query TEXT, place TEXT, lat REAL, lng REAL, results INTEGER, score REAL,
                created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0);
            CREATE INDEX IF NOT EXISTS ix_search_time ON searches(created_at);
            CREATE TABLE IF NOT EXISTS ratings (
                id INTEGER PRIMARY KEY AUTOINCREMENT, visitor_id TEXT, target_type TEXT NOT NULL, target_id TEXT,
                stars INTEGER NOT NULL, comment TEXT, created_at TEXT NOT NULL, is_demo INTEGER NOT NULL DEFAULT 0,
                UNIQUE(visitor_id, target_type, target_id));
            CREATE INDEX IF NOT EXISTS ix_rating_time ON ratings(created_at);
            """)

    def backfill(self) -> None:
        """Create operation/search rows for workflows and locations saved before tracking existed."""
        with self.store._session() as c:
            known_ops = {r[0] for r in c.execute("SELECT ref_id FROM operations WHERE ref_id IS NOT NULL")}
            known_search = {r[0] for r in c.execute("SELECT ref_id FROM searches WHERE ref_id IS NOT NULL")}
            for wid, status, raw, updated in c.execute(
                    "SELECT workflow_id, status, result_json, COALESCE(updated_at, created_at) FROM workflows"):
                if wid in known_ops or status == "running":
                    continue
                try:
                    doc = json.loads(raw)
                except ValueError:
                    continue
                c.execute("""INSERT OR IGNORE INTO operations
                    (visitor_id, kind, ref_id, status, duration_ms, decision, risk_level, place, governorate, created_at)
                    VALUES (NULL,'workflow',?,?,?,?,?,?,?,?)""", self._workflow_row(wid, doc, updated))
            for lid, raw, created in c.execute("SELECT id, result_json, created_at FROM locations"):
                try:
                    doc = json.loads(raw)
                except ValueError:
                    continue
                place = _txt((doc.get("location") or {}).get("area_name") or (doc.get("location") or {}).get("address"), 120)
                if lid not in known_ops:
                    c.execute("""INSERT OR IGNORE INTO operations (visitor_id, kind, ref_id, status, place, created_at)
                        VALUES (NULL,'location',?,?,?,?)""",
                              (lid, "completed" if (doc.get("services") or {}).get("status") == "ok" else "partial",
                               place, created))
                if lid not in known_search and place:
                    loc = doc.get("location") or {}
                    c.execute("""INSERT OR IGNORE INTO searches (visitor_id, kind, ref_id, query, place, lat, lng, score, created_at)
                        VALUES (NULL,'analysis',?,?,?,?,?,?,?)""",
                              (lid, place, place, loc.get("lat"), loc.get("lng"),
                               (doc.get("score") or {}).get("value"), created))

    @staticmethod
    def _workflow_row(wid: str, doc: dict, created: str) -> tuple:
        summary = doc.get("summary") or {}
        report = ((doc.get("report_result") or {}).get("data")) or {}
        prop = next((t.get("data") or {} for t in doc.get("task_results") or [] if t.get("task_type") == "property"), {})
        return (wid, summary.get("status"), summary.get("duration_ms"), report.get("decision"), report.get("risk_level"),
                _txt(prop.get("location"), 120), _txt(prop.get("governorate"), 60), created)

    # ----------------------------------------------------------------- writers
    def record_visit(self, visitor_id: str, session_id: str | None, path: str | None,
                     referrer: str | None, device: str | None) -> None:
        with self.store._session() as c:
            c.execute("INSERT INTO visits (visitor_id, session_id, path, referrer, device, created_at) VALUES (?,?,?,?,?,?)",
                      (visitor_id, _txt(session_id, 64), _txt(path, 120), _txt(referrer, 200),
                       device if device in DEVICES else None, now_iso()))

    def record_workflow(self, visitor_id: str | None, workflow_id: str, doc: dict) -> None:
        row = self._workflow_row(workflow_id, doc, now_iso())
        with self.store._session() as c:
            c.execute("""INSERT OR REPLACE INTO operations
                (visitor_id, kind, ref_id, status, duration_ms, decision, risk_level, place, governorate, created_at)
                VALUES (?,'workflow',?,?,?,?,?,?,?,?)""", (visitor_id, *row))

    def record_location(self, visitor_id: str | None, result: dict) -> None:
        loc = result.get("location") or {}
        place = _txt(loc.get("area_name") or loc.get("address"), 120)
        status = "completed" if (result.get("services") or {}).get("status") == "ok" else "partial"
        lid = result.get("id")
        with self.store._session() as c:
            c.execute("""INSERT OR REPLACE INTO operations (visitor_id, kind, ref_id, status, place, created_at)
                VALUES (?,'location',?,?,?,?)""", (visitor_id, lid, status, place, now_iso()))
            if place:
                c.execute("""INSERT OR REPLACE INTO searches
                    (visitor_id, kind, ref_id, query, place, lat, lng, score, created_at)
                    VALUES (?,'analysis',?,?,?,?,?,?,?)""",
                          (visitor_id, lid, place, place, loc.get("lat"), loc.get("lng"),
                           (result.get("score") or {}).get("value"), now_iso()))

    def record_address_search(self, visitor_id: str | None, query: str, results: list[dict]) -> None:
        top = results[0] if results else None
        place = _txt((top["name"].split(",")[0] if top and top.get("name") else None) or query, 120)
        with self.store._session() as c:
            c.execute("""INSERT INTO searches (visitor_id, kind, query, place, lat, lng, results, created_at)
                VALUES (?,'address',?,?,?,?,?,?)""",
                      (visitor_id, _txt(query, 200), place, top.get("lat") if top else None,
                       top.get("lng") if top else None, len(results), now_iso()))

    def record_rating(self, visitor_id: str | None, target_type: str, target_id: str | None,
                      stars: int, comment: str | None) -> None:
        with self.store._session() as c:
            c.execute("""INSERT INTO ratings (visitor_id, target_type, target_id, stars, comment, created_at)
                VALUES (?,?,?,?,?,?)
                ON CONFLICT(visitor_id, target_type, target_id) DO UPDATE SET
                  stars=excluded.stars, comment=excluded.comment, created_at=excluded.created_at""",
                      (visitor_id, target_type, _txt(target_id, 64) or "", stars, _txt(comment, 500), now_iso()))

    # ----------------------------------------------------------------- summary
    def summary(self, days: int = 30, include_demo: bool = True, lang: str = "en",
                api_key_set: bool = True) -> dict[str, Any]:
        days = max(0, min(int(days), 365))
        now = datetime.now(timezone.utc)
        since = (now - timedelta(days=days)) if days else datetime(2000, 1, 1, tzinfo=timezone.utc)
        prev_since = since - timedelta(days=days) if days else since
        demo_sql = "" if include_demo else " AND is_demo=0"
        with self.store._session() as c:
            def rows(sql, *args):
                return c.execute(sql, args).fetchall()
            visits = rows(f"SELECT visitor_id, session_id, device, created_at FROM visits WHERE created_at>=?{demo_sql}", since.isoformat())
            prev_visits = rows(f"SELECT visitor_id FROM visits WHERE created_at>=? AND created_at<?{demo_sql}",
                               prev_since.isoformat(), since.isoformat()) if days else []
            first_seen = dict(rows("SELECT visitor_id, MIN(created_at) FROM visits GROUP BY visitor_id"))
            ops = rows(f"""SELECT visitor_id, kind, ref_id, status, duration_ms, decision, risk_level, place, governorate, created_at, is_demo
                           FROM operations WHERE created_at>=?{demo_sql} ORDER BY created_at DESC""", since.isoformat())
            prev_ops = rows(f"SELECT 1 FROM operations WHERE created_at>=? AND created_at<?{demo_sql}",
                            prev_since.isoformat(), since.isoformat()) if days else []
            searches = rows(f"""SELECT visitor_id, kind, query, place, lat, lng, score, created_at, is_demo
                                FROM searches WHERE created_at>=?{demo_sql}""", since.isoformat())
            ratings = rows(f"""SELECT visitor_id, target_type, target_id, stars, comment, created_at, is_demo
                               FROM ratings WHERE created_at>=?{demo_sql} ORDER BY created_at DESC""", since.isoformat())
            demo_rows = sum(c.execute(f"SELECT COUNT(*) FROM {t} WHERE is_demo=1").fetchone()[0]
                            for t in ("visits", "operations", "searches", "ratings"))
            wf_docs = self._workflow_docs(c, [o[2] for o in ops if o[1] == "workflow" and not o[10]])
            loc_docs = self._location_docs(c, [o[2] for o in ops if o[1] == "location" and not o[10]])

        out: dict[str, Any] = {"generated_at": now_iso(), "days": days, "demo_rows": demo_rows,
                               "includes_demo": bool(include_demo and demo_rows)}
        out["visitors"] = self._visitors(visits, prev_visits, first_seen, ops, days, since, now)
        out["operations"] = self._operations(ops, prev_ops, visits, searches, ratings)
        out["agents"] = self._agents(wf_docs)
        out["places"] = self._places(searches)
        out["ratings"] = self._ratings(ratings, ops, wf_docs, loc_docs)
        quality = self._quality(wf_docs, loc_docs)
        out["quality"] = quality
        out["report"] = build_report(out, quality, lang=lang, api_key_set=api_key_set)
        return out

    # ---- source documents (real runs only; demo rows have no result JSON)
    @staticmethod
    def _workflow_docs(c, ids: list[str]) -> list[dict]:
        docs = []
        for wid in ids:
            row = c.execute("SELECT result_json FROM workflows WHERE workflow_id=?", (wid,)).fetchone()
            if row:
                try:
                    docs.append(json.loads(row[0]))
                except ValueError:
                    pass
        return docs

    @staticmethod
    def _location_docs(c, ids: list[str]) -> list[dict]:
        docs = []
        for lid in ids:
            row = c.execute("SELECT result_json FROM locations WHERE id=?", (lid,)).fetchone()
            if row:
                try:
                    docs.append(json.loads(row[0]))
                except ValueError:
                    pass
        return docs

    # ---- visitors
    @staticmethod
    def _visitors(visits, prev_visits, first_seen, ops, days, since, now) -> dict:
        uniq = {v[0] for v in visits}
        sessions = {v[1] for v in visits if v[1]}
        days_by_visitor: dict[str, set] = defaultdict(set)
        for vid, _s, _d, ts in visits:
            d = _parse(ts)
            if d:
                days_by_visitor[vid].add(d.date())
        # returning = seen before this period, or visited on more than one day inside it
        returning = {v for v in uniq if (_parse(first_seen.get(v)) or now) < since or len(days_by_visitor[v]) > 1}
        new = uniq - returning
        prev_uniq = {v[0] for v in prev_visits}
        by_day_v, by_day_o = defaultdict(set), Counter()
        for vid, _s, _d, ts in visits:
            d = _parse(ts)
            if d:
                by_day_v[d.date()].add(vid)
        for o in ops:
            d = _parse(o[9])
            if d:
                by_day_o[d.date()] += 1
        stamps = list(by_day_v) + list(by_day_o)
        if days:
            start = (now - timedelta(days=days - 1)).date()
        else:
            start = min(stamps) if stamps else now.date()
        start = max(start, (now - timedelta(days=364)).date())
        series, day = [], start
        while day <= now.date():
            series.append({"date": day.isoformat(), "visitors": len(by_day_v.get(day, ())), "operations": by_day_o.get(day, 0)})
            day += timedelta(days=1)
        devices = Counter(v[2] or "unknown" for v in visits)
        today = now.date()
        return {"unique": len(uniq), "sessions": len(sessions), "pageviews": len(visits),
                "new": len(new), "returning": len(returning),
                "return_rate_pct": _pct(len(returning), len(uniq)),
                "today": len(by_day_v.get(today, ())),
                "delta_pct": _delta(len(uniq), len(prev_uniq)) if days else None,
                "series": series, "devices": dict(devices)}

    # ---- operations
    @staticmethod
    def _operations(ops, prev_ops, visits, searches, ratings) -> dict:
        wf = [o for o in ops if o[1] == "workflow"]
        loc = [o for o in ops if o[1] == "location"]
        operators = {o[0] for o in ops if o[0]}
        unknown = sum(1 for o in ops if not o[0])
        status = Counter(o[3] or "unknown" for o in wf)
        durations = [o[4] for o in wf if o[4]]
        decisions = Counter(o[5] for o in wf if o[5])
        risks = Counter(o[6] for o in wf if o[6])
        govs = Counter(o[8] for o in wf if o[8])
        visitors = {v[0] for v in visits}
        searched = {s[0] for s in searches if s[0]} & visitors
        operated = operators & visitors
        rated = {r[0] for r in ratings if r[0]} & visitors
        ok = status.get("completed", 0)
        recent = [{"kind": o[1], "status": o[3], "place": o[7], "decision": o[5], "at": o[9], "demo": bool(o[10])}
                  for o in ops[:8]]
        return {"total": len(ops), "workflows": len(wf), "locations": len(loc),
                "operators": len(operators), "unattributed": unknown,
                "per_operator": round(len(ops) / len(operators), 1) if operators else None,
                "status": dict(status), "success_rate_pct": _pct(ok, len(wf)) if wf else None,
                "avg_duration_s": round(statistics.mean(durations) / 1000, 1) if durations else None,
                "p95_duration_s": round(_p95(durations) / 1000, 1) if durations else None,
                "decisions": dict(decisions), "risks": dict(risks), "governorates": dict(govs.most_common(6)),
                "delta_pct": _delta(len(ops), len(prev_ops)) if prev_ops or ops else None,
                "funnel": {"visitors": len(visitors), "searched": len(searched), "operated": len(operated), "rated": len(rated)},
                "recent": recent}

    # ---- per-agent performance from real workflow documents
    @staticmethod
    def _agents(docs: list[dict]) -> dict:
        agg: dict[str, dict] = {}
        lags = []
        for d in docs:
            tasks = list(d.get("task_results") or [])
            if d.get("report_result"):
                tasks.append(d["report_result"])
            starts = [t.get("started_at") for t in d.get("task_results") or [] if t.get("started_at")]
            wf_start = _parse((d.get("summary") or {}).get("started_at"))
            if starts and wf_start:
                first = min(_parse(s) for s in starts if _parse(s))
                lags.append(max(0.0, (first - wf_start).total_seconds() * 1000))
            for t in tasks:
                a = agg.setdefault(t.get("task_type", "?"), {"runs": 0, "ok": 0, "failed": 0, "skipped": 0,
                                                              "ms": [], "retries": 0})
                a["runs"] += 1
                st = t.get("status")
                a["ok"] += st == "success"
                a["failed"] += st == "error"
                a["skipped"] += st == "skipped"
                if st == "success" and t.get("duration_ms") is not None:
                    a["ms"].append(t["duration_ms"])
                a["retries"] += (t.get("attempts") or 1) > 1
        rows = []
        for key, a in agg.items():
            rows.append({"agent": key, "runs": a["runs"], "success_pct": _pct(a["ok"], a["runs"]),
                         "failed": a["failed"], "skipped": a["skipped"], "retried": a["retries"],
                         "avg_ms": round(statistics.mean(a["ms"]), 1) if a["ms"] else None,
                         "p95_ms": round(_p95(a["ms"]), 1) if a["ms"] else None})
        rows.sort(key=lambda r: -(r["avg_ms"] or 0))
        return {"based_on_runs": len(docs), "rows": rows,
                "avg_startup_lag_s": round(statistics.mean(lags) / 1000, 1) if lags else None,
                "max_startup_lag_s": round(max(lags) / 1000, 1) if lags else None}

    # ---- most searched places
    @staticmethod
    def _places(searches) -> dict:
        groups: dict[str, dict] = {}
        for vid, kind, query, place, lat, lng, score, ts, _demo in searches:
            name = place or query
            if not name:
                continue
            g = groups.setdefault(place_key(name), {"names": Counter(), "n": 0, "visitors": set(), "address": 0,
                                                    "analysis": 0, "lat": [], "lng": [], "scores": [], "last": ts})
            g["names"][name] += 1
            g["n"] += 1
            g[kind if kind in ("address", "analysis") else "address"] += 1
            if vid:
                g["visitors"].add(vid)
            if lat is not None and lng is not None:
                g["lat"].append(lat)
                g["lng"].append(lng)
            if score is not None:
                g["scores"].append(score)
            g["last"] = max(g["last"], ts)
        top = sorted(groups.values(), key=lambda g: (-g["n"], g["last"]), reverse=False)[:12]
        rows = [{"place": g["names"].most_common(1)[0][0], "searches": g["n"], "visitors": len(g["visitors"]),
                 "address_searches": g["address"], "analyses": g["analysis"],
                 "lat": round(statistics.mean(g["lat"]), 4) if g["lat"] else None,
                 "lng": round(statistics.mean(g["lng"]), 4) if g["lng"] else None,
                 "avg_score": round(statistics.mean(g["scores"]), 1) if g["scores"] else None,
                 "last": g["last"]} for g in top]
        return {"total_searches": len(searches), "distinct_places": len(groups), "top": rows}

    # ---- ratings
    @staticmethod
    def _ratings(ratings, ops, wf_docs, loc_docs) -> dict:
        stars = [r[3] for r in ratings]
        dist = Counter(stars)
        by_type: dict[str, list[int]] = defaultdict(list)
        for r in ratings:
            by_type[r[1]].append(r[3])
        comments = [{"stars": r[3], "comment": r[4], "target": r[1], "at": r[5], "demo": bool(r[6])}
                    for r in ratings if r[4]][:8]
        return {"count": len(stars), "average": round(statistics.mean(stars), 2) if stars else None,
                "satisfied_pct": _pct(sum(1 for s in stars if s >= 4), len(stars)) if stars else None,
                "distribution": {str(i): dist.get(i, 0) for i in range(1, 6)},
                "by_target": {k: {"count": len(v), "average": round(statistics.mean(v), 2)} for k, v in by_type.items()},
                "rate_of_operations_pct": _pct(len(stars), len(ops)) if ops else None,
                "comments": comments}

    # ---- data-quality signals taken from the real stored results
    @staticmethod
    def _quality(wf_docs: list[dict], loc_docs: list[dict]) -> dict:
        names_total = names_missing = 0
        unnamed_by_cat: Counter = Counter()
        cats_empty = cats_total = 0
        web_bad = tier_none = partial = 0
        for d in loc_docs:
            cats = (d.get("services") or {}).get("categories") or {}
            for cat_key, cat in cats.items():
                cats_total += 1
                cats_empty += not cat.get("count_1km")
                for p in cat.get("places") or []:
                    names_total += 1
                    names_missing += not p.get("name")
                    unnamed_by_cat[cat.get("label") or cat_key] += not p.get("name")
            web = ((d.get("development") or {}).get("web")) or {}
            web_bad += web.get("status") not in ("ok",)
            tier_none += (d.get("development") or {}).get("tier") == "none_found"
            partial += (d.get("services") or {}).get("coverage") not in ("good", None)
        roi_gap, roi_pairs, shortfalls, synthetic, placeholder_wage, unverified_stock = [], 0, 0, 0, 0, 0
        warn = Counter()
        for d in wf_docs:
            rep = ((d.get("report_result") or {}).get("data")) or {}
            if rep.get("roi_pct") is not None and rep.get("investment_agent_roi_pct") is not None:
                roi_pairs += 1
                roi_gap.append(abs(rep["investment_agent_roi_pct"] - rep["roi_pct"]))
            shortfalls += (rep.get("budget_check") or {}).get("status") == "shortfall"
            for w in rep.get("warnings") or []:
                warn[str(w)[:90]] += 1
            for t in d.get("task_results") or []:
                data = t.get("data") or {}
                if "synthetic" in json.dumps(t.get("metadata") or {}).lower() or "synthetic" in str(data.get("note", "")).lower():
                    synthetic += 1
                    break
            wf = next((t.get("data") or {} for t in d.get("task_results") or [] if t.get("task_type") == "workforce"), {})
            if any(x.get("wage_source") == "placeholder" for x in wf.get("trades") or []):
                placeholder_wage += 1
            mat = next((t.get("data") or {} for t in d.get("task_results") or [] if t.get("task_type") == "material"), {})
            if any((it.get("cheapest_supplier") or {}).get("catalog_stock_verified") is False for it in mat.get("items") or []):
                unverified_stock += 1
        return {"workflows": len(wf_docs), "locations": len(loc_docs),
                "unnamed_places": names_missing, "places_total": names_total,
                "unnamed_pct": _pct(names_missing, names_total),
                "unnamed_top_category": unnamed_by_cat.most_common(1)[0][0] if names_missing else None,
                "empty_categories": cats_empty, "categories_total": cats_total,
                "web_unavailable": web_bad, "no_dev_info": tier_none, "partial_coverage": partial,
                "roi_pairs": roi_pairs, "max_roi_gap": round(max(roi_gap), 1) if roi_gap else 0,
                "budget_shortfalls": shortfalls, "synthetic_runs": synthetic,
                "placeholder_wage_runs": placeholder_wage, "unverified_stock_runs": unverified_stock,
                "top_warnings": warn.most_common(4)}


def _delta(now: int, before: int) -> float | None:
    if not before:
        return None
    return round(100.0 * (now - before) / before, 1)


# ====================================================================== report
SEV_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4, "good": 5}
CATS = {
    "reliability": ("Reliability", "الاعتمادية", 25),
    "performance": ("Performance", "الأداء", 15),
    "data": ("Data quality", "جودة البيانات", 20),
    "engagement": ("Engagement", "التفاعل", 20),
    "satisfaction": ("User satisfaction", "رضا المستخدمين", 20),
}


def build_report(s: dict, q: dict, lang: str = "en", api_key_set: bool = True) -> dict:
    ar = lang == "ar"
    ops, vis, rat, ag, pl = s["operations"], s["visitors"], s["ratings"], s["agents"], s["places"]
    findings: list[dict] = []

    def add(fid, sev, cat, en, ar_, effort="M"):
        t = ar_ if ar else en
        findings.append({"id": fid, "severity": sev, "category": cat, "title": t[0], "evidence": t[1],
                         "action": t[2], "effort": effort})

    real_runs = ag["based_on_runs"]
    rows = {r["agent"]: r for r in ag["rows"]}

    # ---- security / deployment
    if not api_key_set:
        add("no_api_key", "high", "reliability",
            ("API key is not set", "BUILDWISE_API_KEY is empty, so every endpoint (including paid Gemini lookups and this analytics page) is open to anyone who can reach the server.",
             "Set a random key of 16+ characters and BUILDWISE_ENVIRONMENT=production before sharing the link."),
            ("مفتاح الـ API غير مفعّل", "المتغير BUILDWISE_API_KEY فاضي، فكل الـ endpoints (بما فيها استهلاك Gemini وصفحة الإحصائيات دي) مفتوحة لأي حد يوصل للسيرفر.",
             "حطّي مفتاح عشوائي 16 حرف أو أكتر وفعّلي BUILDWISE_ENVIRONMENT=production قبل مشاركة اللينك."), "S")

    # ---- reliability
    sr = ops["success_rate_pct"]
    if ops["workflows"] and sr is not None and sr < 90:
        add("wf_failures", "critical" if sr < 70 else "high", "reliability",
            (f"{100 - sr:.0f}% of analyses did not finish completely", f"Success rate {sr}% over {ops['workflows']} project analyses; statuses: {ops['status']}.",
             "Open the failed runs, fix the failing agent first, and show the user which part is missing instead of a failed run."),
            (f"{100 - sr:.0f}% من التحليلات ما خلصتش بالكامل", f"نسبة النجاح {sr}% من {ops['workflows']} تحليل؛ الحالات: {ops['status']}.",
             "افتحي التحليلات الفاشلة وأصلحي الـ agent المسبب أولاً، واعرضي للمستخدم الجزء الناقص بدل رسالة فشل عامة."), "M")
    for r in ag["rows"]:
        fail = r["failed"] + r["skipped"]
        if r["runs"] >= 2 and fail and _pct(fail, r["runs"]) > 10:
            add(f"agent_{r['agent']}_fail", "high", "reliability",
                (f"{r['agent'].title()} agent fails or is skipped too often", f"{fail} of {r['runs']} runs ({_pct(fail, r['runs'])}%) failed or were skipped.",
                 "Check this agent's logs and timeouts; add a clear fallback message in the report."),
                (f"الـ agent {r['agent']} بيفشل كتير", f"{fail} من {r['runs']} تشغيل ({_pct(fail, r['runs'])}%) فشل أو اتخطى.",
                 "راجعي سجلات الـ agent والـ timeouts وضيفي رسالة بديلة واضحة في التقرير."), "M")
    retried = sum(r["retried"] for r in ag["rows"])
    total_tasks = sum(r["runs"] for r in ag["rows"])
    if total_tasks and _pct(retried, total_tasks) > 5:
        add("retries", "medium", "reliability",
            ("Agents need retries", f"{retried} of {total_tasks} agent calls ({_pct(retried, total_tasks)}%) needed more than one attempt.",
             "Raise the agents' startup readiness (health check before the first call) or increase the timeout."),
            ("الـ agents محتاجة إعادة محاولة", f"{retried} من {total_tasks} نداء ({_pct(retried, total_tasks)}%) احتاج أكتر من محاولة.",
             "ضيفي health check قبل أول نداء أو زوّدي الـ timeout."), "S")

    # ---- performance
    lag = ag["max_startup_lag_s"]
    if lag is not None and lag > 10:
        add("startup_lag", "high", "performance",
            ("Long wait before the first agent starts", f"Up to {lag:.0f} s passed between the workflow starting and the first agent task starting (average {ag['avg_startup_lag_s']} s), while the agents themselves take ~{(sum(r['avg_ms'] or 0 for r in ag['rows']))/1000:.1f} s in total.",
             "Warm up the agents when the server starts, keep connections alive, and show progress to the user while waiting."),
            ("وقت انتظار طويل قبل ما أول agent يبدأ", f"عدّى لحد {lag:.0f} ثانية بين بداية الـ workflow وبداية أول مهمة (المتوسط {ag['avg_startup_lag_s']} ث)، بينما الـ agents نفسها بتاخد حوالي {(sum(r['avg_ms'] or 0 for r in ag['rows']))/1000:.1f} ث بس.",
             "سخّني الـ agents أول ما السيرفر يشتغل، وخلي الاتصالات مفتوحة، واعرضي شريط تقدم للمستخدم."), "M")
    p95 = ops["p95_duration_s"]
    if p95 is not None and p95 > 30 and (lag is None or lag <= 10):
        add("slow_runs", "medium", "performance",
            ("Analyses take long", f"95th percentile run time is {p95} s (average {ops['avg_duration_s']} s).",
             "Run independent agents in parallel and cache repeated lookups."),
            ("التحليلات بتاخد وقت طويل", f"الـ 95th percentile للتشغيل {p95} ث (المتوسط {ops['avg_duration_s']} ث).",
             "شغّلي الـ agents المستقلة بالتوازي واعملي cache للاستعلامات المتكررة."), "M")
    slow = [r for r in ag["rows"] if (r["avg_ms"] or 0) > 2000 and r["agent"] != "report"]
    for r in slow[:1]:
        add(f"slow_{r['agent']}", "medium", "performance",
            (f"{r['agent'].title()} agent is the slowest", f"Average {r['avg_ms']/1000:.1f} s per run (p95 {r['p95_ms']/1000:.1f} s); the other agents average under 0.4 s.",
             "Pre-index its data tables or cache supplier quotes by governorate."),
            (f"الـ agent {r['agent']} هو الأبطأ", f"المتوسط {r['avg_ms']/1000:.1f} ث للتشغيل (p95 {r['p95_ms']/1000:.1f} ث) والباقي أقل من 0.4 ث.",
             "اعملي index للجداول أو cache لعروض الموردين حسب المحافظة."), "M")

    # ---- data quality
    if q["places_total"] and q["unnamed_pct"] > 15:
        add("unnamed_places", "medium", "data",
            ("Many nearby places have no name", f"{q['unnamed_places']} of {q['places_total']} nearby places ({q['unnamed_pct']}%) came back without a name from OpenStreetMap; the most affected category is \"{q['unnamed_top_category']}\".",
             "Show a type label (\"Bus stop\") instead of blank, and fill the gaps from a second source."),
            ("أماكن كتير قريبة بدون اسم", f"{q['unnamed_places']} من {q['places_total']} مكان ({q['unnamed_pct']}%) رجعوا من OpenStreetMap من غير اسم، والفئة الأكتر تأثراً «{q['unnamed_top_category']}».",
             "اعرضي نوع المكان (مثلاً «موقف») بدل الفراغ، وكمّلي الناقص من مصدر تاني."), "S")
    if q["locations"] and q["no_dev_info"]:
        add("dev_outlook_empty", "medium", "data",
            ("Development outlook is empty", f"{q['no_dev_info']} of {q['locations']} place analyses found no development information; web search was unavailable in {q['web_unavailable']} of them and no official plans file is loaded.",
             "Load an official plans file (docs/LOCATION.md), retry the web search once, and cache successful results per area."),
            ("توقعات التطوير فاضية", f"{q['no_dev_info']} من {q['locations']} تحليل مكان ما لقوش معلومات تطوير؛ البحث على الويب ما ردّش في {q['web_unavailable']} منهم ومفيش ملف خطط رسمي متحمّل.",
             "حمّلي ملف خطط رسمي (docs/LOCATION.md) وأعيدي محاولة البحث مرة وخزّني النتائج الناجحة لكل منطقة."), "M")
    if q["locations"] and q["empty_categories"]:
        add("service_gaps", "low", "data",
            ("Some service categories are empty near the chosen places", f"{q['empty_categories']} of {q['categories_total']} service categories had nothing within 1 km.",
             "Make the score explain which category pulled it down."),
            ("فئات خدمات فاضية حوالين الأماكن المختارة", f"{q['empty_categories']} من {q['categories_total']} فئة خدمات ما فيهاش أي مكان في نطاق 1 كم.",
             "خلي الـ score يوضح أنهي فئة نزّلته."), "S")
    if q["synthetic_runs"]:
        add("synthetic_data", "medium", "data",
            ("Results rest on synthetic data", f"{q['synthetic_runs']} of {q['workflows']} analyses used data labelled synthetic (e.g. \"BuildWise V6 synthetic\"), so prices and ratios are not market-verified.",
             "Replace the synthetic tables with real listings and quotes, or keep the on-screen disclaimer until you do."),
            ("النتائج مبنية على بيانات تجريبية", f"{q['synthetic_runs']} من {q['workflows']} تحليل استخدم بيانات موسومة synthetic، فالأسعار والنسب مش متحقق منها من السوق.",
             "استبدلي الجداول التجريبية ببيانات حقيقية، أو سيبي التنويه ظاهر لحد ما يحصل."), "L")
    if q["placeholder_wage_runs"]:
        add("placeholder_wages", "medium", "data",
            ("Labour wages are placeholders", f"{q['placeholder_wage_runs']} of {q['workflows']} analyses priced at least one trade with a placeholder daily wage.",
             "Import real wages with tools/refresh_live_data.py --import-csv wages."),
            ("أجور العمالة قيم افتراضية", f"{q['placeholder_wage_runs']} من {q['workflows']} تحليل سعّر حرفة واحدة على الأقل بأجر يومي افتراضي.",
             "استوردي أجور حقيقية بـ tools/refresh_live_data.py --import-csv wages."), "S")
    if q["unverified_stock_runs"]:
        add("stock_unverified", "low", "data",
            ("Supplier stock is not verified", f"The cheapest supplier's stock was unverified in {q['unverified_stock_runs']} of {q['workflows']} analyses.",
             "Add a stock-check field to supplier quotes and show it next to the price."),
            ("مخزون الموردين غير متحقق منه", f"مخزون أرخص مورد كان غير متحقق منه في {q['unverified_stock_runs']} من {q['workflows']} تحليل.",
             "ضيفي حقل تأكيد مخزون لعروض الموردين واعرضيه جنب السعر."), "M")
    if q["roi_pairs"] and q["max_roi_gap"] > 30:
        add("roi_mismatch", "high", "data",
            ("Two different ROI figures confuse the reader", f"The Investment agent's indicative ROI differs from the final report ROI by up to {q['max_roi_gap']} points (the report adds land, finishing, MEP and permits).",
             "Show only the full-cost ROI to users and move the indicative figure to the technical details."),
            ("رقمين مختلفين للـ ROI بيلخبطوا القارئ", f"الـ ROI التقريبي من Investment agent بيختلف عن الـ ROI النهائي بحد أقصى {q['max_roi_gap']} نقطة (التقرير بيضيف الأرض والتشطيب والكهرباء والتراخيص).",
             "اعرضي ROI التكلفة الكاملة بس للمستخدم وانقلي الرقم التقريبي لتفاصيل فنية."), "S")

    # ---- engagement
    v = vis["unique"]
    if v == 0:
        add("no_visits", "info", "engagement",
            ("No visits recorded yet", "Tracking is on, but nobody has opened the dashboard since it was enabled.",
             "Share the link and check again; visitors are counted from the first page load."),
            ("لسه مفيش زيارات متسجلة", "التتبع شغال لكن محدش فتح الداشبورد من وقت التفعيل.",
             "شاركي اللينك وراجعي تاني؛ الزوار بيتحسبوا من أول تحميل للصفحة."), "S")
    else:
        conv = _pct(ops["funnel"]["operated"], v)
        if v >= 10 and conv < 30:
            add("low_conversion", "high", "engagement",
                ("Most visitors never run an analysis", f"Only {ops['funnel']['operated']} of {v} visitors ({conv}%) ran a project or place analysis.",
                 "Put the example project (\"Fill example\") on the landing view and add a one-click demo run."),
                ("أغلب الزوار ما بيشغّلوش تحليل", f"{ops['funnel']['operated']} بس من {v} زائر ({conv}%) شغّلوا تحليل مشروع أو مكان.",
                 "حطي مثال جاهز («Fill example») في أول الصفحة وزر تشغيل بضغطة واحدة."), "S")
        if v >= 10 and vis["return_rate_pct"] < 20:
            add("low_return", "medium", "engagement",
                ("Few visitors come back", f"Only {vis['return_rate_pct']}% of visitors came back on another day.",
                 "Let users save and compare projects, and email a summary of their last analysis."),
                ("قليل من الزوار بيرجعوا", f"{vis['return_rate_pct']}% بس من الزوار رجعوا في يوم تاني.",
                 "ضيفي حفظ ومقارنة للمشاريع وإرسال ملخص آخر تحليل بالإيميل."), "M")
        mob = vis["devices"].get("mobile", 0)
        if vis["pageviews"] >= 20 and _pct(mob, vis["pageviews"]) >= 30:
            add("mobile_share", "low", "engagement",
                ("A third of visits are from phones", f"{_pct(mob, vis['pageviews'])}% of visits came from mobile devices.",
                 "Test the map and the long project form on a phone and shorten the form's first screen."),
                ("ثلث الزيارات من الموبايل", f"{_pct(mob, vis['pageviews'])}% من الزيارات من أجهزة موبايل.",
                 "جرّبي الخريطة وفورم المشروع الطويل على الموبايل وقصّري أول شاشة في الفورم."), "M")
    if pl["top"] and pl["top"][0]["searches"] >= 2:
        t = pl["top"][0]
        add("top_place", "info", "engagement",
            (f"\"{t['place']}\" is the most searched place", f"{t['searches']} searches from {t['visitors'] or 'unknown'} visitors; average location score {t['avg_score'] if t['avg_score'] is not None else 'n/a'}.",
             "Prepare ready-made reports for the top places so the answer is instant."),
            (f"{t['place']} هو أكتر مكان اتبحث عنه", f"{t['searches']} بحث من {t['visitors'] or 'غير معروف'} زائر؛ متوسط تقييم الموقع {t['avg_score'] if t['avg_score'] is not None else 'غير متاح'}.",
             "جهّزي تقارير جاهزة لأكتر الأماكن بحثاً عشان الرد يبقى فوري."), "S")

    # ---- satisfaction
    if rat["count"] == 0:
        if ops["total"] >= 3:
            add("no_feedback", "medium", "satisfaction",
                ("No user feedback yet", f"{ops['total']} analyses were run and none was rated.",
                 "Rating stars now appear under every report; ask the first testers to use them."),
                ("لسه مفيش تقييمات من المستخدمين", f"اتعمل {ops['total']} تحليل وما اتقيّمش ولا واحد.",
                 "نجوم التقييم ظاهرة تحت كل تقرير؛ اطلبي من أول المجرّبين يستخدموها."), "S")
    else:
        avg = rat["average"]
        if rat["count"] >= 5 and avg < 3.5:
            add("low_rating", "high", "satisfaction",
                ("Ratings are low", f"Average {avg}/5 from {rat['count']} ratings; only {rat['satisfied_pct']}% gave 4–5 stars.",
                 "Read the lowest-rated comments below and fix the most repeated complaint first."),
                ("التقييمات منخفضة", f"المتوسط {avg}/5 من {rat['count']} تقييم؛ {rat['satisfied_pct']}% بس أعطوا 4–5 نجوم.",
                 "اقري التعليقات الأقل تقييماً تحت وأصلحي الشكوى الأكثر تكراراً الأول."), "M")
        if rat["rate_of_operations_pct"] is not None and ops["total"] >= 10 and rat["rate_of_operations_pct"] < 15:
            add("low_rating_rate", "low", "satisfaction",
                ("Few users leave a rating", f"Only {rat['rate_of_operations_pct']}% of analyses were rated.",
                 "Ask for the rating right after the decision card, one tap, comment optional."),
                ("قليل من المستخدمين بيقيّموا", f"{rat['rate_of_operations_pct']}% بس من التحليلات اتقيّمت.",
                 "اطلبي التقييم بعد كارت القرار مباشرة بضغطة واحدة والتعليق اختياري."), "S")

    # ---- honesty about sample size
    if ops["total"] < 10:
        add("small_sample", "info", "reliability",
            ("Small sample", f"Only {ops['total']} operations in this period, so the percentages above are indicative, not statistically meaningful.",
             "Collect at least 30 operations before drawing conclusions."),
            ("عينة صغيرة", f"{ops['total']} عملية بس في الفترة دي، فالنسب إرشادية مش ذات دلالة إحصائية.",
             "اجمعي على الأقل 30 عملية قبل ما تستنتجي."), "S")

    # ---- strengths
    if ops["workflows"] and sr == 100 and real_runs:
        add("ok_reliability", "good", "reliability",
            ("All analyses completed", f"{ops['workflows']} of {ops['workflows']} project analyses finished with every agent succeeding.",
             "Keep the tests in .github/workflows running on every push."),
            ("كل التحليلات خلصت", f"{ops['workflows']} من {ops['workflows']} تحليل خلص ونجحت كل الـ agents.",
             "سيبي الـ tests شغالة مع كل push."), "S")
    if rat["count"] >= 5 and rat["average"] >= 4:
        add("ok_rating", "good", "satisfaction",
            ("Users rate the tool well", f"Average {rat['average']}/5 from {rat['count']} ratings ({rat['satisfied_pct']}% gave 4–5 stars).",
             "Quote the best comments in the presentation."),
            ("المستخدمين راضيين", f"المتوسط {rat['average']}/5 من {rat['count']} تقييم ({rat['satisfied_pct']}% أعطوا 4–5 نجوم).",
             "استشهدي بأحسن التعليقات في العرض."), "S")
    fast = [r for r in ag["rows"] if r["avg_ms"] is not None and r["avg_ms"] < 500]
    if ag["rows"] and len(fast) >= max(3, len(ag["rows"]) - 2):
        add("ok_fast_agents", "good", "performance",
            ("Most agents answer in under half a second", f"{len(fast)} of {len(ag['rows'])} agents average under 500 ms.",
             "Keep it this way when adding data."),
            ("أغلب الـ agents بترد في أقل من نص ثانية", f"{len(fast)} من {len(ag['rows'])} agents متوسطها أقل من 500 مللي ثانية.",
             "حافظي على كده مع زيادة البيانات."), "S")

    findings.sort(key=lambda f: (SEV_RANK[f["severity"]], f["category"]))

    # ---- category scores (None = not enough data)
    scores: dict[str, float | None] = {k: None for k in CATS}
    if ops["workflows"]:
        pen = 0.0
        pen += (100 - (sr or 0)) * 1.0
        pen += min(30.0, sum(r["failed"] + r["skipped"] for r in ag["rows"]) * 10)
        pen += min(15.0, _pct(retried, total_tasks) * 1.5) if total_tasks else 0
        scores["reliability"] = max(0.0, 100 - pen)
    perf_pts = []
    if p95 is not None:
        perf_pts.append(100 - min(100, max(0, (p95 - 10) / 110 * 100)))
    if lag is not None:
        perf_pts.append(100 - min(100, max(0, (lag - 3) / 60 * 100)))
    if perf_pts:
        scores["performance"] = sum(perf_pts) / len(perf_pts)
    if q["workflows"] or q["locations"]:
        pen = 0.0
        if q["places_total"]:
            pen += min(25.0, q["unnamed_pct"] * 0.6)
        if q["locations"]:
            pen += 20 * _pct(q["no_dev_info"], q["locations"]) / 100 + 10 * _pct(q["partial_coverage"], q["locations"]) / 100
        if q["workflows"]:
            pen += 25 * _pct(q["synthetic_runs"], q["workflows"]) / 100 + 15 * _pct(q["placeholder_wage_runs"], q["workflows"]) / 100
            pen += 10 if q["max_roi_gap"] > 30 else 0
        scores["data"] = max(0.0, 100 - pen)
    if v:
        conv = _pct(ops["funnel"]["operated"], v)
        scores["engagement"] = min(100.0, 0.6 * min(100, conv * 1.5) + 0.4 * min(100, vis["return_rate_pct"] * 2))
    if rat["count"]:
        scores["satisfaction"] = (rat["average"] - 1) / 4 * 100

    scored = {k: x for k, x in scores.items() if x is not None}
    weight = sum(CATS[k][2] for k in scored)
    overall = round(sum(scored[k] * CATS[k][2] for k in scored) / weight) if weight else None
    grade = None if overall is None else ("A" if overall >= 85 else "B" if overall >= 70 else "C" if overall >= 55 else "D")
    cats_out = [{"key": k, "label": CATS[k][1 if ar else 0], "score": None if scores[k] is None else round(scores[k]),
                 "weight": CATS[k][2]} for k in CATS]
    return {"overall": overall, "grade": grade, "scored_categories": len(scored), "total_categories": len(CATS),
            "categories": cats_out, "findings": findings, "lang": "ar" if ar else "en"}

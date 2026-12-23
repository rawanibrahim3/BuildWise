"""Fill the analytics tables with clearly-flagged DEMO rows so the Insights section can be shown with data
before real visitors exist.

    python tools/seed_demo_analytics.py                 # add demo rows to buildwise.db (idempotent: clears old demo rows first)
    python tools/seed_demo_analytics.py --clear         # remove every demo row
    python tools/seed_demo_analytics.py --db other.db   # another database file

Every row gets is_demo=1. The dashboard shows a banner while demo rows are included and has a switch to hide them.
These numbers are invented. Do not present them as real usage.
"""
import argparse
import random
import sqlite3
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.analytics import AnalyticsStore  # noqa: E402
from app.storage import WorkflowStore  # noqa: E402

PLACES = [  # name, lat, lng, weight, typical location score
    ("التجمع الخامس", 30.0074, 31.4913, 20, 84), ("مدينتي", 30.0897, 31.6378, 16, 83),
    ("الشيخ زايد", 30.0131, 30.9795, 14, 81), ("العاصمة الإدارية", 30.0200, 31.7600, 13, 72),
    ("الجونة", 27.3989, 33.6742, 9, 78), ("6 أكتوبر", 29.9285, 30.9188, 9, 76),
    ("العلمين الجديدة", 30.8300, 28.9500, 7, 69), ("الرحاب", 30.0626, 31.4897, 6, 85),
    ("الغردقة", 27.2579, 33.8116, 4, 74), ("أسيوط", 27.1809, 31.1837, 3, 58),
    ("دمنهور", 31.0409, 30.4700, 3, 61), ("الإسكندرية", 31.2001, 29.9187, 5, 79),
]
DECISIONS = [("proceed to detailed study", 38), ("review before proceeding", 44), ("not recommended", 10), ("incomplete data", 8)]
GOVS = [("القاهرة", 40), ("الجيزة", 20), ("الإسكندرية", 12), ("البحر الأحمر", 9), ("أسيوط", 6), ("البحيرة", 5), ("مطروح", 8)]
COMMENTS_GOOD = ["Clear report, the budget check was useful.", "التقرير واضح وتحليل المكان ساعدني.", "Nice map and score.",
                 "سريع وسهل الاستخدام.", "The decision card explains everything in one screen."]
COMMENTS_MID = ["Good, but the ROI numbers confused me.", "حلو بس عايز أحفظ المشاريع وأقارنهم.",
                "Some nearby places had no names.", "التحليل خد وقت طويل أول مرة."]
COMMENTS_LOW = ["Waited a long time for the first result.", "ما لقيتش معلومات تطوير للمنطقة."]


def weighted(rng, items):
    total = sum(w for _, w in items)
    r = rng.uniform(0, total)
    for item, w in items:
        r -= w
        if r <= 0:
            return item
    return items[-1][0]


def clear(path: str) -> None:
    con = sqlite3.connect(path)
    with con:
        for t in ("visits", "operations", "searches", "ratings"):
            con.execute(f"DELETE FROM {t} WHERE is_demo=1")
    con.close()


def seed(path: str, days: int, seed_value: int) -> dict:
    AnalyticsStore(WorkflowStore(path))  # makes sure the tables exist
    clear(path)
    rng = random.Random(seed_value)
    now = datetime.now(timezone.utc)
    visitors = [uuid.uuid4().hex[:20] for _ in range(150)]
    operators = rng.sample(visitors, 44)
    con = sqlite3.connect(path)
    counts = dict(visits=0, operations=0, searches=0, ratings=0)
    with con:
        for d in range(days):
            day = now - timedelta(days=days - 1 - d)
            growth = 0.5 + 1.1 * d / max(1, days - 1)          # usage grows over the period
            weekend = 0.6 if day.weekday() in (4, 5) else 1.0   # Fri/Sat quieter in Egypt
            n_visits = max(1, int(rng.gauss(14 * growth * weekend, 3)))
            pool = visitors[: int(40 + 110 * d / max(1, days - 1))]
            for _ in range(n_visits):
                vid = rng.choice(pool)
                ts = day.replace(hour=rng.choice([9, 10, 11, 12, 13, 14, 15, 16, 19, 20, 21]),
                                 minute=rng.randrange(60), second=rng.randrange(60))
                con.execute("INSERT INTO visits (visitor_id, session_id, path, device, created_at, is_demo) VALUES (?,?,?,?,?,1)",
                            (vid, f"{vid[:8]}{ts:%m%d}", "/dashboard/", rng.choices(["desktop", "mobile", "tablet"], [58, 36, 6])[0], ts.isoformat()))
                counts["visits"] += 1
                if rng.random() < 0.55:  # a search
                    name, lat, lng, _w, score = weighted(rng, [(p, p[3]) for p in PLACES])
                    kind = "analysis" if rng.random() < 0.42 else "address"
                    con.execute("""INSERT INTO searches (visitor_id, kind, query, place, lat, lng, results, score, created_at, is_demo)
                        VALUES (?,?,?,?,?,?,?,?,?,1)""",
                                (vid, kind, name, name, lat + rng.uniform(-.01, .01), lng + rng.uniform(-.01, .01),
                                 rng.randint(1, 5), round(score + rng.uniform(-4, 4), 1) if kind == "analysis" else None, ts.isoformat()))
                    counts["searches"] += 1
                if vid in operators and rng.random() < 0.5:  # an operation
                    kind = "workflow" if rng.random() < 0.55 else "location"
                    status = rng.choices(["completed", "partially_completed", "failed"], [88, 9, 3])[0] if kind == "workflow" else "completed"
                    dur = rng.gauss(9000, 3500) if kind == "workflow" else None
                    ref = uuid.uuid4().hex
                    con.execute("""INSERT INTO operations (visitor_id, kind, ref_id, status, duration_ms, decision, risk_level, place, governorate, created_at, is_demo)
                        VALUES (?,?,?,?,?,?,?,?,?,?,1)""",
                                (vid, kind, ref, status, max(2500, dur) if dur else None,
                                 weighted(rng, DECISIONS) if kind == "workflow" and status != "failed" else None,
                                 rng.choice(["low", "medium", "medium", "high"]) if kind == "workflow" else None,
                                 rng.choice(PLACES)[0], weighted(rng, GOVS) if kind == "workflow" else None, ts.isoformat()))
                    counts["operations"] += 1
                    if rng.random() < 0.42:
                        stars = rng.choices([1, 2, 3, 4, 5], [3, 5, 14, 38, 40])[0]
                        comment = (rng.choice(COMMENTS_GOOD) if stars >= 4 else rng.choice(COMMENTS_MID) if stars == 3
                                   else rng.choice(COMMENTS_LOW)) if rng.random() < 0.55 else None
                        con.execute("""INSERT OR IGNORE INTO ratings (visitor_id, target_type, target_id, stars, comment, created_at, is_demo)
                            VALUES (?,?,?,?,?,?,1)""", (vid, kind, ref, stars, comment, ts.isoformat()))
                        counts["ratings"] += 1
    con.close()
    return counts


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--db", default=str(Path(__file__).resolve().parents[1] / "buildwise.db"))
    ap.add_argument("--clear", action="store_true", help="remove all demo rows and stop")
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    if a.clear:
        AnalyticsStore(WorkflowStore(a.db))
        clear(a.db)
        print("Demo rows removed.")
    else:
        print("Demo rows added:", seed(a.db, a.days, a.seed))

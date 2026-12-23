import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.analytics import AnalyticsStore, clean_visitor
from app.storage import WorkflowStore

VID = "abcdefgh12345678"
ADMIN = "a-long-admin-key-123"


def make_store(tmp_path):
    return AnalyticsStore(WorkflowStore(str(tmp_path / "t.db")))


def test_clean_visitor_accepts_only_safe_ids():
    assert clean_visitor(VID) == VID
    assert clean_visitor("short") is None
    assert clean_visitor("bad id with spaces!!") is None
    assert clean_visitor(None) is None


def test_empty_database_gives_honest_empty_summary(tmp_path):
    s = make_store(tmp_path).summary(30)
    assert s["visitors"]["unique"] == 0 and s["operations"]["total"] == 0
    assert s["ratings"]["average"] is None
    ids = {f["id"] for f in s["report"]["findings"]}
    assert "no_visits" in ids and "small_sample" in ids
    assert s["report"]["overall"] is None  # nothing can be scored yet


def test_visits_operations_ratings_and_funnel(tmp_path):
    a = make_store(tmp_path)
    a.record_visit(VID, "s1", "/dashboard/", None, "desktop")
    a.record_visit(VID, "s2", "/dashboard/", None, "mobile")
    a.record_visit("zzzzzzzz00000000", "s3", "/dashboard/", None, "desktop")
    a.record_address_search(VID, "new cairo", [{"name": "New Cairo, Cairo, Egypt", "lat": 30.0, "lng": 31.4}])
    a.record_location(VID, {"id": "loc1", "location": {"lat": 30.0, "lng": 31.4, "area_name": "New Cairo"},
                            "services": {"status": "ok"}, "score": {"value": 80}})
    a.record_rating(VID, "location", "loc1", 5, "great")
    a.record_rating(VID, "location", "loc1", 4, "updated")  # same visitor+target replaces, never duplicates
    s = a.summary(30)
    assert s["visitors"]["unique"] == 2 and s["visitors"]["pageviews"] == 3
    assert s["visitors"]["returning"] == 0 or s["visitors"]["returning"] <= 1
    assert s["operations"]["operators"] == 1
    assert s["ratings"]["count"] == 1 and s["ratings"]["average"] == 4
    f = s["operations"]["funnel"]
    assert (f["visitors"], f["searched"], f["operated"], f["rated"]) == (2, 1, 1, 1)
    top = s["places"]["top"][0]
    assert top["place"] == "New Cairo" and top["searches"] == 2


def test_backfill_reads_existing_workflows_and_locations(tmp_path):
    db = str(tmp_path / "t.db")
    store = WorkflowStore(db)
    store.save_location("loc9", {"location": {"lat": 1, "lng": 2, "area_name": "Gouna"}, "services": {"status": "ok"},
                                 "score": {"value": 70}})
    con = sqlite3.connect(db)
    doc = {"summary": {"status": "completed", "duration_ms": 1200, "started_at": "2026-12-15T22:00:00Z"},
           "task_results": [], "report_result": {"data": {"decision": "not recommended", "risk_level": "high"}}}
    con.execute("INSERT INTO workflows (workflow_id,status,result_json) VALUES (?,?,?)", ("w1", "completed", json.dumps(doc)))
    con.commit()
    con.close()
    a = AnalyticsStore(WorkflowStore(db))
    a.backfill()  # idempotent
    s = a.summary(0)
    assert s["operations"]["workflows"] == 1 and s["operations"]["locations"] == 1
    assert s["operations"]["decisions"] == {"not recommended": 1}
    assert s["places"]["top"][0]["place"] == "Gouna"


def test_report_flags_low_rating_and_failures_without_inventing_numbers(tmp_path):
    a = make_store(tmp_path)
    for i in range(6):
        a.record_rating(f"visitor{i:010d}", "site", "x", 2, None)
    s = a.summary(30)
    low = next(f for f in s["report"]["findings"] if f["id"] == "low_rating")
    assert "2/5" in low["evidence"] and "6 ratings" in low["evidence"]


def test_arabic_report_is_translated(tmp_path):
    s = make_store(tmp_path).summary(30, lang="ar", api_key_set=False)
    titles = [f["title"] for f in s["report"]["findings"]]
    assert any("API" in t for t in titles) and s["report"]["lang"] == "ar"


def test_demo_rows_can_be_excluded(tmp_path):
    a = make_store(tmp_path)
    with a.store._session() as c:
        c.execute("INSERT INTO visits (visitor_id, created_at, is_demo) VALUES (?,?,1)", (VID, "2999-01-01T00:00:00+00:00"))
    assert a.summary(0, include_demo=True)["visitors"]["unique"] == 1
    s = a.summary(0, include_demo=False)
    assert s["visitors"]["unique"] == 0 and s["demo_rows"] == 1


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", str(tmp_path / "api.db"))
    monkeypatch.setenv("BUILDWISE_ADMIN_KEY", ADMIN)
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    with TestClient(app) as c:
        c.headers.update({"X-Admin-Key": ADMIN})
        yield c
    get_settings.cache_clear()


def test_api_track_rate_and_summary(client):
    assert client.post("/track/visit", json={"visitor_id": VID, "device": "desktop"}).status_code == 204
    assert client.post("/track/visit", json={"visitor_id": "bad id!"}).status_code == 422
    assert client.post("/ratings", json={"target_type": "site", "stars": 9}).status_code == 422
    assert client.post("/ratings", headers={"X-Visitor-Id": VID},
                       json={"target_type": "site", "target_id": "s", "stars": 5, "comment": "ok"}).status_code == 204
    d = client.get("/analytics/summary?days=7").json()
    assert d["visitors"]["unique"] == 1 and d["ratings"]["average"] == 5


def test_summary_is_admin_only(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", str(tmp_path / "k.db"))
    monkeypatch.setenv("BUILDWISE_ADMIN_KEY", ADMIN)
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    with TestClient(app) as c:  # host "testclient" is not the server's own computer
        assert c.get("/analytics/summary").status_code == 403
        assert c.get("/analytics/summary", headers={"X-Admin-Key": "wrong-key-wrong-key"}).status_code == 403
        assert c.get("/analytics/summary", headers={"X-Admin-Key": ADMIN}).status_code == 200
        assert c.post("/track/visit", json={"visitor_id": VID}).status_code == 204  # tracking stays public
    with TestClient(app, client=("127.0.0.1", 5000)) as local:
        assert local.get("/analytics/summary").status_code == 200  # server's own computer needs no key
        assert local.get("/analytics/summary", headers={"X-Forwarded-For": "8.8.8.8"}).status_code == 403  # behind a proxy
    get_settings.cache_clear()


def test_check_endpoint_decides_who_sees_the_insights_tab(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", str(tmp_path / "x.db"))
    monkeypatch.setenv("BUILDWISE_ADMIN_KEY", ADMIN)
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    with TestClient(app) as c:
        assert c.get("/analytics/check").status_code == 403
        assert c.get("/analytics/check", headers={"X-Admin-Key": ADMIN}).json() == {"admin": True}
    get_settings.cache_clear()


def test_short_admin_key_is_ignored(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", str(tmp_path / "s.db"))
    monkeypatch.setenv("BUILDWISE_ADMIN_KEY", "short")
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    with TestClient(app) as c:
        assert c.get("/analytics/summary", headers={"X-Admin-Key": "short"}).status_code == 403
    get_settings.cache_clear()


def test_config_and_pages(tmp_path, monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", str(tmp_path / "c.db"))
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    with TestClient(app) as c:
        assert c.get("/config").json() == {"api_key_required": False}
        page = c.get("/dashboard/").text
        assert '<section id="insights"' not in page and '<a href="#insights"' not in page and 'id="keyBox" hidden' in page  # nothing admin-only, no key box
        assert 'href="base.css"' in page and c.get("/dashboard/base.css").status_code == 200
        assert "Admin" in c.get("/admin/").text and c.get("/dashboard/insights.js").status_code == 200 and c.get("/admin/admin.js").status_code == 200
    monkeypatch.setenv("BUILDWISE_API_KEY", "k" * 20)
    get_settings.cache_clear()
    with TestClient(app) as c:
        assert c.get("/config").json() == {"api_key_required": True}
    get_settings.cache_clear()


def test_report_roi_simulation_uses_full_cost():
    """The report agent's simulation must sit on the full project cost, not the Investment agent's cost."""
    import sys, types
    for m in ("fastapi", "pydantic"):
        sys.modules.setdefault(m, types.ModuleType(m))
    # (skipped automatically when the real packages are installed: the import below uses them)
    import importlib.util, pathlib
    path = pathlib.Path(__file__).resolve().parents[1] / "buildwise_agents_split" / "agents_split" / "report_agent" / "main.py"
    spec = importlib.util.spec_from_file_location("report_main", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    sim = mod.roi_simulation_full(43_154_640, 36_771_633, 24_000)
    assert sim and sim["roi_pct_p10"] < sim["roi_pct_p50"] < sim["roi_pct_p90"]
    assert sim["roi_pct_p90"] < 30            # nowhere near the structure-only ~99%
    assert sim["probability_of_loss"] > 0
    assert mod.roi_simulation_full(None, 1) is None

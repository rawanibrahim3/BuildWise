import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.location import LocationAnalyzer, haversine_m
from app.models import LocationInput, TaskInput, WorkflowRequest
from app.orchestrator import MainOrchestrator
from app.registry import AgentRegistry
from app.storage import WorkflowStore

LAT, LNG = 30.0075, 31.4913


def overpass_payload():
    def node(i, lat, lng, **tags):
        return {"type": "node", "id": i, "lat": lat, "lon": lng, "tags": tags}
    return {"elements": [
        node(1, LAT + 0.002, LNG, amenity="school", name="Sample School"),
        node(2, LAT, LNG + 0.003, amenity="hospital", name="Sample Hospital"),
        node(3, LAT - 0.002, LNG, highway="bus_stop"),
        node(4, LAT, LNG - 0.002, shop="supermarket", name="Sample Market"),
        {"type": "way", "id": 5, "center": {"lat": LAT + 0.001, "lon": LNG + 0.001},
         "tags": {"amenity": "pharmacy", "name": "Sample Pharmacy"}},
        node(6, LAT, LNG, amenity="bench"),  # not a service we track
    ]}


def make_handler(calls, web_items=None, gemini_payload=None):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        calls.append(url.split("?")[0])
        if "overpass" in url:
            return httpx.Response(200, json=overpass_payload())
        if "/reverse" in url:
            return httpx.Response(200, json={"display_name": "Fifth Settlement, Cairo",
                                             "address": {"suburb": "Fifth Settlement"}})
        if "/search" in url:
            return httpx.Response(200, json=[{"display_name": "New Cairo", "lat": "30.03", "lon": "31.47"}])
        if "generativelanguage" in url:
            return httpx.Response(200, json=gemini_payload or {})
        if "googleapis" in url:
            return httpx.Response(200, json={"items": web_items or []})
        return httpx.Response(404)
    return handler


def make_analyzer(tmp_path, handler, **overrides):
    plans = tmp_path / "plans.json"
    plans.write_text(overrides.pop("plans_json", '{"plans": []}'), encoding="utf-8")
    settings = Settings(database_path=":memory:", development_plans_path=str(plans), **overrides)
    analyzer = LocationAnalyzer(settings, httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    analyzer._nominatim_last = -1e9  # skip the one-second wait in tests
    return analyzer


def test_haversine_is_roughly_right():
    assert haversine_m(30.0, 31.0, 30.0, 31.0) == 0
    assert 110_000 < haversine_m(30.0, 31.0, 31.0, 31.0) < 112_000


@pytest.mark.asyncio
async def test_analyze_counts_services_and_scores(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    result = await analyzer.analyze(LAT, LNG)
    cats = result["services"]["categories"]
    assert cats["education"]["count_1km"] == 1
    assert cats["health"]["count_3km"] == 2  # hospital + pharmacy
    assert cats["transport"]["nearest_m"] is not None
    assert result["location"]["area_name"] == "Fifth Settlement"
    assert result["development"]["tier"] == "none_found"
    score = result["score"]
    assert score["indicative"] is True and 0 <= score["value"] <= 100
    assert sum(c["weight"] for c in score["components"]) == 100
    assert "not financial advice" in result["disclaimer"]


@pytest.mark.asyncio
async def test_official_plans_are_found_by_distance(tmp_path):
    plans = json.dumps({"plans": [
        {"name": "Near project", "lat": LAT + 0.01, "lng": LNG, "source_name": "Authority",
         "source_url": "https://example.gov.eg/p", "date": "2026-01-01"},
        {"name": "Far project", "lat": LAT + 1.0, "lng": LNG},
        {"name": "Bad coordinates", "lat": "x", "lng": None},
    ]})
    analyzer = make_analyzer(tmp_path, make_handler([]), plans_json=plans)
    result = await analyzer.analyze(LAT, LNG)
    dev = result["development"]
    assert dev["tier"] == "official"
    assert [p["name"] for p in dev["official"]] == ["Near project"]
    assert result["score"]["components"][1]["points"] == 10.0  # within 2 km: full development points


@pytest.mark.asyncio
async def test_missing_plans_file_means_no_official_data(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    analyzer.settings.development_plans_path = str(tmp_path / "missing.json")
    assert analyzer.official_plans(LAT, LNG) == {"available": False, "items": []}


@pytest.mark.asyncio
async def test_web_signals_are_labelled_unverified_and_sanitised(tmp_path):
    items = [
        {"title": "New  mixed-use\nproject", "snippet": "x" * 500, "link": "https://news.example/a"},
        {"title": "Bad link", "snippet": "s", "link": "javascript:alert(1)"},
    ]
    analyzer = make_analyzer(tmp_path, make_handler([], web_items=items),
                             google_cse_api_key="k", google_cse_cx="cx")
    result = await analyzer.analyze(LAT, LNG)
    dev = result["development"]
    assert dev["tier"] == "reported_unverified"
    assert len(dev["web"]["items"]) == 1  # the javascript: link was dropped
    assert dev["web"]["items"][0]["title"] == "New mixed-use project"
    assert len(dev["web"]["items"][0]["snippet"]) == 240
    assert "Google Custom Search" in result["sources"]


@pytest.mark.asyncio
async def test_web_search_not_configured_and_failure_do_not_break_analysis(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    assert (await analyzer.analyze(LAT, LNG))["development"]["web"]["status"] == "not_configured"

    def failing(request):
        if "googleapis" in str(request.url):
            raise httpx.ConnectError("boom with key=SECRET")
        return make_handler([])(request)

    analyzer = make_analyzer(tmp_path, failing, google_cse_api_key="SECRET", google_cse_cx="cx")
    result = await analyzer.analyze(LAT, LNG)
    assert result["development"]["web"]["status"] == "unavailable"
    assert "SECRET" not in json.dumps(result)


@pytest.mark.asyncio
async def test_overpass_failure_gives_no_score_instead_of_a_wrong_one(tmp_path):
    def handler(request):
        if "overpass" in str(request.url):
            return httpx.Response(504)
        return make_handler([])(request)

    result = await make_analyzer(tmp_path, handler).analyze(LAT, LNG)
    assert result["services"]["status"] == "unavailable"
    assert result["score"] is None


@pytest.mark.asyncio
async def test_results_are_cached(tmp_path):
    calls = []
    analyzer = make_analyzer(tmp_path, make_handler(calls))
    await analyzer.analyze(LAT, LNG)
    first = len(calls)
    await analyzer.analyze(LAT + 0.0001, LNG)  # same ~110 m cell
    assert len(calls) == first


def test_location_must_be_inside_egypt():
    with pytest.raises(ValueError):
        LocationInput(lat=48.8, lng=2.3)
    assert LocationInput(lat=LAT, lng=LNG).address is None


@pytest.mark.asyncio
async def test_workflow_passes_location_to_agents(tmp_path):
    seen = {}

    def agent_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        seen[body["task_type"]] = body["context"]
        return httpx.Response(200, json={"task_id": body["task_id"], "status": "success", "data": {"ok": 1}})

    def router(request):
        return agent_handler(request) if "agent.test" in str(request.url) else make_handler([])(request)

    http = httpx.AsyncClient(transport=httpx.MockTransport(router))
    settings = Settings(property_agent_url="http://agent.test/p", report_agent_url="http://agent.test/r",
                        database_path=":memory:", retry_base_delay_seconds=0,
                        development_plans_path=str(tmp_path / "none.json"))
    analyzer = LocationAnalyzer(settings, http)
    analyzer._nominatim_last = -1e9
    orchestrator = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), http,
                                    location_analyzer=analyzer)
    request = WorkflowRequest(tasks=[TaskInput(task_type="property", payload={"x": 1})],
                              location=LocationInput(lat=LAT, lng=LNG))
    result = await orchestrator.run_workflow(request)
    assert result.summary.status == "completed"
    assert seen["property"]["location"]["status"] == "ok"
    assert seen["property"]["location"]["services"]["status"] == "ok"
    assert seen["report"]["location"]["status"] == "ok"


@pytest.mark.asyncio
async def test_workflow_still_runs_when_location_analysis_crashes():
    class Broken:
        async def analyze(self, *a):
            raise RuntimeError("boom")

    def agent_handler(request):
        body = json.loads(request.content)
        return httpx.Response(200, json={"task_id": body["task_id"], "status": "success", "data": {}})

    http = httpx.AsyncClient(transport=httpx.MockTransport(agent_handler))
    settings = Settings(property_agent_url="http://agent.test", database_path=":memory:")
    orchestrator = MainOrchestrator(settings, AgentRegistry(settings), WorkflowStore(":memory:"), http,
                                    location_analyzer=Broken())
    result = await orchestrator.run_workflow(WorkflowRequest(
        tasks=[TaskInput(task_type="property", payload={"x": 1})], include_report=False,
        location=LocationInput(lat=LAT, lng=LNG)))
    assert result.summary.status == "completed"


def test_endpoints_validate_input_and_require_key(monkeypatch, tmp_path):
    monkeypatch.setenv("BUILDWISE_API_KEY", "secret-key")
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", ":memory:")
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    try:
        with TestClient(app) as client:
            assert client.post("/location/analyze", json={"lat": LAT, "lng": LNG}).status_code == 401
            h = {"X-API-Key": "secret-key"}
            assert client.post("/location/analyze", json={"lat": 48.8, "lng": 2.3}, headers=h).status_code == 422
            assert client.get("/location/search?q=ab", headers=h).status_code == 422
    finally:
        get_settings.cache_clear()


def test_score_counts_services_between_1_and_3_km_and_flags_low_coverage():
    def services(c1, c3, nearest, total):
        cat = {"count_1km": c1, "count_3km": c3, "nearest_m": nearest}
        return {"status": "ok", "total_found": total, "coverage": __import__("app.location", fromlist=["x"]).coverage_of(total),
                "categories": {k: dict(cat) for k in ("education", "health", "transport", "retail")}}

    none = {"available": False, "items": []}
    web = {"status": "not_configured", "items": []}
    far = LocationAnalyzer.score(services(0, 12, 1900, 48), none, web)
    nothing = LocationAnalyzer.score(services(0, 0, None, 0), none, web)
    assert far["components"][0]["points"] > 0  # services only between 1 and 3 km still earn points
    assert nothing["components"][0]["points"] == 0
    assert far["coverage"] == "good" and nothing["coverage"] == "poor"
    assert far["components"][2]["points"] > nothing["components"][2]["points"]


def test_coverage_levels():
    from app.location import coverage_of
    assert (coverage_of(0), coverage_of(5), coverage_of(25)) == ("poor", "limited", "good")


@pytest.mark.asyncio
async def test_places_have_coordinates_and_key_places_are_sorted(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    keys = tmp_path / "keys.json"
    keys.write_text(json.dumps({"places": [
        {"name": "Far", "lat": LAT + 1, "lng": LNG},
        {"name": "Near", "lat": LAT + 0.1, "lng": LNG},
        {"name": "Broken", "lat": "x"},
    ]}), encoding="utf-8")
    analyzer.settings.key_places_path = str(keys)
    result = await analyzer.analyze(LAT, LNG)
    place = result["services"]["categories"]["education"]["places"][0]
    assert place["name"] == "Sample School" and "lat" in place and "lng" in place
    assert [k["name"] for k in result["key_places"]] == ["Near", "Far"]
    assert result["id"]


def test_key_places_missing_file_gives_empty_list(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    analyzer.settings.key_places_path = str(tmp_path / "nope.json")
    assert analyzer.key_places(LAT, LNG) == []


def test_store_saves_and_lists_locations():
    from app.storage import WorkflowStore
    store = WorkflowStore(":memory:")
    for i, value in enumerate((40, 70)):
        store.save_location(f"id{i}", {"location": {"lat": 30.0, "lng": 31.0, "area_name": f"Area {i}"},
                                       "score": {"value": value, "band": "moderate"},
                                       "services": {"coverage": "good"}})
    rows = store.list_locations()
    assert [r["id"] for r in rows] == ["id1", "id0"]  # newest first
    assert rows[0]["score"] == 70 and rows[0]["area_name"] == "Area 1"
    assert store.get_location("id0")["score"]["value"] == 40
    assert store.get_location("missing") is None


def test_history_endpoints(monkeypatch):
    monkeypatch.setenv("BUILDWISE_DATABASE_PATH", ":memory:")
    monkeypatch.delenv("BUILDWISE_API_KEY", raising=False)
    from app.config import get_settings
    get_settings.cache_clear()
    from app.main import app
    fake = {"id": "abc123", "location": {"lat": LAT, "lng": LNG, "area_name": "Test"},
            "score": {"value": 55, "band": "moderate"}, "services": {"coverage": "limited"}}
    try:
        with TestClient(app) as client:
            async def fake_analyze(*args):
                return fake
            monkeypatch.setattr(app.state.location, "analyze", fake_analyze)
            assert client.post("/location/analyze", json={"lat": LAT, "lng": LNG}).status_code == 200
            rows = client.get("/location/history").json()
            assert rows[0]["id"] == "abc123" and rows[0]["score"] == 55
            assert client.get("/location/history/abc123").json()["location"]["area_name"] == "Test"
            assert client.get("/location/history/nope").status_code == 404
    finally:
        get_settings.cache_clear()


GEMINI_OK = {"candidates": [{"content": {"parts": [{"text": "- East monorail extension (planned, 2026)\n- New hospital (announced 2025)"}]},
                             "groundingMetadata": {"groundingChunks": [
                                 {"web": {"uri": "https://news.example/a", "title": "news.example"}},
                                 {"web": {"uri": "javascript:alert(1)", "title": "bad"}},
                                 {"web": {"uri": "https://news.example/a", "title": "dup"}}]}}]}


@pytest.mark.asyncio
async def test_gemini_signals_are_unverified_with_sources(tmp_path):
    calls = []
    analyzer = make_analyzer(tmp_path, make_handler(calls, gemini_payload=GEMINI_OK), gemini_api_key="g-key")
    result = await analyzer.analyze(LAT, LNG)
    web = result["development"]["web"]
    assert result["development"]["tier"] == "reported_unverified"
    assert web["provider"] == "gemini" and "monorail" in web["summary"]
    assert [i["url"] for i in web["items"]] == ["https://news.example/a"]  # bad and duplicate links dropped
    assert "Google Search via Gemini" in result["sources"]
    await analyzer.analyze(LAT, LNG)  # cached: no second Gemini call
    assert sum("generativelanguage" in c for c in calls) == 1


@pytest.mark.asyncio
async def test_gemini_none_found_and_failure(tmp_path):
    none_payload = {"candidates": [{"content": {"parts": [{"text": "NONE FOUND"}]}}]}
    analyzer = make_analyzer(tmp_path, make_handler([], gemini_payload=none_payload), gemini_api_key="g-key")
    result = await analyzer.analyze(LAT, LNG)
    assert result["development"]["tier"] == "none_found"

    def failing(request):
        if "generativelanguage" in str(request.url):
            raise httpx.ConnectError("boom key=SECRETKEY")
        return make_handler([])(request)

    analyzer = make_analyzer(tmp_path, failing, gemini_api_key="SECRETKEY")
    result = await analyzer.analyze(LAT, LNG)
    assert result["development"]["web"]["status"] == "unavailable"
    assert "SECRETKEY" not in json.dumps(result)


@pytest.mark.asyncio
async def test_extra_places_from_team_file_are_counted(tmp_path):
    analyzer = make_analyzer(tmp_path, make_handler([]))
    extra = tmp_path / "extra.json"
    extra.write_text(json.dumps({"places": [
        {"name": "Local bus terminal", "category": "transport", "lat": LAT + 0.003, "lng": LNG},
        {"name": "Too far", "category": "transport", "lat": LAT + 1, "lng": LNG},
        {"name": "Bad category", "category": "nope", "lat": LAT, "lng": LNG},
        {"name": "Broken", "category": "retail"},
    ]}), encoding="utf-8")
    analyzer.settings.extra_places_path = str(extra)
    result = await analyzer.analyze(LAT, LNG)
    names = [p["name"] for p in result["services"]["categories"]["transport"]["places"]]
    assert "Local bus terminal" in names and "Too far" not in names


@pytest.mark.asyncio
async def test_platform_and_stop_position_of_one_stop_count_once(tmp_path):
    def handler(request):
        if "overpass" in str(request.url):
            return httpx.Response(200, json={"elements": [
                {"type": "node", "id": 1, "lat": LAT + 0.004, "lon": LNG, "tags": {"public_transport": "platform"}},
                {"type": "node", "id": 2, "lat": LAT + 0.00402, "lon": LNG, "tags": {"public_transport": "stop_position"}},
                {"type": "node", "id": 3, "lat": LAT - 0.004, "lon": LNG, "tags": {"amenity": "taxi"}},
            ]})
        return make_handler([])(request)

    result = await make_analyzer(tmp_path, handler).analyze(LAT, LNG)
    assert result["services"]["categories"]["transport"]["count_3km"] == 2  # one stop + one taxi rank


@pytest.mark.asyncio
async def test_address_search_falls_back_to_photon_when_nominatim_refuses(tmp_path):
    def handler(request):
        url = str(request.url)
        if "nominatim" in url:
            return httpx.Response(403)
        if "photon" in url:
            return httpx.Response(200, json={"features": [{"geometry": {"coordinates": [31.23, 30.04]},
                                                           "properties": {"name": "Tahrir Square", "city": "Cairo"}}]})
        return httpx.Response(404)

    analyzer = make_analyzer(tmp_path, handler)
    results = await analyzer.search("Tahrir")
    assert results and results[0]["lat"] == 30.04 and results[0]["lng"] == 31.23


@pytest.mark.asyncio
async def test_address_search_error_names_the_reason_when_everything_fails(tmp_path):
    from app.location import LocationSearchError
    analyzer = make_analyzer(tmp_path, lambda request: httpx.Response(403))
    with pytest.raises(LocationSearchError) as err:
        await analyzer.search("Tahrir")
    assert "HTTP 403" in str(err.value)

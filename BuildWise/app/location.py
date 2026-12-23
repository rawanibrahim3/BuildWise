"""Location analysis: nearby services, development signals and an indicative score.

Data sources (all optional, all fail safely):
  * OpenStreetMap Nominatim  - address search and reverse lookup
  * OpenStreetMap Overpass   - services around the chosen point
  * data/development_plans.json - plans the team has verified (tier "official")
  * Google Custom Search API - web mentions of planned projects (tier "reported_unverified")

The score is an INDICATIVE estimate. The Investment agent owns the real return assessment.
"""
import asyncio
import json
import logging
import math
import time
from datetime import datetime, timezone
from uuid import uuid4
from typing import Any
from urllib.parse import urlparse

import httpx

from app.config import Settings

logger = logging.getLogger("buildwise.location")

RADIUS_M = 3000
MAX_PLACES_PER_CATEGORY = 15
# Public Overpass servers are busy and sometimes refuse or time out. Try the configured one first, then these.
OVERPASS_FALLBACKS = ["https://overpass.private.coffee/api/interpreter",
                      "https://overpass.kumi.systems/api/interpreter",
                      "https://overpass.openstreetmap.fr/api/interpreter",
                      "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
OVERPASS_CLIENT_TIMEOUT = 45.0  # must be longer than the query's own [timeout:] below
DEVELOPMENT_RADIUS_KM = 5.0

# category -> (overpass selectors, share of the services score, count target within 1 km)
CATEGORIES: dict[str, dict[str, Any]] = {
    "education": {"label": "Schools and education", "share": 0.20, "target": 3,
                  "selectors": ['["amenity"~"^(school|kindergarten|university|college)$"]']},
    "health": {"label": "Healthcare", "share": 0.25, "target": 1,
               "selectors": ['["amenity"~"^(hospital|clinic|doctors|pharmacy)$"]']},
    "transport": {"label": "Transport", "share": 0.30, "target": 2,
                  "selectors": ['["railway"~"^(station|halt|subway_entrance|tram_stop)$"]',
                                '["highway"="bus_stop"]',
                                '["amenity"~"^(bus_station|taxi|ferry_terminal)$"]',
                                '["public_transport"~"^(station|platform|stop_position)$"]']},
    "retail": {"label": "Shops and services", "share": 0.25, "target": 5,
               "selectors": ['["shop"~"^(supermarket|mall|convenience|department_store)$"]',
                             '["amenity"~"^(marketplace|bank)$"]']},
}

WEIGHTS = {"services": 80, "development": 10, "data": 10}

DISCLAIMER = ("Indicative estimate from public map data and web mentions. "
              "It is not financial advice. The Investment agent makes the final return assessment.")


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _category_of(tags: dict[str, str]) -> str | None:
    amenity, shop = tags.get("amenity"), tags.get("shop")
    if amenity in ("school", "kindergarten", "university", "college"):
        return "education"
    if amenity in ("hospital", "clinic", "doctors", "pharmacy"):
        return "health"
    if tags.get("railway") in ("station", "halt", "subway_entrance", "tram_stop") \
            or tags.get("highway") == "bus_stop" or amenity in ("bus_station", "taxi", "ferry_terminal") \
            or tags.get("public_transport") in ("station", "platform", "stop_position"):
        return "transport"
    if shop in ("supermarket", "mall", "convenience", "department_store") \
            or amenity in ("marketplace", "bank"):
        return "retail"
    return None


def coverage_of(total_found: int) -> str:
    """How complete the map data looks. Few results often means "not mapped", not "nothing there"."""
    return "good" if total_found >= 25 else "limited" if total_found >= 5 else "poor"


def _clean_text(value: Any, limit: int) -> str:
    """Web and map text is untrusted: keep plain, short, single-line text."""
    text = " ".join(str(value or "").split())
    return text[:limit]


def _safe_url(value: Any) -> str | None:
    url = str(value or "").strip()
    parsed = urlparse(url)
    return url if parsed.scheme in ("http", "https") and parsed.netloc else None


class LocationSearchError(Exception):
    """Every address-search service failed; the message says why (status code or error type)."""


def _describe_error(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"HTTP {exc.response.status_code}"
    return type(exc).__name__


class LocationAnalyzer:
    def __init__(self, settings: Settings, http_client: httpx.AsyncClient):
        self.settings = settings
        self.http = http_client
        self._cache: dict[tuple, tuple[float, Any]] = {}
        self._nominatim_lock = asyncio.Lock()
        self._nominatim_last = 0.0

    # ---------- small helpers ----------
    @property
    def _headers(self) -> dict[str, str]:
        return {"User-Agent": f"BuildWise/1.0 ({self.settings.location_contact})",
                "Accept-Language": "ar,en"}

    def _cache_get(self, key: tuple):
        hit = self._cache.get(key)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        self._cache.pop(key, None)
        return None

    def _cache_put(self, key: tuple, value: Any) -> None:
        if len(self._cache) >= 500:
            self._cache.pop(next(iter(self._cache)))
        self._cache[key] = (time.monotonic() + self.settings.location_cache_ttl_seconds, value)

    async def _nominatim_get(self, path: str, params: dict) -> Any:
        # Nominatim's usage policy allows at most one request per second.
        async with self._nominatim_lock:
            wait = 1.05 - (time.monotonic() - self._nominatim_last)
            if wait > 0:
                await asyncio.sleep(wait)
            try:
                response = await self.http.get(
                    f"{self.settings.nominatim_url}{path}", params=params, headers=self._headers,
                    timeout=self.settings.location_timeout_seconds)
                if response.status_code in (429, 503):  # busy: wait a little and try once more
                    await asyncio.sleep(2.0)
                    response = await self.http.get(
                        f"{self.settings.nominatim_url}{path}", params=params, headers=self._headers,
                        timeout=self.settings.location_timeout_seconds)
            finally:
                self._nominatim_last = time.monotonic()
        response.raise_for_status()
        return response.json()

    # ---------- address search ----------
    async def search(self, query: str) -> list[dict[str, Any]]:
        key = ("search", query.strip().lower())
        cached = self._cache_get(key)
        if cached is not None:
            return cached
        problems: list[str] = []
        results: list[dict[str, Any]] | None = None
        try:
            data = await self._nominatim_get("/search", {
                "q": query, "format": "jsonv2", "limit": 5, "countrycodes": "eg"})
            results = self._parse_nominatim(data)
        except Exception as exc:
            problems.append(f"nominatim: {_describe_error(exc)}")
            logger.warning("Nominatim search failed (%s); trying the backup service", problems[-1])
        if not results:
            # Backup geocoder (Photon, also OpenStreetMap data) when Nominatim fails OR finds nothing.
            try:
                results = await self._photon_search(query)
            except Exception as exc:
                problems.append(f"photon: {_describe_error(exc)}")
                logger.warning("Photon search failed: %s", problems[-1])
        if results is None:
            raise LocationSearchError("; ".join(problems) or "no response")
        self._cache_put(key, results)
        return results

    @staticmethod
    def _parse_nominatim(data: Any) -> list[dict[str, Any]]:
        results = []
        for item in data if isinstance(data, list) else []:
            try:
                results.append({"name": _clean_text(item.get("display_name"), 200),
                                "lat": float(item["lat"]), "lng": float(item["lon"])})
            except (KeyError, TypeError, ValueError):
                continue
        return results

    async def _photon_search(self, query: str) -> list[dict[str, Any]]:
        response = await self.http.get(
            f"{self.settings.photon_url}/api/", headers=self._headers,
            params={"q": query, "limit": 5, "bbox": "24.6,21.9,37.0,31.8"},  # bounding box of Egypt
            timeout=self.settings.location_timeout_seconds)
        response.raise_for_status()
        results = []
        for feature in (response.json().get("features") or []):
            try:
                lng, lat = feature["geometry"]["coordinates"][:2]
                props = feature.get("properties") or {}
                parts = [props.get(k) for k in ("name", "street", "district", "city", "state", "country")]
                name = ", ".join(dict.fromkeys(str(x) for x in parts if x))
                results.append({"name": _clean_text(name, 200), "lat": float(lat), "lng": float(lng)})
            except (KeyError, TypeError, ValueError):
                continue
        return results

    async def reverse(self, lat: float, lng: float) -> dict[str, str | None]:
        """Human-readable area name for a point; empty values if the lookup fails."""
        key = ("reverse", round(lat, 3), round(lng, 3))
        cached = self._cache_get(key)
        if cached is not None:
            return cached
        try:
            data = await self._nominatim_get("/reverse", {
                "lat": lat, "lon": lng, "format": "jsonv2", "zoom": 14, "addressdetails": 1})
            address = data.get("address", {}) if isinstance(data, dict) else {}
            area = (address.get("suburb") or address.get("neighbourhood") or address.get("city_district")
                    or address.get("town") or address.get("city") or address.get("state"))
            result = {"area_name": _clean_text(area, 100) or None,
                      "address": _clean_text(data.get("display_name"), 200) or None}
        except Exception as exc:
            logger.warning("Reverse geocoding failed: %s", type(exc).__name__)
            return {"area_name": None, "address": None}
        self._cache_put(key, result)
        return result

    # ---------- nearby services (Overpass) ----------
    async def nearby_services(self, lat: float, lng: float) -> dict[str, Any]:
        key = ("services", round(lat, 3), round(lng, 3))
        cached = self._cache_get(key)
        if cached is not None:
            return cached
        parts = "".join(f"nw(around:{RADIUS_M},{lat},{lng}){sel};"
                        for cat in CATEGORIES.values() for sel in cat["selectors"])
        query = f"[out:json][timeout:30];({parts});out center tags 600;"
        elements = None
        problems: list[str] = []
        for attempt in range(2):  # two rounds over all servers: they are often only briefly busy
            if attempt:
                await asyncio.sleep(3.0)
            for url in [self.settings.overpass_url, *OVERPASS_FALLBACKS]:
                host = urlparse(url).netloc
                try:
                    response = await self.http.post(
                        url, data={"data": query}, headers=self._headers,
                        timeout=max(self.settings.location_timeout_seconds, OVERPASS_CLIENT_TIMEOUT))
                    response.raise_for_status()
                    elements = response.json().get("elements", [])
                    break
                except httpx.HTTPStatusError as exc:
                    problem = f"{host}: HTTP {exc.response.status_code}"
                except Exception as exc:
                    problem = f"{host}: {type(exc).__name__}"
                problems.append(problem)
                logger.warning("Overpass server failed: %s", problem)
            if elements is not None:
                break
        if elements is None:
            return {"status": "unavailable", "radius_m": RADIUS_M, "categories": {},
                    "message": "The map data service did not respond. Try again in a minute.",
                    "details": "; ".join(problems[-4:])}

        found: dict[str, list[dict[str, Any]]] = {key_: [] for key_ in CATEGORIES}
        for element in elements:
            tags = element.get("tags") or {}
            category = _category_of(tags)
            point = element if "lat" in element else element.get("center") or {}
            if not category or "lat" not in point or "lon" not in point:
                continue
            distance = haversine_m(lat, lng, point["lat"], point["lon"])
            found[category].append({"name": _clean_text(tags.get("name:en") or tags.get("name"), 80) or None,
                                    "distance_m": round(distance),
                                    "lat": round(point["lat"], 5), "lng": round(point["lon"], 5)})
        for extra in self._extra_places(lat, lng):
            found[extra["category"]].append(extra["item"])
        categories = {}
        for name, items in found.items():
            items.sort(key=lambda item: item["distance_m"])
            if name == "transport":
                items = self._merge_close(items)
                found[name] = items
            categories[name] = {
                "label": CATEGORIES[name]["label"],
                "count_1km": sum(item["distance_m"] <= 1000 for item in items),
                "count_3km": len(items),
                "nearest_m": items[0]["distance_m"] if items else None,
                "nearest": items[:5],
                "places": items[:MAX_PLACES_PER_CATEGORY],  # for map markers
            }
        total = sum(len(v) for v in found.values())
        result = {"status": "ok", "radius_m": RADIUS_M, "categories": categories,
                  "total_found": total, "coverage": coverage_of(total)}
        self._cache_put(key, result)
        return result

    @staticmethod
    def _merge_close(items: list[dict[str, Any]], meters: float = 60.0) -> list[dict[str, Any]]:
        """One bus stop is often mapped as a platform AND a stop position: count it once."""
        kept: list[dict[str, Any]] = []
        for item in items:  # items are sorted by distance, so the closest copy is kept
            if not any(haversine_m(item["lat"], item["lng"], k["lat"], k["lng"]) < meters for k in kept):
                kept.append(item)
        return kept

    def _extra_places(self, lat: float, lng: float) -> list[dict[str, Any]]:
        """Places the team added by hand (data/extra_places.json) for things OpenStreetMap is missing."""
        try:
            places = json.loads(self.settings.resolved_extra_places_path.read_text(encoding="utf-8")).get("places", [])
        except (OSError, ValueError, AttributeError):
            return []
        result = []
        for place in places if isinstance(places, list) else []:
            try:
                category = place["category"]
                p_lat, p_lng = float(place["lat"]), float(place["lng"])
            except (KeyError, TypeError, ValueError):
                continue
            distance = haversine_m(lat, lng, p_lat, p_lng)
            if category in CATEGORIES and distance <= RADIUS_M:
                result.append({"category": category, "item": {
                    "name": _clean_text(place.get("name"), 80) or None, "distance_m": round(distance),
                    "lat": round(p_lat, 5), "lng": round(p_lng, 5), "source": "team"}})
        return result

    # ---------- development signals ----------
    def official_plans(self, lat: float, lng: float) -> dict[str, Any]:
        """Plans from the team's curated file. Missing or broken file means no official data."""
        path = self.settings.resolved_development_plans_path
        try:
            plans = json.loads(path.read_text(encoding="utf-8")).get("plans", [])
        except FileNotFoundError:
            return {"available": False, "items": []}
        except (OSError, ValueError, AttributeError):
            logger.warning("Could not read the development plans file.")
            return {"available": False, "items": []}
        items = []
        for plan in plans if isinstance(plans, list) else []:
            try:
                distance_km = haversine_m(lat, lng, float(plan["lat"]), float(plan["lng"])) / 1000
            except (KeyError, TypeError, ValueError):
                continue
            if distance_km > DEVELOPMENT_RADIUS_KM:
                continue
            items.append({
                "name": _clean_text(plan.get("name"), 120),
                "type": _clean_text(plan.get("type"), 40) or None,
                "status": _clean_text(plan.get("status"), 40) or None,
                "distance_km": round(distance_km, 1),
                "source": _clean_text(plan.get("source_name"), 120) or None,
                "source_url": _safe_url(plan.get("source_url")),
                "date": _clean_text(plan.get("date"), 20) or None,
            })
        items.sort(key=lambda item: item["distance_km"])
        return {"available": bool(plans), "items": items}

    def key_places(self, lat: float, lng: float) -> list[dict[str, Any]]:
        """Straight-line distance to well-known places listed in data/key_places.json."""
        try:
            places = json.loads(self.settings.resolved_key_places_path.read_text(encoding="utf-8")).get("places", [])
        except (OSError, ValueError, AttributeError):
            return []
        items = []
        for place in places if isinstance(places, list) else []:
            try:
                km = haversine_m(lat, lng, float(place["lat"]), float(place["lng"])) / 1000
            except (KeyError, TypeError, ValueError):
                continue
            items.append({"name": _clean_text(place.get("name"), 80), "distance_km": round(km, 1)})
        items.sort(key=lambda item: item["distance_km"])
        return items

    async def _gemini_signals(self, area_name: str) -> dict[str, Any]:
        """Ask Gemini (grounded in Google Search) about planned projects. Output is UNVERIFIED web text."""
        prompt = (
            f"List planned, announced or under-construction development projects near {area_name}, Egypt "
            "(roads, metro or monorail, new districts, hospitals, universities, commercial or industrial zones). "
            "Use only what you find in search results. For each project give: name, type, status and the year or "
            "date of the source. Maximum 5 short bullet points, plain text, no links. "
            "If you find nothing reliable, reply with exactly: NONE FOUND. Never guess.")
        try:
            response = await self.http.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{self.settings.gemini_model}:generateContent",
                headers={"x-goog-api-key": self.settings.gemini_api_key, "Content-Type": "application/json"},
                json={"contents": [{"parts": [{"text": prompt}]}], "tools": [{"google_search": {}}]},
                timeout=max(self.settings.location_timeout_seconds, 40.0))
            response.raise_for_status()
            candidate = (response.json().get("candidates") or [{}])[0]
        except Exception as exc:
            # Never include the exception text: it can contain request details.
            logger.warning("Gemini web search failed: %s", type(exc).__name__)
            return {"status": "unavailable", "provider": "gemini", "items": [],
                    "message": "The web search did not respond."}
        parts = (candidate.get("content") or {}).get("parts") or []
        text = _clean_text(" ".join(str(part.get("text", "")) for part in parts), 1200)
        items, seen = [], set()
        for chunk in (candidate.get("groundingMetadata") or {}).get("groundingChunks") or []:
            web = chunk.get("web") or {}
            url = _safe_url(web.get("uri"))
            if url and url not in seen:
                seen.add(url)
                items.append({"title": _clean_text(web.get("title"), 140), "snippet": "",
                              "url": url, "domain": _clean_text(web.get("title"), 80)})
        if not text or "NONE FOUND" in text.upper() or not items:
            return {"status": "ok", "provider": "gemini", "items": [], "summary": None}
        return {"status": "ok", "provider": "gemini", "items": items[:6], "summary": text}

    async def web_signals(self, area_name: str | None) -> dict[str, Any]:
        has_gemini = bool(self.settings.gemini_api_key)
        has_cse = bool(self.settings.google_cse_api_key and self.settings.google_cse_cx)
        if not (has_gemini or has_cse):
            return {"status": "not_configured", "items": []}
        if has_gemini and area_name:
            key = ("gemini", area_name.lower())
            cached = self._cache_get(key)
            if cached is not None:
                return cached
            result = await self._gemini_signals(area_name)
            if result["status"] == "ok":
                self._cache_put(key, result)
            return result
        if not has_cse and not area_name:
            return {"status": "skipped", "items": [],
                    "message": "No area name was found for this point, so the web search was skipped."}
        if not has_cse:
            return {"status": "not_configured", "items": []}
        if not area_name:
            return {"status": "skipped", "items": [],
                    "message": "No area name was found for this point, so the web search was skipped."}
        key = ("web", area_name.lower())
        cached = self._cache_get(key)
        if cached is not None:
            return cached
        try:
            response = await self.http.get(
                "https://www.googleapis.com/customsearch/v1",
                params={"key": self.settings.google_cse_api_key, "cx": self.settings.google_cse_cx,
                        "q": f"{area_name} مشروع جديد خطة تطوير", "num": 5, "dateRestrict": "y2"},
                timeout=self.settings.location_timeout_seconds)
            response.raise_for_status()
            raw = response.json().get("items", [])
        except Exception as exc:
            # Never include the exception text: it can contain the request URL with the API key.
            logger.warning("Web search failed: %s", type(exc).__name__)
            return {"status": "unavailable", "items": [],
                    "message": "The web search did not respond."}
        items = []
        for entry in raw:
            url = _safe_url(entry.get("link"))
            if url:
                items.append({"title": _clean_text(entry.get("title"), 140),
                              "snippet": _clean_text(entry.get("snippet"), 240),
                              "url": url, "domain": urlparse(url).netloc})
        result = {"status": "ok", "items": items}
        self._cache_put(key, result)
        return result

    # ---------- score ----------
    @staticmethod
    def score(services: dict[str, Any], official: dict[str, Any], web: dict[str, Any]) -> dict[str, Any] | None:
        if services.get("status") != "ok":
            return None
        service_points = 0.0
        for name, spec in CATEGORIES.items():
            cat = services["categories"].get(name, {})
            # Services within 1 km count fully; services between 1 and 3 km count 30% each.
            c1, c3 = cat.get("count_1km", 0), cat.get("count_3km", 0)
            density = min((c1 + 0.3 * (c3 - c1)) / spec["target"], 1.0)
            nearest = cat.get("nearest_m")
            proximity = 0.0 if nearest is None else max(0.0, min(1.0, (RADIUS_M - nearest) / (RADIUS_M - 500)))
            service_points += spec["share"] * (0.5 * density + 0.5 * proximity)
        service_points *= WEIGHTS["services"]

        if official["items"]:
            nearest_km = official["items"][0]["distance_km"]
            dev_fraction = 1.0 if nearest_km <= 2 else 0.7
        elif web.get("items"):
            dev_fraction = 0.35  # unverified mentions count for less than official plans
        else:
            dev_fraction = 0.0
        dev_points = dev_fraction * WEIGHTS["development"]

        map_fraction = {"good": 0.6, "limited": 0.3}.get(services.get("coverage"), 0.0)
        data_fraction = map_fraction \
            + (0.2 if official["available"] else 0.0) + (0.2 if web.get("status") == "ok" else 0.0)
        data_points = data_fraction * WEIGHTS["data"]

        value = round(service_points + dev_points + data_points)
        band = "strong" if value >= 70 else "moderate" if value >= 50 else "weak"
        return {
            "value": value, "max": 100, "band": band, "indicative": True,
            "coverage": services.get("coverage"),
            "components": [
                {"key": "services", "label": "Services by distance", "weight": WEIGHTS["services"],
                 "points": round(service_points, 1)},
                {"key": "development", "label": "Development nearby", "weight": WEIGHTS["development"],
                 "points": round(dev_points, 1)},
                {"key": "data", "label": "Data completeness", "weight": WEIGHTS["data"],
                 "points": round(data_points, 1)},
            ],
        }

    # ---------- main entry ----------
    async def analyze(self, lat: float, lng: float, address: str | None = None) -> dict[str, Any]:
        services, place = await asyncio.gather(self.nearby_services(lat, lng), self.reverse(lat, lng))
        area_name = place.get("area_name")
        official = self.official_plans(lat, lng)
        web = await self.web_signals(area_name)
        if official["items"]:
            tier = "official"
        elif web.get("items"):
            tier = "reported_unverified"
        else:
            tier = "none_found"
        return {
            "id": uuid4().hex,
            "location": {"lat": lat, "lng": lng,
                         "address": _clean_text(address, 300) or place.get("address"),
                         "area_name": area_name},
            "services": services,
            "development": {"tier": tier, "official": official["items"],
                            "official_file_loaded": official["available"], "web": web},
            "score": self.score(services, official, web),
            "key_places": self.key_places(lat, lng),
            "sources": ["OpenStreetMap contributors (ODbL)"]
                       + ([{"gemini": "Google Search via Gemini"}.get(web.get("provider"), "Google Custom Search")]
                          if web.get("status") == "ok" else []),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "disclaimer": DISCLAIMER,
        }

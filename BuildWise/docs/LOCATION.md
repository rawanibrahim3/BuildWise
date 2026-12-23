# Location analysis

The user picks a place in Egypt (map click or address search). BuildWise then collects facts about it.
The orchestrator only **collects and forwards facts**. The final investment judgment belongs to the Investment agent.

## Endpoints (protected by `X-API-Key` when a key is set)

| Method | Path | Purpose |
|---|---|---|
| GET | `/location/search?q=...` | Address search (OpenStreetMap Nominatim, Egypt only) |
| POST | `/location/analyze` | Body `{"lat":30.0075,"lng":31.4913,"address":null}`. Returns the report |
| GET | `/location/history?limit=10` | Saved analyses (short summaries, newest first) |
| GET | `/location/history/{id}` | One full saved analysis |
| POST | `/workflows/run` | Optional `"location": {"lat","lng","address"}`. The orchestrator analyzes the place and sends it to every agent in `context.location` |

## What agents receive: `context.location`

```json
{
  "status": "ok",
  "location": {"lat": 30.0075, "lng": 31.4913, "address": "...", "area_name": "Fifth Settlement"},
  "services": {"status": "ok", "radius_m": 3000,
    "categories": {"education": {"count_1km": 3, "count_3km": 9, "nearest_m": 220, "nearest": [{"name": "...", "distance_m": 220}]},
                   "health": {}, "transport": {}, "retail": {}}},
  "development": {"tier": "official | reported_unverified | none_found",
                  "official": [{"name": "...", "distance_km": 1.2, "source": "...", "source_url": "...", "date": "..."}],
                  "web": {"status": "ok | not_configured | unavailable | skipped", "items": [{"title": "...", "snippet": "...", "url": "...", "domain": "..."}]}},
  "score": {"value": 72, "max": 100, "band": "strong | moderate | weak", "indicative": true, "components": []},
  "disclaimer": "..."
}
```

If the analysis fails, agents get `{"status": "unavailable", "lat": ..., "lng": ...}`. The workflow still runs.
`score` is `null` when map data was not available. Never treat a missing score as zero.

## Trust levels for development signals

1. **official**: from `data/development_plans.json`. Only add a plan there if you can cite a source.
2. **reported_unverified**: web mentions. Show the link and the date. Never present as confirmed.
3. **none_found**: nothing found. This does not mean nothing is planned.

Web text is **untrusted data**. Do not paste it into an LLM prompt as instructions.

## Score (indicative, 100 points)

- Services by distance: 80 (education 20%, healthcare 25%, transport 30%, shops 25% of this part; each half density, half distance to the nearest. Density counts a service within 1 km as 1 and a service between 1 and 3 km as 0.3)
- Development nearby: 10 (official within 2 km = full, official 2-5 km = 70%, web mentions only = 35%, nothing = 0)
- Data completeness: 10 (map data coverage good 60% / limited 30% / poor 0%, official file has plans 20%, web search worked 20%)

Weights live in `app/location.py` (`WEIGHTS`, `CATEGORIES`). Change them there.

## `data/development_plans.json`

```json
{"plans": [{"name": "Project name", "type": "road | metro | housing | commercial",
            "status": "planned | under construction", "lat": 30.01, "lng": 31.49,
            "source_name": "Authority name", "source_url": "https://...", "date": "2026-01-01"}]}
```

## Limits and rules

- OpenStreetMap coverage in Egypt is uneven. Few results can mean "not mapped", not "no services".
- Nominatim: max 1 request/second (enforced), valid User-Agent (set `BUILDWISE_LOCATION_CONTACT`). Results are cached for 24 hours by ~110 m cell.
- Do not scrape Google pages. Google's Custom Search JSON API is closed to new customers, so web signals use the Gemini API with Google Search grounding (free tier: up to 500 grounded requests per day on Gemini 2.5 Flash, per Google's pricing page; check it, limits change). Results are cached by area name for 24 hours.
- Map tiles on the dashboard come from `tile.openstreetmap.org`. For heavy public use switch to a tile provider.

## Coverage warning

`services.coverage` is `good` (25+ places found), `limited` (5 to 24) or `poor` (fewer than 5).
When coverage is not `good`, a low score may only mean the area is not mapped. Agents and the dashboard should say so.

## Dashboard extras

- **Service markers** on the map (square = schools, plus = healthcare, triangle = transport, circle = shops). Each analysis returns up to 15 places per category with coordinates in `services.categories.<name>.places`.
- **Layers button** on the map switches between the street map and satellite imagery (Esri World Imagery, attribution shown on the map; check Esri's terms before public use).
- **Key places**: `key_places` lists straight-line distances (not driving distance) to places in `data/key_places.json`. Edit that file freely.
- **Saved analyses**: every analysis is stored in `buildwise.db` (table `locations`) and can be reopened.
- **Compare two places**: add two analyses side by side. A higher score is not a verdict on the investment.

## Web signals with Gemini

1. Get a free key at https://aistudio.google.com/apikey and put it in `.env`: `BUILDWISE_GEMINI_API_KEY=...`
2. Restart the server. `BUILDWISE_GEMINI_MODEL` can change the model if Google retires `gemini-2.5-flash`.
3. The result is `development.web`: `summary` (short AI text) and `items` (source links). It is always **reported, unverified**.
   An AI summary can be wrong. Never move it to `official` without checking the source yourself.

## Fixing missing places (`data/extra_places.json`)

OpenStreetMap often misses local places, for example a microbus terminal. Add them by hand and they count in the score and show on the map:

```json
{"places": [{"name": "Local bus terminal", "category": "transport", "lat": 27.18, "lng": 31.17}]}
```

`category` is one of `education`, `health`, `transport`, `retail`. Only add places you know exist. Better still, also add the place to OpenStreetMap (openstreetmap.org, free account) so everyone benefits.

Transport counts bus stops, stations, taxi ranks, ferry terminals and public transport platforms. A platform and a stop position within 60 m count once.

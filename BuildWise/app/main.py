from collections import defaultdict, deque
import json
import os
from contextlib import asynccontextmanager
import logging
import secrets
import time
from pathlib import Path
from uuid import UUID, uuid4

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from app.analytics import AnalyticsStore, TARGET_TYPES, clean_visitor
from app.config import get_settings
from app.live import live_snapshot
from app.security import ensure_production_safe
from app.location import LocationAnalyzer
from app.models import AgentDirectoryItem, LocationInput, TaskExecutionRequest, TaskExecutionResult, WorkflowRequest, WorkflowResult
from app.orchestrator import MainOrchestrator
from app.registry import AgentRegistry
from app.storage import WorkflowStore

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger("buildwise.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    ensure_production_safe(settings.environment, settings.api_key)
    if not settings.api_key:
        logger.warning("BUILDWISE_API_KEY is not set: every endpoint (including location analysis, which can "
                       "spend a Gemini/Google quota) is open to anyone who can reach this server. "
                       "Set a long random key before exposing it beyond localhost.")
    http_client = httpx.AsyncClient()
    registry = AgentRegistry(settings)
    store = WorkflowStore(settings.resolved_database_path)
    app.state.settings = settings
    app.state.location = LocationAnalyzer(settings, http_client)
    app.state.orchestrator = MainOrchestrator(settings, registry, store, http_client,
                                              location_analyzer=app.state.location)
    app.state.analytics = AnalyticsStore(app.state.orchestrator.store)
    yield
    await http_client.aclose()


app = FastAPI(title="BuildWise Main Orchestrator API",
              description="Central coordination API for BuildWise multi-agent construction intelligence workflows.",
              version="1.1.0", lifespan=lifespan)

settings_for_cors = get_settings()
app.add_middleware(CORSMiddleware,
                   allow_origins=settings_for_cors.allowed_cors_origins,
                   allow_credentials=True, allow_methods=["GET", "POST", "OPTIONS"],
                   allow_headers=["Authorization", "Content-Type", "X-API-Key", "X-Visitor-Id", "X-Admin-Key"])
app.mount("/dashboard", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="dashboard")
# Client page: the customer describes the home to build; it calls /workflows/run on this same server.
app.mount("/client", StaticFiles(directory=Path(__file__).parent / "static_client", html=True), name="client")
# 3D house builder (BuildWise-Studio, a separate Node app) shown inside the site.
# Set BUILDWISE_STUDIO_URL when it is deployed; by default it is port 3000 on the same machine.
@app.get("/build", response_class=HTMLResponse, include_in_schema=False)
def build_page():
    url = json.dumps(os.getenv("BUILDWISE_STUDIO_URL", "")).replace("<", "\\u003c")
    return f"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BuildWise - Build your home</title>
<style>html,body{{margin:0;height:100%}}body{{display:flex;flex-direction:column;font-family:sans-serif}}
nav{{display:flex;gap:20px;padding:10px 16px;background:#2F4A32}}a{{color:#FAFAF7}}iframe{{flex:1;border:0}}</style>
<nav><a href="/client/">BuildWise</a><a href="/dashboard/">Dashboard</a><a id="open" target="_blank">Open builder full screen</a></nav>
<iframe id="studio" title="Build your home" allow="fullscreen"></iframe>
<script>const u={url}||location.protocol+"//"+location.hostname+":3000";if(window!==top)document.querySelector("nav").remove();studio.src=u;document.getElementById("open").href=u;</script>"""


# The admin page itself is only HTML; its data comes from /analytics/summary, which verify_admin protects.
app.mount("/admin", StaticFiles(directory=Path(__file__).parent / "static_admin", html=True), name="admin")


# --- tiny in-memory rate limiter for the public tracking endpoint (per visitor, per minute)
_hits: dict[str, deque] = defaultdict(deque)


def _throttled(key: str, limit: int, window: float = 60.0) -> bool:
    now = time.monotonic()
    q = _hits[key]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        return True
    q.append(now)
    if len(_hits) > 5000:  # forget idle keys so the dict cannot grow without bound
        for k in [k for k, v in _hits.items() if not v or now - v[-1] > window]:
            _hits.pop(k, None)
    return False


class VisitIn(BaseModel):
    visitor_id: str = Field(min_length=8, max_length=64)
    session_id: str | None = Field(default=None, max_length=64)
    path: str | None = Field(default=None, max_length=120)
    referrer: str | None = Field(default=None, max_length=200)
    device: str | None = Field(default=None, max_length=10)


class RatingIn(BaseModel):
    target_type: str = Field(max_length=12)
    target_id: str | None = Field(default=None, max_length=64)
    stars: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=500)


def get_analytics(request: Request) -> AnalyticsStore:
    return request.app.state.analytics


def get_orchestrator(request: Request) -> MainOrchestrator:
    return request.app.state.orchestrator


def _key_ok(request: Request, provided: str | None) -> bool:
    """True when no key is configured, or the provided key matches (constant-time)."""
    configured = request.app.state.settings.api_key
    if not configured:
        return True
    return provided is not None and secrets.compare_digest(provided.encode(), configured.encode())


async def verify_api_key(request: Request, x_api_key: str | None = Header(default=None)):
    if not _key_ok(request, x_api_key):
        raise HTTPException(status_code=401, detail="Missing or invalid API key.")


_LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}
MIN_ADMIN_KEY = 16


async def verify_admin(request: Request, x_admin_key: str | None = Header(default=None)):
    """Admin-only data: allowed from the server's own computer, or with BUILDWISE_ADMIN_KEY (16+ characters).

    A request that went through a proxy (X-Forwarded-For etc.) is never treated as local, because behind a
    reverse proxy or Docker every visitor would otherwise look like 127.0.0.1.
    """
    configured = request.app.state.settings.admin_key or ""
    if len(configured) >= MIN_ADMIN_KEY and x_admin_key and secrets.compare_digest(x_admin_key.encode(), configured.encode()):
        return
    proxied = any(h in request.headers for h in ("x-forwarded-for", "x-real-ip", "forwarded"))
    host = request.client.host if request.client else ""
    if host in _LOCAL_HOSTS and not proxied:
        return
    raise HTTPException(status_code=403, detail="Admin access only.")


def _public_health(item, authorized: bool) -> dict:
    data = item.model_dump(mode="json")
    if not authorized:
        data["url"] = None  # internal agent addresses are only shown to authorized callers
    return data


@app.get("/", tags=["System"])
async def root():
    return {"name": "BuildWise Main Orchestrator", "version": "1.1.0", "status": "running", "docs": "/docs"}


@app.get("/config", tags=["System"])
async def public_config(request: Request):
    """Tells the dashboard whether it must ask for an API key. Never returns the key."""
    return {"api_key_required": bool(request.app.state.settings.api_key)}


@app.get("/health", tags=["System"])
async def system_health(request: Request, x_api_key: str | None = Header(default=None)):
    authorized = _key_ok(request, x_api_key)
    health = await get_orchestrator(request).health_report()
    configured = sum(item.configured for item in health)
    healthy = sum(item.healthy for item in health)
    return {"status": "healthy" if healthy == len(health) else "degraded",
            "configured_agents": configured, "healthy_agents": healthy,
            "total_agents": len(health), "agents": [_public_health(item, authorized) for item in health]}


@app.get("/agents", response_model=list[AgentDirectoryItem], tags=["Agents"])
async def list_agents(request: Request, x_api_key: str | None = Header(default=None)):
    authorized = _key_ok(request, x_api_key)
    return [AgentDirectoryItem(agent_key=a.key, agent_name=a.name, supported_task=a.task_type,
                               configured=bool(a.base_url), url=a.base_url if authorized else None)
            for a in get_orchestrator(request).registry.all()]


@app.get("/agents/health", tags=["Agents"])
async def agents_health(request: Request, x_api_key: str | None = Header(default=None)):
    authorized = _key_ok(request, x_api_key)
    return [_public_health(item, authorized) for item in await get_orchestrator(request).health_report()]


@app.get("/live/status", tags=["System"], dependencies=[Depends(verify_api_key)])
async def live_status(governorate: str | None = Query(default=None, max_length=60)):
    """FX, inflation, lending rate and (optionally) the 7-day weather outlook, each flagged live or not."""
    return await run_in_threadpool(live_snapshot, governorate)


@app.post("/tasks/execute", response_model=TaskExecutionResult, tags=["Execution"],
          dependencies=[Depends(verify_api_key)])
async def execute_task(body: TaskExecutionRequest, request: Request):
    if body.task.depends_on:
        raise HTTPException(status_code=422, detail="depends_on is only supported inside /workflows/run.")
    workflow_id = body.workflow_id or uuid4()
    return await get_orchestrator(request).execute_task(body.task, workflow_id, context=body.context)


@app.post("/workflows/run", response_model=WorkflowResult, tags=["Workflows"],
          dependencies=[Depends(verify_api_key)])
async def run_workflow(body: WorkflowRequest, request: Request, x_visitor_id: str | None = Header(default=None)):
    settings = request.app.state.settings
    if len(body.tasks) > settings.max_workflow_tasks:
        raise HTTPException(status_code=422, detail=f"A workflow may contain at most {settings.max_workflow_tasks} tasks.")
    result = await get_orchestrator(request).run_workflow(body)
    try:
        get_analytics(request).record_workflow(clean_visitor(x_visitor_id), str(result.workflow_id),
                                               result.model_dump(mode="json"))
    except Exception:
        logger.warning("Could not record the operation", exc_info=True)
    return result


@app.get("/location/search", tags=["Location"], dependencies=[Depends(verify_api_key)])
async def location_search(request: Request, q: str = Query(min_length=3, max_length=200),
                          x_visitor_id: str | None = Header(default=None)):
    try:
        results = await request.app.state.location.search(q)
        try:
            get_analytics(request).record_address_search(clean_visitor(x_visitor_id), q, results)
        except Exception:
            logger.warning("Could not record the search", exc_info=True)
        return results
    except Exception as exc:
        logger.warning("Address search failed: %s", exc, exc_info=True)
        raise HTTPException(status_code=502, detail="The address search service did not respond.",
                            headers={"X-Search-Error": str(exc)[:120].encode("ascii", "replace").decode()})


@app.post("/location/analyze", tags=["Location"], dependencies=[Depends(verify_api_key)])
async def location_analyze(body: LocationInput, request: Request, x_visitor_id: str | None = Header(default=None)):
    result = await request.app.state.location.analyze(body.lat, body.lng, body.address)
    try:
        get_orchestrator(request).store.save_location(result["id"], result)
    except Exception:
        logger.warning("Could not save the location analysis", exc_info=True)
    try:
        get_analytics(request).record_location(clean_visitor(x_visitor_id), result)
    except Exception:
        logger.warning("Could not record the operation", exc_info=True)
    return result


@app.get("/location/history", tags=["Location"], dependencies=[Depends(verify_api_key)])
async def location_history(request: Request, limit: int = Query(default=20, ge=1, le=200)):
    return get_orchestrator(request).store.list_locations(limit)


@app.get("/location/history/{location_id}", tags=["Location"], dependencies=[Depends(verify_api_key)])
async def location_history_item(location_id: str, request: Request):
    result = get_orchestrator(request).store.get_location(location_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Saved analysis not found.")
    return result


@app.get("/workflows", tags=["Workflows"], dependencies=[Depends(verify_api_key)])
async def list_workflows(request: Request, limit: int = Query(default=20, ge=1, le=200)):
    return get_orchestrator(request).store.list_recent(limit)


@app.get("/workflows/{workflow_id}", tags=["Workflows"], dependencies=[Depends(verify_api_key)])
async def get_workflow(workflow_id: UUID, request: Request):
    result = get_orchestrator(request).store.get(workflow_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    return result


# ---------------------------------------------------------------- analytics
@app.post("/track/visit", status_code=204, tags=["Analytics"])
async def track_visit(body: VisitIn, request: Request):
    """Public on purpose: the dashboard page itself is public. Stores a random browser id, no IP, no user agent."""
    visitor = clean_visitor(body.visitor_id)
    if not visitor:
        raise HTTPException(status_code=422, detail="Invalid visitor id.")
    if _throttled(f"visit:{visitor}", 30):
        raise HTTPException(status_code=429, detail="Too many requests.")
    await run_in_threadpool(get_analytics(request).record_visit, visitor, body.session_id, body.path,
                            body.referrer, body.device)


@app.post("/ratings", status_code=204, tags=["Analytics"], dependencies=[Depends(verify_api_key)])
async def submit_rating(body: RatingIn, request: Request, x_visitor_id: str | None = Header(default=None)):
    if body.target_type not in TARGET_TYPES:
        raise HTTPException(status_code=422, detail="target_type must be workflow, location or site.")
    visitor = clean_visitor(x_visitor_id)
    if _throttled(f"rate:{visitor or 'anon'}", 20):
        raise HTTPException(status_code=429, detail="Too many requests.")
    await run_in_threadpool(get_analytics(request).record_rating, visitor, body.target_type, body.target_id,
                            body.stars, body.comment)


@app.get("/analytics/check", tags=["Analytics"], dependencies=[Depends(verify_admin)])
async def analytics_check():
    """200 only for the admin. The dashboard uses it to decide whether to show the Insights tab."""
    return {"admin": True}


@app.get("/analytics/summary", tags=["Analytics"], dependencies=[Depends(verify_admin)])
async def analytics_summary(request: Request, days: int = Query(default=30, ge=0, le=365),
                            include_demo: bool = True, lang: str = Query(default="en", pattern="^(en|ar)$")):
    """Visitors, operations, ratings, most-searched places and the development report. days=0 means all time."""
    return await run_in_threadpool(get_analytics(request).summary, days, include_demo, lang,
                                   bool(request.app.state.settings.api_key))

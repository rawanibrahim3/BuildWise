"""Bridge between the agents and BuildWise_Live_Data_Tools (READ-ONLY, never raises).

The agents never call the internet.  A separate job (``tools/refresh_live_data.py``, run by cron or
at start-up) writes snapshot tables into ``data_production/live/``; this module only *reads* them
through ``BuildWiseData`` (auto_refresh=False) and tells the agent how trustworthy each number is.

Every public method returns plain dicts carrying ``is_live`` / ``source`` / ``as_of`` so an agent
can state the provenance.  If the live tools or tables are missing, or anything fails, the dict
says ``is_live: False`` and the agent falls back to its documented placeholder/synthetic value.

Environment
-----------
BUILDWISE_LIVE_TOOLS_DIR      folder with buildwise_data_access.py (default: BuildWise_Live_Data_Tools in a parent)
BUILDWISE_LIVE_DATA_DIR       folder with the live tables      (default: <data_production>/live)
BUILDWISE_LIVE_MAX_AGE_HOURS  FX/weather freshness limit       (default 48)
BUILDWISE_LIVE_WAGE_MAX_AGE_DAYS  imported wages older than this are ignored (default 90)
"""
from __future__ import annotations

import datetime as dt
import os
import sys
import time
from pathlib import Path

import pandas as pd

from bw_common import GOVERNORATE_CENTERS, find_production_dir, normalize

TOOLS_DIRNAME = "BuildWise_Live_Data_Tools"
LIVE_SUBDIR = "live"

INFLATION = "FP.CPI.TOTL.ZG"      # World Bank: inflation, consumer prices (annual %)
LENDING_RATE = "FR.INR.LEND"      # World Bank: lending interest rate (%)
GDP_GROWTH = "NY.GDP.MKTP.KD.ZG"  # World Bank: GDP growth (annual %)

# Agent trade keys -> trade names used in imported wage tables (same Arabic names as the workforce data).
# "laborer" is deliberately absent: there is no matching trade, so it keeps its placeholder wage.
TRADE_ALIASES = {
    "mason": ["عامل بناء"],
    "carpenter": ["نجار مسلح"],
    "steel_fixer": ["حداد مسلح"],
}
MATERIAL_SANITY_RANGE = (0.4, 2.5)   # live material price vs the quote-based price it replaces
WAGE_SANITY_RANGE = (0.5, 3.0)       # accept a live wage only within 0.5x..3x of the placeholder it replaces
MACRO_MAX_SYNC_AGE_DAYS = 30         # annual series: the *sync* must be recent even though the data is annual

# Weather thresholds for the 7-day outlook (site work becomes difficult / unsafe)
HEAT_C, RAIN_MM, WIND_KMH = 40.0, 20.0, 50.0

_CANON = {normalize(k): k for k in GOVERNORATE_CENTERS}


def canonical_governorate(name) -> str | None:
    """'Cairo' / 'محافظة القاهرة' / 'القاهره' -> 'القاهرة' (the spelling used by the live tables)."""
    return _CANON.get(normalize(name)) if name else None


def _env_float(name, default):
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return float(default)


def find_live_tools_dir() -> Path | None:
    env = os.environ.get("BUILDWISE_LIVE_TOOLS_DIR")
    if env:
        p = Path(env)
        return p if (p / "buildwise_data_access.py").exists() else None
    for parent in Path(__file__).resolve().parents:
        cand = parent / TOOLS_DIRNAME
        if (cand / "buildwise_data_access.py").exists():
            return cand
    return None


def default_live_data_dir() -> Path | None:
    """Where the live tables live (may not exist yet); None if there is no production dir at all."""
    env = os.environ.get("BUILDWISE_LIVE_DATA_DIR")
    if env:
        return Path(env)
    prod = find_production_dir()
    return prod / LIVE_SUBDIR if prod else None


def _age_hours(ts) -> float | None:
    try:
        t = pd.Timestamp(ts)
        t = t.tz_localize("UTC") if t.tzinfo is None else t.tz_convert("UTC")
        return (dt.datetime.now(dt.timezone.utc) - t.to_pydatetime()).total_seconds() / 3600
    except Exception:  # noqa: BLE001
        return None


def _unavailable(reason: str) -> dict:
    return {"value": None, "is_live": False, "source": "unavailable", "note": reason}


class LiveData:
    """Read-only view on the live tables; every method is safe to call when nothing is installed."""

    def __init__(self, tools_dir=None, data_dir=None, max_age_hours=None):
        self.max_age_hours = max_age_hours or _env_float("BUILDWISE_LIVE_MAX_AGE_HOURS", 48)
        self.error: str | None = None
        self._bw = None
        tools = Path(tools_dir) if tools_dir else find_live_tools_dir()
        data = Path(data_dir) if data_dir else default_live_data_dir()
        if tools is None:
            self.error = "BuildWise_Live_Data_Tools not found"
        elif data is None or not data.is_dir():
            self.error = f"live data folder not found ({data}); run tools/refresh_live_data.py"
        else:
            try:
                if str(tools) not in sys.path:
                    sys.path.insert(0, str(tools))
                from buildwise_data_access import BuildWiseData  # noqa: PLC0415
                self._bw = BuildWiseData(str(data), max_age_hours=self.max_age_hours, auto_refresh=False)
            except Exception as exc:  # noqa: BLE001
                self.error = f"cannot load live tools: {exc}"
        self.data_dir = data

    @property
    def available(self) -> bool:
        return self._bw is not None

    def _call(self, name, *args):
        if self._bw is None:
            return _unavailable(self.error or "live data not available")
        try:
            return getattr(self._bw, name)(*args)
        except Exception as exc:  # noqa: BLE001  (a half-written CSV, a missing column, ...)
            return _unavailable(f"{name} failed: {str(exc)[:100]}")

    def _sync_age_hours(self, source):
        if self._bw is None:
            return None
        try:
            return _age_hours(self._bw.last_sync(source))
        except Exception:  # noqa: BLE001
            return None

    # ---------------- adapters ----------------
    def fx(self, base="USD") -> dict:
        """Third-party FX rate to EGP (NOT the official CBE rate)."""
        r = dict(self._call("fx", base))
        if r.get("value") is not None:
            r["official_cbe_rate"] = False
        return r

    def macro(self, code) -> dict:
        r = dict(self._call("macro", code))
        if r.get("value") is not None:
            age = self._sync_age_hours(  # annual data: judge freshness by the last successful sync
                "macro")
            if age is None or age > MACRO_MAX_SYNC_AGE_DAYS * 24:
                r["is_live"] = False
                r["note"] = "macro data not synced in the last %d days" % MACRO_MAX_SYNC_AGE_DAYS
        return r

    def wage(self, trade_key, governorate=None, reference=None) -> dict:
        """Imported daily wage for an agent trade key.

        ``usable`` is True only when the wage is an *imported* (live) observation, recent enough and
        within WAGE_SANITY_RANGE of ``reference`` (the placeholder it would replace).
        """
        aliases = TRADE_ALIASES.get(trade_key)
        if not aliases:
            return {"value": None, "is_live": False, "usable": False, "source": "none",
                    "reason": f"no live trade mapped to '{trade_key}'"}
        gov = canonical_governorate(governorate) or governorate
        best = None
        for alias in aliases:
            r = self._call("wage", alias, gov)
            if r.get("value") is not None and r.get("is_live"):
                best = r
                break
        if best is None:
            return {"value": None, "is_live": False, "usable": False, "source": "none",
                    "reason": "no imported wage observation"}
        out = dict(best)
        hours = _age_hours(out.get("as_of")) if out.get("as_of") else None
        max_days = _env_float("BUILDWISE_LIVE_WAGE_MAX_AGE_DAYS", 90)
        if hours is None or hours / 24 > max_days:
            return {**out, "usable": False, "reason": f"imported wage older than {max_days:g} days"}
        if reference:
            lo, hi = WAGE_SANITY_RANGE
            ratio = out["value"] / float(reference)
            if not lo <= ratio <= hi:
                return {**out, "usable": False,
                        "reason": f"wage {out['value']:g} is {ratio:.1f}x the reference {float(reference):g} (outside {lo}-{hi}x)"}
        return {**out, "usable": True}

    def material_price(self, material_key, unit, governorate=None, reference=None) -> dict:
        """Imported (non-synthetic) price for an agent material key: ``material_id`` in the import = cement|steel|sand|bricks.

        ``usable`` only when it is live (verified, not expired), recent, in the SAME unit as the agent and within
        MATERIAL_SANITY_RANGE of ``reference`` (the price it would replace).
        """
        gov = canonical_governorate(governorate) or governorate
        r = dict(self._call("material_price", material_key, gov))
        if r.get("value") is None or not r.get("is_live"):
            return {**r, "usable": False, "reason": "no live imported price"}
        if str(r.get("unit", "")).strip().lower() != str(unit).strip().lower():
            return {**r, "usable": False, "reason": f"unit mismatch: imported per {r.get('unit')}, agent uses {unit}"}
        hours = _age_hours(r.get("as_of")) if r.get("as_of") else None
        max_days = _env_float("BUILDWISE_LIVE_MATERIAL_MAX_AGE_DAYS", 60)
        if hours is None or hours / 24 > max_days:
            return {**r, "usable": False, "reason": f"imported price older than {max_days:g} days"}
        if reference:
            lo, hi = MATERIAL_SANITY_RANGE
            ratio = r["value"] / float(reference)
            if not lo <= ratio <= hi:
                return {**r, "usable": False,
                        "reason": f"price {r['value']:g} is {ratio:.1f}x the reference {float(reference):g} (outside {lo}-{hi}x)"}
        return {**r, "usable": True}

    def weather_outlook(self, governorate, days=7) -> dict:
        """Live 7-day outlook for the governorate; ``alerts`` lists days with extreme heat/rain/wind."""
        gov = canonical_governorate(governorate)
        base = {"governorate": gov, "is_live": False, "days_covered": 0, "alerts": [], "source": "none"}
        if not self.available:
            return {**base, "note": self.error}
        if gov is None:
            return {**base, "note": "governorate unknown"}
        rows, today = [], dt.date.today()
        for i in range(days):
            day = (today + dt.timedelta(days=i)).isoformat()
            w = self._call("weather", gov, day)
            if w.get("is_live"):
                rows.append({"date": day, **w})
        alerts = []
        for r in rows:
            for key, limit, kind in (("temp_max_c", HEAT_C, "extreme_heat"),
                                     ("precip_mm", RAIN_MM, "heavy_rain"),
                                     ("wind_max_kmh", WIND_KMH, "strong_wind")):
                v = r.get(key)
                if v is not None and not pd.isna(v) and v >= limit:
                    alerts.append({"date": r["date"], "type": kind, "value": round(float(v), 1)})
        if not rows:
            return {**base, "note": "no live forecast rows for this governorate"}
        return {**base, "is_live": True, "days_covered": len(rows), "alerts": alerts,
                "source": rows[0].get("source", "unknown"), "fetched_at": rows[0].get("fetched_at")}

    # ---------------- summaries ----------------
    @staticmethod
    def _slim(r: dict) -> dict:
        return {k: r.get(k) for k in ("value", "is_live", "as_of", "source", "verification", "note") if k in r}

    def context(self) -> dict:
        """Compact macro snapshot for reports: FX, inflation, lending rate (each with provenance)."""
        return {"available": self.available,
                "fx_usd_egp": self._slim(self.fx("USD")),
                "inflation_pct": self._slim(self.macro(INFLATION)),
                "lending_rate_pct": self._slim(self.macro(LENDING_RATE)),
                "note": self.error}

    def status(self) -> dict:
        out = {"available": self.available, "error": self.error, "data_dir": str(self.data_dir),
               "max_age_hours": self.max_age_hours, "last_sync_age_hours": {}}
        for src in ("fx", "macro", "weather"):
            age = self._sync_age_hours(src)
            out["last_sync_age_hours"][src] = None if age is None else round(age, 1)
        return out


_INSTANCE: LiveData | None = None
_CREATED_AT = 0.0
RETRY_SECONDS = 60  # an agent started before the first refresh picks the live folder up within a minute


def get_live() -> LiveData:
    """Process-wide instance (created lazily; the tables themselves are re-read when their file changes)."""
    global _INSTANCE, _CREATED_AT
    now = time.monotonic()
    if _INSTANCE is None or (not _INSTANCE.available and now - _CREATED_AT > RETRY_SECONDS):
        _INSTANCE, _CREATED_AT = LiveData(), now
    return _INSTANCE


def reset_live() -> None:
    """Forget the cached instance (tests)."""
    global _INSTANCE
    _INSTANCE = None


def live_wage_for(trade_key, placeholder, governorate=None):
    """(wage, source) for one trade: imported live wage if usable, else the placeholder."""
    w = get_live().wage(trade_key, governorate, reference=placeholder)
    if w.get("usable"):
        return float(w["value"]), f"live import ({w.get('source', '?')}, {w.get('as_of', '?')})"
    return placeholder, "placeholder" + (f" ({w['reason']})" if w.get("reason") and w.get("value") is not None else "")


def live_material_for(material_key, unit, reference, governorate=None):
    """(price, source) for one material: usable imported price, else ``reference`` with source None."""
    r = get_live().material_price(material_key, unit, governorate, reference=reference)
    if r.get("usable"):
        return float(r["value"]), f"live import ({r.get('source', '?')}, {r.get('as_of', '?')})"
    return reference, None

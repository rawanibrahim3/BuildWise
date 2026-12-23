"""Live-data snapshot for the dashboard (read-only; never raises).

Reads the tables written by ``tools/refresh_live_data.py`` through the agents' shared bridge.
Needs pandas (listed in requirements.txt); if anything is missing the snapshot just says so.
"""
import sys
from pathlib import Path

SHARED = Path(__file__).resolve().parents[1] / "buildwise_agents_split" / "agents_split" / "_shared"


def live_snapshot(governorate: str | None = None) -> dict:
    try:
        if str(SHARED) not in sys.path:
            sys.path.insert(0, str(SHARED))
        import bw_live  # noqa: PLC0415

        live = bw_live.get_live()
        status = live.status()
        status.pop("data_dir", None)  # do not expose server paths
        out = {**live.context(), "status": status}
        if governorate:
            out["weather_outlook"] = live.weather_outlook(governorate)
        return out
    except Exception as exc:  # noqa: BLE001
        return {"available": False, "note": f"live layer error: {str(exc)[:100]}"}

#!/usr/bin/env python3
"""Refresh the live tables that the agents read (the ONLY component that calls the internet).

    python tools/refresh_live_data.py                       # FX + Egypt macro + 7-day weather -> data_production/live/
    python tools/refresh_live_data.py --dry-run             # fetch, report, write nothing
    python tools/refresh_live_data.py --status              # how old is each source?
    python tools/refresh_live_data.py --import-csv wages wages.csv --verification third_party_verified

Schedule it (the agents only read, they never fetch):   0 */6 * * *  python /path/tools/refresh_live_data.py
Do not run two refreshes at the same time (they append to the same CSV files).
"""
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "buildwise_agents_split" / "agents_split" / "_shared"))

import bw_live  # noqa: E402


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", help="live tables folder (default: data_production/live)")
    ap.add_argument("--status", action="store_true", help="print freshness of each source and exit")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--import-csv", nargs=2, metavar=("KIND", "FILE"), help="materials | wages | transactions")
    ap.add_argument("--verification", default="user_supplied_unverified",
                    choices=["official_verified", "third_party_verified", "user_supplied_unverified"])
    a = ap.parse_args(argv)

    tools = bw_live.find_live_tools_dir()
    if tools is None:
        print("BuildWise_Live_Data_Tools not found (set BUILDWISE_LIVE_TOOLS_DIR)", file=sys.stderr)
        return 2
    data_dir = Path(a.data_dir) if a.data_dir else bw_live.default_live_data_dir()
    if data_dir is None:
        print("no data_production folder found; pass --data-dir", file=sys.stderr)
        return 2

    if a.status:
        live = bw_live.LiveData(tools_dir=tools, data_dir=data_dir)
        print(json.dumps(live.status(), ensure_ascii=False, indent=2))
        return 0

    if not a.dry_run:
        data_dir.mkdir(parents=True, exist_ok=True)
    elif not data_dir.is_dir():
        data_dir = Path(".")  # dry-run needs an existing folder to start; nothing is written
    sys.path.insert(0, str(tools))
    import buildwise_live_updater as upd  # noqa: PLC0415

    args = ["--data-dir", str(data_dir)]
    args += ["--all"] if not a.import_csv else []
    if a.import_csv:
        args += ["--import-csv", *a.import_csv, "--verification", a.verification]
    if a.dry_run:
        args.append("--dry-run")
    return upd.main(args)


if __name__ == "__main__":
    sys.exit(main())

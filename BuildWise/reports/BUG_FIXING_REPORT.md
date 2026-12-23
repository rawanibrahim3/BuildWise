# BuildWise – Bug-Fixing Report
Baseline: 61 passed, **3 failed** (of 64). After: 97 passed, 2 expected-failures (documented data defects), 0 failed; with a hostile `.env` too.

| # | Defect | Fix | Verified by |
|---|---|---|---|
| 1 | 3 tests depended on the developer's `.env` (Gemini key, agent URLs) → failed on that machine, passed without it | `tests/conftest.py` makes settings hermetic | suite run with a deliberately hostile `.env` |
| 2 | `agents_split/requirements.txt` lacked **pandas** (every data agent imports it) → crash on clean install | added | requirements read |
| 3 | README referenced `.env.example` / `.env.mock.example`, which do not exist | created (no secrets) | files present |
| 4–12 | Business-logic defects B1–B9 | see BUSINESS_LOGIC_VERIFICATION.md | tests + end-to-end run |
| 13 | Helper code copy-pasted into 5–7 agents (`normalize`, governorate tables, loaders; copies had diverged) | `_shared/bw_common.py` | parity check + tests |
| 14 | Orchestrator silently open when `BUILDWISE_API_KEY` empty | startup warning | log check |
| 15 | `run_all.bat` only (Windows) | `run_all.sh` | – (not executed on macOS) |
| 16 | Property data read from 106 MB / 150k-row file | slim loader | benchmark |

## Open issues – NOT fixed (cannot be fixed safely)
* **Secret:** the supplied `.env` contains a populated `BUILDWISE_GEMINI_API_KEY` (and a personal email); the same key is also in `agent_template/.env`. Both are removed/blanked in the production tree (`agent_template/.env` → `.env.example`); a scan confirms the value appears nowhere in the package. **Rotate that key** – it has been shared in an archive.
* Data defects Q3–Q6, Q9, Q10 (need regenerated data, not patching).
* `BuildWise_Live_Data_Tools` points to tables/directories that do not exist in this library (`55_`, `69_`, `97–101_`, `01_Property_Investment_Project`); not executable here, so untested.
* Property agent matches governorate names by substring in free text; short names can false-match (not reproduced, only reasoned).
* `run_all.sh` was written but not run on macOS; the Linux integration run used direct uvicorn commands.

> Update (v4.1): the live-data tools are now wired in through `_shared/bw_live.py`, which tolerates the tables that are absent from the library (see CHANGELOG.md).

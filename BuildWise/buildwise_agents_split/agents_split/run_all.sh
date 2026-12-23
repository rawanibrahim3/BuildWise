#!/usr/bin/env bash
# Starts the 8 BuildWise agents on ports 9101-9108 (Linux/macOS equivalent of run_all.bat).
cd "$(dirname "$0")" || exit 1
# Refresh live data (FX, macro, weather) in the background; agents read it as soon as it lands and fall back
# to placeholders if it never does.  Skip with BUILDWISE_LIVE_REFRESH=0.
if [ "${BUILDWISE_LIVE_REFRESH:-1}" != "0" ]; then
  (python3 ../../tools/refresh_live_data.py > live_refresh.log 2>&1 &)
fi
for spec in property:9101 investment:9102 planning:9103 workforce:9104 budget:9105 risk:9106 material:9107 report:9108; do
  name=${spec%%:*}; port=${spec##*:}
  (cd "${name}_agent" && python3 -m uvicorn main:app --port "$port" &) 
done
echo "Agents starting (data loads take ~10-15 s). Check: curl localhost:8000/agents/health"; wait

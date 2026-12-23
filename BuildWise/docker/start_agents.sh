#!/usr/bin/env bash
# Starts the 8 agents inside one container (ports 9101-9108) and stops them all if one dies.
cd "$(dirname "$0")/../buildwise_agents_split/agents_split" || exit 1
pids=()
for spec in property:9101 investment:9102 planning:9103 workforce:9104 budget:9105 risk:9106 material:9107 report:9108; do
  name="${spec%%:*}"; port="${spec##*:}"
  (cd "${name}_agent" && exec python -m uvicorn main:app --host 0.0.0.0 --port "$port") &
  pids+=($!)
done
trap 'kill "${pids[@]}" 2>/dev/null' EXIT
wait -n          # returns as soon as ANY agent exits, so Docker restarts the whole container

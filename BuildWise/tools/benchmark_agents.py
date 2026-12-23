#!/usr/bin/env python3
"""Cold-start benchmark: each agent imported in a fresh process; reports load seconds and peak RSS (MB).
usage: python tools/benchmark_agents.py <agents_split_dir> [repeats]"""
import subprocess, sys, json, statistics
from pathlib import Path
base, reps = Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 3
CODE = r'''
import importlib.util, time, resource, sys, os
t=time.time(); os.chdir(sys.argv[1])
spec=importlib.util.spec_from_file_location("a", sys.argv[1]+"/main.py"); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(round(time.time()-t,3), round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024))
'''
res = {}
for a in ["property", "investment", "planning", "workforce", "budget", "risk", "material", "report"]:
    runs = []
    for _ in range(reps):
        out = subprocess.run([sys.executable, "-W", "ignore", "-c", CODE, str(base / f"{a}_agent")], capture_output=True, text=True)
        runs.append(tuple(float(x) for x in out.stdout.split()[-2:]))
    res[a] = (statistics.median(r[0] for r in runs), max(r[1] for r in runs))
    print(f"{a:11s} load {res[a][0]:6.2f}s  peak RSS {res[a][1]:6.0f} MB")
print(f"TOTAL load {sum(v[0] for v in res.values()):.1f}s  sum peak RSS {sum(v[1] for v in res.values()):.0f} MB")
json.dump(res, open("/tmp/bench_" + base.parts[-3] + ".json", "w"))

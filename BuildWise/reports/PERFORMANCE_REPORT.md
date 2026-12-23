# BuildWise – Performance Report
Method: `tools/benchmark_agents.py` – each agent imported in a fresh process, median of 3 runs; peak RSS via `resource`. Machine: the audit container.

| Agent | Load before | Load after | RSS before | RSS after |
|---|---|---|---|---|
| property | 1.64 s | 0.69 s | 344 MB | 113 MB |
| investment | 1.57 s | 0.61 s | 328 MB | 113 MB |
| planning | 1.15 s | 0.59 s | 276 MB | 110 MB |
| workforce | 0.86 s | 0.57 s | 138 MB | 103 MB |
| budget | 2.78 s | 1.40 s | 164 MB | 184 MB |
| risk | 0.98 s | 0.65 s | 270 MB | 110 MB |
| material | 3.02 s | 2.08 s | 167 MB | 184 MB |
| report | 0.27 s | 0.26 s | 41 MB | 41 MB |
| **Total** | **12.3 s** | **~6.5 s** | **1,728 MB** | **~958 MB** |

Method of speed-up: slim, de-duplicated tables in `data_production/` (one row per property/phase instead of 150k scenario rows
and 240k task rows; 106 MB + 80 MB files no longer read). Budget/Material are slightly *larger* in RAM because they now carry
supplier/geo/price-index columns that the original lacked (needed for correctness). Request latency was already milliseconds
(full 7-task workflow ≈ 0.28 s) and is unchanged. Parity: property and workforce outputs are byte-identical to the originals
for 5 test payloads. Full data build from the original library: ≈ 5 s.

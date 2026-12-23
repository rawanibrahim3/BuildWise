BuildWise Live Data Tools
=========================
Requires: Python 3.9+ and pandas  (pip install pandas)

Files
- buildwise_live_updater.py : pulls FX (open.er-api.com), Egypt macro (World Bank), 7-day weather (Open-Meteo)
                              into tables 97-100, and imports CSVs for materials / wages / transactions.
- buildwise_data_access.py  : the layer Agents call (BuildWiseData). Auto-refreshes stale data, falls back
                              to synthetic data with is_live=False.

Quick start
1) Test first:   python buildwise_live_updater.py --data-dir ./01_Property_Investment_Project --all --dry-run
2) Real run:     python buildwise_live_updater.py --data-dir ./01_Property_Investment_Project --all
3) Schedule:     0 */6 * * * python /path/buildwise_live_updater.py --data-dir /path/01_Property_Investment_Project --all
4) Import real prices:
   python buildwise_live_updater.py --data-dir ./01_Property_Investment_Project \
     --import-csv materials ./prices.csv --verification third_party_verified
   (kinds: materials, wages, transactions)
5) In an Agent:
   from buildwise_data_access import BuildWiseData
   bw = BuildWiseData("./01_Property_Investment_Project")
   bw.fx("USD"); bw.weather("القاهرة"); bw.material_price("MAT-000001", "القاهرة")

Notes
- Open-Meteo free tier is non-commercial only; show "Weather data by Open-Meteo.com".
- FX from open.er-api.com is NOT the official CBE rate.
- Tested offline with mocked responses only; not yet run against the live APIs.
- Materials, wages and property transactions have no public API: they become live only after CSV import.

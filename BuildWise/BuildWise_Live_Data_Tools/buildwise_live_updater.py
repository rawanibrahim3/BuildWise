#!/usr/bin/env python3
"""
BuildWise live data updater.

Pulls live data into append-only snapshot tables inside the BuildWise data folder
and logs every run. Python 3.9+, standard library + pandas.

Usage:
  python buildwise_live_updater.py --data-dir ./BuildWise_V7_ALL_DATA/01_Property_Investment_Project --all
  python buildwise_live_updater.py --data-dir ... --only fx macro weather
  python buildwise_live_updater.py --data-dir ... --import-csv materials ./cbe_or_supplier_prices.csv --verification third_party_verified
  python buildwise_live_updater.py --data-dir ... --all --dry-run

Schedule (cron, every 6h):  0 */6 * * * python /path/buildwise_live_updater.py --data-dir /path --all

Sources (all free, no key):
  fx      : open.er-api.com           (USD/EUR/SAR -> EGP, daily)   -- third-party, NOT the official CBE rate
  macro   : World Bank API            (Egypt inflation, lending rate, GDP growth; annual)
  weather : Open-Meteo forecast API   (7-day daily forecast per governorate)
            Free tier is NON-COMMERCIAL only (<10k calls/day, needs attribution
            "Weather data by Open-Meteo.com"). Commercial use needs a paid plan.
No public API exists for: material prices, wages, property transactions, official CBE/CAPMAS
monthly series. Use --import-csv for those (export from the official site / supplier files).
"""
import argparse, json, os, sys, time, datetime as dt
import urllib.request, urllib.parse, urllib.error
import pandas as pd

UTC = dt.timezone.utc
NOW = lambda: dt.datetime.now(UTC).replace(microsecond=0).isoformat()

FILES = {
    "fx": "97_live_fx_rates.csv",
    "macro": "98_live_macro_indicators.csv",
    "weather": "99_live_weather_forecast.csv",
    "log": "100_live_sync_log.csv",
}
WB_INDICATORS = {
    "FP.CPI.TOTL.ZG": "Inflation, consumer prices (annual %)",
    "FR.INR.LEND": "Lending interest rate (%)",
    "NY.GDP.MKTP.KD.ZG": "GDP growth (annual %)",
}
# fallback if geo registry is missing: governorate centroids (approximate)
CENTROIDS = {'القاهرة':(30.04,31.24),'الجيزة':(30.01,31.21),'الإسكندرية':(31.20,29.92),'مطروح':(31.35,27.24),'أسيوط':(27.18,31.18),'السويس':(29.97,32.55),'الدقهلية':(31.04,31.38),'الغربية':(30.79,31.00),'بورسعيد':(31.27,32.30),'قنا':(26.16,32.72),'سوهاج':(26.56,31.70),'أسوان':(24.09,32.90),'الفيوم':(29.31,30.84),'الشرقية':(30.59,31.50),'المنوفية':(30.55,31.01),'بني سويف':(29.07,31.10),'كفر الشيخ':(31.11,30.94),'شمال سيناء':(31.13,33.80),'جنوب سيناء':(28.24,33.62),'القليوبية':(30.18,31.21),'دمياط':(31.42,31.82),'الوادي الجديد':(25.45,30.55),'البحيرة':(31.04,30.47),'المنيا':(28.11,30.75),'الأقصر':(25.69,32.64),'الإسماعيلية':(30.60,32.27),'البحر الأحمر':(27.26,33.81)}

def http_get_json(url, params=None, retries=3, timeout=30):
    if params: url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "BuildWise-live-updater/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e; time.sleep(2 ** i)
    raise RuntimeError(f"GET failed after {retries} tries: {url} ({last})")

def read(path):
    return pd.read_csv(path, encoding="utf-8-sig", low_memory=False) if os.path.exists(path) else pd.DataFrame()

def append_dedupe(path, new, key, dry):
    old = read(path)
    out = pd.concat([old, new], ignore_index=True).drop_duplicates(subset=key, keep="last")
    added = len(out) - len(old)
    if not dry: out.to_csv(path, index=False, encoding="utf-8-sig")
    return added

# ---------------- adapters ----------------
def fetch_fx():
    d = http_get_json("https://open.er-api.com/v6/latest/USD")
    if d.get("result") != "success": raise RuntimeError(f"fx bad response: {d.get('result')}")
    rates, egp = d["rates"], d["rates"]["EGP"]
    day = dt.datetime.fromtimestamp(d["time_last_update_unix"], UTC).date().isoformat()
    rows = [{"rate_date": day, "base": b, "quote": "EGP", "rate": round(egp / rates[b], 4),
             "fetched_at_utc": NOW(), "source": "open.er-api.com",
             "verification_status": "third_party_verified_not_official_cbe"} for b in ("USD", "EUR", "SAR") if b in rates]
    return pd.DataFrame(rows), ["rate_date", "base", "quote"]

def fetch_macro():
    rows = []
    for code, name in WB_INDICATORS.items():
        d = http_get_json(f"https://api.worldbank.org/v2/country/EGY/indicator/{code}", {"format": "json", "per_page": 8})
        if not isinstance(d, list) or len(d) < 2 or d[1] is None: raise RuntimeError(f"macro bad response for {code}")
        for p in d[1]:
            if p.get("value") is not None:
                rows.append({"indicator_code": code, "indicator_name": name, "year": int(p["date"]),
                             "value": round(float(p["value"]), 4), "fetched_at_utc": NOW(),
                             "source": "World Bank API", "verification_status": "third_party_verified"})
    return pd.DataFrame(rows), ["indicator_code", "year"]

def fetch_weather(data_dir):
    pts = CENTROIDS
    geo = read(os.path.join(data_dir, "61_property_geospatial_registry.csv"))
    if len(geo):  # use mean of registry coords per governorate if available
        g = geo.dropna(subset=["latitude", "longitude"]).groupby("governorate")[["latitude", "longitude"]].mean()
        pts = {k: (round(v.latitude, 3), round(v.longitude, 3)) for k, v in g.iterrows()} or CENTROIDS
    names = list(pts)
    rows = []
    for i in range(0, len(names), 10):  # batch multiple locations per call
        chunk = names[i:i + 10]
        d = http_get_json("https://api.open-meteo.com/v1/forecast", {
            "latitude": ",".join(str(pts[n][0]) for n in chunk), "longitude": ",".join(str(pts[n][1]) for n in chunk),
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max",
            "timezone": "Africa/Cairo", "forecast_days": 7})
        d = d if isinstance(d, list) else [d]
        for n, loc in zip(chunk, d):
            dd = loc["daily"]
            for j, day in enumerate(dd["time"]):
                rows.append({"governorate": n, "forecast_date": day, "temp_max_c": dd["temperature_2m_max"][j],
                             "temp_min_c": dd["temperature_2m_min"][j], "precip_mm": dd["precipitation_sum"][j],
                             "wind_max_kmh": dd["wind_speed_10m_max"][j], "fetched_at_utc": NOW(),
                             "source": "Open-Meteo.com (non-commercial free tier)", "verification_status": "third_party_verified"})
    return pd.DataFrame(rows), ["governorate", "forecast_date"]

# ---------------- CSV importers (no public API sources) ----------------
IMPORTS = {
    # kind: (target file, required columns, key)
    "materials": ("69_material_price_observations_template.csv",
                  ["material_id", "supplier_id", "governorate", "city_area", "unit", "unit_price_egp", "observed_at", "valid_until"],
                  ["material_id", "supplier_id", "observed_at"]),
    "wages": ("101_live_labor_wage_observations.csv",
              ["trade", "skill_level", "governorate", "daily_wage_egp", "observed_at"], ["trade", "skill_level", "governorate", "observed_at"]),
    "transactions": ("102_live_property_transactions.csv",
                     ["property_type", "governorate", "city_area", "area_m2", "price_egp", "transaction_date"],
                     ["property_type", "governorate", "city_area", "area_m2", "price_egp", "transaction_date"]),
}
def import_csv(data_dir, kind, src, verification, dry):
    target, req, key = IMPORTS[kind]
    df = read(src)
    miss = [c for c in req if c not in df.columns]
    if miss: raise RuntimeError(f"{src} is missing columns: {miss}")
    num = [c for c in df.columns if c in ("unit_price_egp", "daily_wage_egp", "area_m2", "price_egp")]
    for c in num: df[c] = pd.to_numeric(df[c], errors="coerce")
    bad = df[num].isna().any(axis=1) | (df[num] <= 0).any(axis=1)
    if bad.any(): print(f"  dropping {int(bad.sum())} invalid rows (non-numeric or <=0)")
    df = df[~bad].copy()
    for c in [c for c in df.columns if c.endswith(("_at", "_date")) or c == "valid_until"]:
        df[c] = pd.to_datetime(df[c], errors="coerce").dt.strftime("%Y-%m-%d")
    df = df.dropna(subset=[c for c in req if c.endswith(("_at", "_date"))])
    df["verification_status"] = verification
    df["data_source"] = f"imported:{os.path.basename(src)}"
    df["imported_at_utc"] = NOW()
    if kind == "materials": df["currency"] = "EGP"; df["price_type"] = "observed"
    return append_dedupe(os.path.join(data_dir, target), df, key, dry)

def log_run(data_dir, source, status, rows, msg, dry):
    row = pd.DataFrame([{"run_at_utc": NOW(), "source": source, "status": status, "rows_added": rows, "message": str(msg)[:300]}])
    if not dry: append_dedupe(os.path.join(data_dir, FILES["log"]), row, ["run_at_utc", "source"], False)

def mark_register(data_dir, ok_domains, dry):
    p = os.path.join(data_dir, "65_official_data_ingestion_register.csv")
    reg = read(p)
    if reg.empty: return
    if "last_sync_utc" not in reg.columns: reg["last_sync_utc"] = ""
    m = reg.dataset_domain.isin(ok_domains)
    reg.loc[m, "connection_status"] = "connected_third_party_api"; reg.loc[m, "last_sync_utc"] = NOW()
    if not dry: reg.to_csv(p, index=False, encoding="utf-8-sig")

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", required=True)
    ap.add_argument("--all", action="store_true"); ap.add_argument("--only", nargs="+", choices=["fx", "macro", "weather"])
    ap.add_argument("--import-csv", nargs=2, metavar=("KIND", "FILE"), help="KIND: " + ", ".join(IMPORTS))
    ap.add_argument("--verification", default="user_supplied_unverified",
                    choices=["official_verified", "third_party_verified", "user_supplied_unverified"])
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    if not os.path.isdir(a.data_dir): sys.exit(f"data dir not found: {a.data_dir}")
    jobs = ["fx", "macro", "weather"] if a.all else (a.only or [])
    domains, failed = [], 0
    for j in jobs:
        try:
            df, key = {"fx": fetch_fx, "macro": fetch_macro, "weather": lambda: fetch_weather(a.data_dir)}[j]()
            n = append_dedupe(os.path.join(a.data_dir, FILES[j]), df, key, a.dry_run)
            print(f"[ok] {j}: fetched {len(df)}, added {n}"); log_run(a.data_dir, j, "ok", n, "", a.dry_run)
            domains.append({"fx": "macro_economic", "macro": "macro_economic", "weather": "weather"}[j])
        except Exception as e:  # one source failing must not stop the others
            failed += 1; print(f"[FAIL] {j}: {e}"); log_run(a.data_dir, j, "failed", 0, e, a.dry_run)
    if a.import_csv:
        kind, f = a.import_csv
        if kind not in IMPORTS: sys.exit(f"unknown kind {kind}")
        try:
            n = import_csv(a.data_dir, kind, f, a.verification, a.dry_run)
            print(f"[ok] import {kind}: added {n}"); log_run(a.data_dir, "import_" + kind, "ok", n, f, a.dry_run)
        except Exception as e:
            failed += 1; print(f"[FAIL] import {kind}: {e}"); log_run(a.data_dir, "import_" + kind, "failed", 0, e, a.dry_run)
    if domains: mark_register(a.data_dir, set(domains), a.dry_run)
    return 1 if failed else 0

if __name__ == "__main__":
    sys.exit(main())

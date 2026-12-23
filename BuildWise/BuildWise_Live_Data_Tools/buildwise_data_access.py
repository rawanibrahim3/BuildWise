"""
BuildWise data access layer.  Agents call THIS instead of reading CSVs directly.

    from buildwise_data_access import BuildWiseData
    bw = BuildWiseData("./01_Property_Investment_Project", max_age_hours=24)
    bw.fx("USD")                         -> {'value':..., 'is_live':True, 'as_of':..., 'source':...}
    bw.macro("FP.CPI.TOTL.ZG")           -> latest World Bank value (inflation %)
    bw.weather("القاهرة", "2026-12-09")  -> live forecast, else monthly climate profile (is_live False)
    bw.material_price("MAT-000001", "القاهرة")  -> imported/verified price if any, else synthetic (is_live False)
    bw.wage("كهربائي", "القاهرة")         -> imported wage if any, else synthetic average

Every result carries is_live / source / as_of so an Agent can state how trustworthy the number is.
Live data refreshes automatically (fx/macro/weather) when older than max_age_hours.
Material prices, wages and property transactions have no public API: they become 'live' only after
`buildwise_live_updater.py --import-csv ...` loads real files.
"""
import os, datetime as dt
import pandas as pd
import buildwise_live_updater as upd

UTC = dt.timezone.utc
def _age_h(ts):
    try: return (dt.datetime.now(UTC) - pd.Timestamp(ts).tz_convert("UTC").to_pydatetime()).total_seconds() / 3600
    except Exception: return None

class BuildWiseData:
    def __init__(self, data_dir, max_age_hours=24, auto_refresh=True):
        self.dir, self.max_age, self.auto = data_dir, max_age_hours, auto_refresh
        self._cache = {}
        self._refreshed = False

    # ---- loading with mtime cache ----
    def _t(self, name):
        p = os.path.join(self.dir, name)
        if not os.path.exists(p): return pd.DataFrame()
        m = os.path.getmtime(p)
        if name not in self._cache or self._cache[name][0] != m:
            self._cache[name] = (m, pd.read_csv(p, encoding="utf-8-sig", low_memory=False))
        return self._cache[name][1]

    # ---- freshness / refresh ----
    def last_sync(self, source):
        log = self._t(upd.FILES["log"])
        if log.empty: return None
        ok = log[(log.source == source) & (log.status == "ok")]
        return None if ok.empty else ok.run_at_utc.max()

    def refresh(self, only=None, force=False):
        """Pull live sources that are stale. Never raises: failures leave the last good data in place."""
        only = only or ["fx", "macro", "weather"]
        stale = [s for s in only if force or (self.last_sync(s) is None) or (_age_h(self.last_sync(s)) or 1e9) > self.max_age]
        if not stale: return {"refreshed": [], "failed": []}
        try: rc = upd.main(["--data-dir", self.dir, "--only", *stale])
        except SystemExit: rc = 1
        except Exception: rc = 1
        self._refreshed = True
        return {"refreshed": stale, "exit_code": rc}

    def _fresh(self, source):
        if self.auto and not self._refreshed: self.refresh()

    # ---- live adapters ----
    def fx(self, base="USD"):
        self._fresh("fx"); t = self._t(upd.FILES["fx"])
        t = t[t.base == base] if len(t) else t
        if t.empty: return {"value": None, "is_live": False, "source": "none", "note": "no live fx; use 34_macro_scenarios assumption"}
        r = t.sort_values(["rate_date", "fetched_at_utc"]).iloc[-1]
        age = _age_h(r.fetched_at_utc)
        return {"value": float(r.rate), "is_live": age is not None and age <= self.max_age * 2, "as_of": r.rate_date, "age_hours": age, "source": r.source, "verification": r.verification_status}

    def macro(self, code):
        self._fresh("macro"); t = self._t(upd.FILES["macro"])
        t = t[t.indicator_code == code] if len(t) else t
        if t.empty: return {"value": None, "is_live": False, "source": "none"}
        r = t.sort_values("year").iloc[-1]
        return {"value": float(r.value), "is_live": True, "as_of": f"{int(r.year)} (annual)", "source": r.source, "verification": r.verification_status}

    def weather(self, governorate, date=None):
        self._fresh("weather"); t = self._t(upd.FILES["weather"])
        date = str(date or dt.date.today())
        if len(t):
            x = t[(t.governorate == governorate) & (t.forecast_date == date)]
            if len(x):
                r = x.iloc[-1]
                return {"is_live": True, "temp_max_c": float(r.temp_max_c), "temp_min_c": float(r.temp_min_c), "precip_mm": float(r.precip_mm), "wind_max_kmh": float(r.wind_max_kmh), "source": r.source, "fetched_at": r.fetched_at_utc}
        c = self._t("55_area_climate_profiles.csv"); month = int(date[5:7])
        c = c[(c.governorate == governorate) & (c.month == month)] if len(c) else c
        if c.empty: return {"is_live": False, "source": "none"}
        return {"is_live": False, "temp_avg_c": float(c.temperature_avg_c.mean()), "rainfall_mm": float(c.rainfall_mm.mean()), "source": "synthetic seasonal profile (55_area_climate_profiles)", "note": "no forecast available for this date"}

    # ---- import-fed data (no public API) ----
    def material_price(self, material_id, governorate=None):
        t = self._t("69_material_price_observations_template.csv")
        t = t[t.material_id == material_id] if len(t) else t
        if t.empty: return {"value": None, "is_live": False, "source": "none"}
        real = t[~t.verification_status.astype(str).str.startswith("synthetic")]
        use = real if len(real) else t
        if governorate is not None and (use.governorate == governorate).any(): use = use[use.governorate == governorate]
        r = use.sort_values("observed_at").iloc[-1]
        live = len(real) > 0 and (pd.isna(r.valid_until) or str(r.valid_until) >= str(dt.date.today()))
        return {"value": float(r.unit_price_egp), "unit": r.unit, "is_live": bool(live), "as_of": r.observed_at, "valid_until": r.valid_until, "source": r.data_source, "verification": r.verification_status}

    def wage(self, trade, governorate=None):
        t = self._t("101_live_labor_wage_observations.csv")
        if len(t):
            x = t[t.trade == trade]
            if governorate is not None and (x.governorate == governorate).any(): x = x[x.governorate == governorate]
            if len(x):
                r = x.sort_values("observed_at").iloc[-1]
                return {"value": float(r.daily_wage_egp), "is_live": True, "as_of": r.observed_at, "source": r.data_source, "verification": r.verification_status}
        w = self._t("03_workforce_agent.csv"); w = w[w.trade == trade] if len(w) else w
        if governorate is not None and len(w) and (w.governorate == governorate).any(): w = w[w.governorate == governorate]
        if w.empty: return {"value": None, "is_live": False, "source": "none"}
        return {"value": float(w.daily_wage_egp.mean()), "is_live": False, "source": "synthetic workforce average (03_workforce_agent)"}

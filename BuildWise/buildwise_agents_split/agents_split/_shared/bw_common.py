"""Shared helpers for the BuildWise agents (single source of truth).

Before v4 every agent carried its own copy of ``normalize``, the governorate tables, the
data-folder search and the quote loader.  The copies had already drifted apart, so the
rules now live here and the agents import them.

Contents
--------
* text/geography helpers  : ``normalize``, ``plain``, ``GOVERNORATES_EN``, ``haversine_km``,
                            ``supplier_serves``
* data location           : ``find_production_dir``, ``find_library_dir``, ``resolve_data_file``
* supplier-quote rules    : ``AVAILABLE_STATUSES``, ``build_quotes_table``, ``load_quotes_table``
"""
from __future__ import annotations

import math
import os
from pathlib import Path

import pandas as pd

# --------------------------------------------------------------------------------------
# Geography / text
# --------------------------------------------------------------------------------------
GOVERNORATES_EN = {
    "cairo": "القاهرة", "giza": "الجيزة", "alexandria": "الإسكندرية",
    "assiut": "أسيوط", "asyut": "أسيوط", "matrouh": "مطروح", "marsa matrouh": "مطروح",
    "dakahlia": "الدقهلية", "damietta": "دمياط", "qalyubia": "القليوبية",
    "south sinai": "جنوب سيناء", "north sinai": "شمال سيناء", "beheira": "البحيرة",
    "sohag": "سوهاج", "minya": "المنيا", "suez": "السويس", "monufia": "المنوفية",
    "menoufia": "المنوفية", "aswan": "أسوان", "red sea": "البحر الأحمر",
    "beni suef": "بني سويف", "luxor": "الأقصر", "sharqia": "الشرقية",
    "sharkia": "الشرقية", "faiyum": "الفيوم", "fayoum": "الفيوم",
    "gharbia": "الغربية", "qena": "قنا", "kafr el sheikh": "كفر الشيخ",
    "kafr elsheikh": "كفر الشيخ", "new valley": "الوادي الجديد",
    "ismailia": "الإسماعيلية", "port said": "بورسعيد",
}

# Governorate capitals (lat, lng).  Used for "which governorate is this point in" (approximate)
# and for the supplier service-radius check (capital-to-capital distance: an approximation).
GOVERNORATE_CENTERS = {
    "القاهرة": (30.0444, 31.2357), "الجيزة": (30.0131, 31.2089),
    "الإسكندرية": (31.2001, 29.9187), "أسيوط": (27.1801, 31.1837),
    "مطروح": (31.3543, 27.2373), "الدقهلية": (31.0409, 31.3785),
    "دمياط": (31.4165, 31.8133), "القليوبية": (30.4660, 31.1858),
    "جنوب سيناء": (28.2416, 33.6222), "شمال سيناء": (31.1316, 33.7984),
    "البحيرة": (31.0341, 30.4682), "سوهاج": (26.5591, 31.6957),
    "المنيا": (28.1099, 30.7503), "السويس": (29.9668, 32.5498),
    "المنوفية": (30.5590, 31.0100), "أسوان": (24.0889, 32.8998),
    "البحر الأحمر": (27.2579, 33.8116), "بني سويف": (29.0661, 31.0994),
    "الأقصر": (25.6872, 32.6396), "الشرقية": (30.5877, 31.5020),
    "الفيوم": (29.3084, 30.8428), "الغربية": (30.7865, 31.0004),
    "قنا": (26.1551, 32.7160), "كفر الشيخ": (31.1107, 30.9388),
    "الوادي الجديد": (25.4390, 30.5586), "الإسماعيلية": (30.6043, 32.2723),
    "بورسعيد": (31.2653, 32.3019),
}

_ARABIC_FOLD = (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ة", "ه"), ("ى", "ي"))


def normalize(text) -> str:
    """Unify names: Arabic/English, with/without hamza, with/without the word 'governorate'."""
    t = str(text).strip().lower()
    for word in ("governorate", "gov.", "محافظة", "محافظه"):
        t = t.replace(word, "")
    t = " ".join(t.replace("-", " ").replace("_", " ").split())
    t = GOVERNORATES_EN.get(t, t)
    for a, b in _ARABIC_FOLD:
        t = t.replace(a, b)
    return t.replace(" ", "")


def plain(text) -> str:
    """Simplify without translating: lower-case, no spaces/punctuation, folded hamza."""
    t = str(text).strip().lower()
    for a, b in _ARABIC_FOLD:
        t = t.replace(a, b)
    return "".join(ch for ch in t if ch.isalnum())


_CENTER_BY_KEY = {normalize(k): v for k, v in GOVERNORATE_CENTERS.items()}


def haversine_km(lat1, lng1, lat2, lng2) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def governorate_distance_km(gov_a, gov_b):
    """Capital-to-capital distance, or None if either governorate is unknown."""
    a, b = _CENTER_BY_KEY.get(normalize(gov_a)), _CENTER_BY_KEY.get(normalize(gov_b))
    if a is None or b is None:
        return None
    return haversine_km(*a, *b)


def supplier_serves(supplier_governorate, service_radius_km, target_governorate):
    """Can the supplier deliver to the target governorate?

    True / False, or None when it cannot be decided (missing governorate or radius).
    Same governorate is always True.  Otherwise capital-to-capital distance <= service radius.
    """
    if not supplier_governorate or not target_governorate or pd.isna(supplier_governorate) \
            or pd.isna(target_governorate):
        return None
    if normalize(supplier_governorate) == normalize(target_governorate):
        return True
    dist = governorate_distance_km(supplier_governorate, target_governorate)
    if dist is None or service_radius_km is None or pd.isna(service_radius_km):
        return None
    return dist <= float(service_radius_km)


def prev(context, name):
    """Result data of an earlier task from ``context['previous_results']``."""
    return (context or {}).get("previous_results", {}).get(name, {}).get("data", {}) or {}


# --------------------------------------------------------------------------------------
# Data location
# --------------------------------------------------------------------------------------
PRODUCTION_DIRNAME = "data_production"


def find_production_dir():
    """Directory with the slim, validated production tables, or None.

    Order: ``BUILDWISE_DATA_DIR`` -> ``data_production`` in any parent of this file.
    """
    env = os.environ.get("BUILDWISE_DATA_DIR")
    if env and Path(env).is_dir():
        return Path(env)
    for parent in Path(__file__).resolve().parents:
        candidate = parent / PRODUCTION_DIRNAME
        if candidate.is_dir():
            return candidate
    return None


def find_library_dir(agent_folder: str):
    """Legacy FINAL_PRO_AGENT/<agent_folder> directory (the original, large datasets), or None."""
    env = os.environ.get("BUILDWISE_LIBRARY_DIR")
    roots = [Path(env)] if env else []
    for parent in Path(__file__).resolve().parents:
        roots += [parent / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT",
                  parent / "BuildWise_Live_Data_Tools" / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT"]
    for root in roots:
        if (root / agent_folder).exists():
            return root / agent_folder
    return None


def resolve_data_file(slim_name: str | None, agent_folder: str, legacy_relative: str):
    """Find a dataset: slim production file first, original library file second.

    Returns ``(path, kind)`` where kind is ``"production"`` or ``"library"``; ``(None, None)``
    when neither exists.
    """
    prod = find_production_dir()
    if slim_name and prod is not None and (prod / slim_name).exists():
        return prod / slim_name, "production"
    lib = find_library_dir(agent_folder)
    if lib is not None and (lib / legacy_relative).exists():
        return lib / legacy_relative, "library"
    return None, None


# --------------------------------------------------------------------------------------
# Supplier-quote rules
# --------------------------------------------------------------------------------------
# quote_status values in the data: "متاح" (available), "بانتظار التأكيد" (pending confirmation),
# "منتهي" (expired).  Only a quote that is *available* may be offered as an available offer.
# (Before v4 only "expired" was excluded, so unconfirmed quotes -- half of all "usable"
# quotes -- were presented as available offers.)
AVAILABLE_STATUSES = {normalize("متاح"), "available"}

MATERIAL_KEYWORDS = {
    "cement": ["اسمنت", "cement"],
    "steel": ["حديد", "steel", "rebar"],
    "sand": ["رمل", "sand"],
    "bricks": ["طوب", "brick"],
}
UNIT_NAMES = {
    "ton": {"ton", "tons", "t", "طن"},
    "m3": {"m3", "م3", "م٣", "m³", "م³", "مترمكعب", "cubicmeter"},
    # "ألف طوبة" (1,000 bricks) is deliberately NOT a "piece": the agents' placeholder price is per piece.
    "piece": {"piece", "pieces", "pcs", "pc", "قطعه", "طوبه", "وحده"},
}
_UNIT_LOOKUP = {normalize(n): key for key, names in UNIT_NAMES.items() for n in names}


def unit_key(unit):
    return _UNIT_LOOKUP.get(normalize(unit))


def material_key(name):
    n = normalize(name)
    for key, words in MATERIAL_KEYWORDS.items():
        if any(normalize(w) in n for w in words):
            return key
    return None


def is_available_status(status) -> bool:
    return normalize(status) in AVAILABLE_STATUSES


QUOTE_TABLE_COLUMNS = [
    "quote_id", "requirement_id", "project_id", "material_id", "material_name", "unit",
    "project_governorate", "supplier_id", "supplier_name", "supplier_governorate",
    "service_radius_km", "reliability_rating", "quoted_unit_price_egp", "quoted_quantity",
    "delivery_days", "validity_days", "quote_status", "reference_unit_price_egp",
    "price_index", "catalog_stock_status",
]


def _read(path: Path, **kw):
    return pd.read_csv(path, encoding="utf-8-sig", low_memory=False, **kw)


def build_quotes_table(cleaned_dir: Path) -> pd.DataFrame:
    """Build the unified supplier-quote table from the *cleaned* source CSVs.

    Inputs (all in ``07_MATERIAL_AGENT/CLEANED_DATA``): 12_supplier_quotes, 11_project_material_requirements,
    09_supplier_master, 26_supplier_material_catalog, 04_material_agent.

    ``price_index`` = quoted price / reference list price of the SAME material_id, which makes offers for
    different SKUs of the same material (e.g. >1,000 different "cement" SKUs) comparable.
    """
    q = _read(cleaned_dir / "12_supplier_quotes.csv")
    req = _read(cleaned_dir / "11_project_material_requirements.csv",
                usecols=["requirement_id", "material_name", "unit", "governorate"]
                ).rename(columns={"governorate": "project_governorate"})
    sup = _read(cleaned_dir / "09_supplier_master.csv",
                usecols=["supplier_id", "supplier_name", "governorate", "service_radius_km", "reliability_rating"]
                ).rename(columns={"governorate": "supplier_governorate"})
    cat = _read(cleaned_dir / "26_supplier_material_catalog.csv",
                usecols=["supplier_id", "material_id", "stock_status"]
                ).rename(columns={"stock_status": "catalog_stock_status"})
    ref = _read(cleaned_dir / "04_material_agent.csv",
                usecols=["material_id", "unit_price_egp"]
                ).rename(columns={"unit_price_egp": "reference_unit_price_egp"})
    df = (q.merge(req, on="requirement_id", how="left", validate="many_to_one")
            .merge(sup, on="supplier_id", how="left", validate="many_to_one")
            .merge(cat, on=["supplier_id", "material_id"], how="left", validate="many_to_one")
            .merge(ref, on="material_id", how="left", validate="many_to_one"))
    df["price_index"] = (df["quoted_unit_price_egp"] / df["reference_unit_price_egp"]).round(4)
    df["catalog_stock_status"] = df["catalog_stock_status"].fillna("not_in_catalog")
    return df[QUOTE_TABLE_COLUMNS]


def add_eligibility(df: pd.DataFrame, target_governorate=None, per_row_target: bool = False) -> pd.DataFrame:
    """Add ``eligible`` and ``ineligible_reason`` columns.

    Rules (a quote must satisfy all):
      1. quote_status is *available*;
      2. the catalog does not say the supplier is out of stock for that material
         (``unknown``/``not_in_catalog`` stock is allowed but reported via ``stock_verified``);
      3. the supplier can serve the target governorate (service radius) -- applied only when a target is
         given AND it can be decided; ``service_area_checked`` says whether it was.  The target is
         ``target_governorate`` or, with ``per_row_target=True``, each quote's own ``project_governorate``;
      4. (v5) a supplier counts ONCE per requirement: when the same supplier has several otherwise-eligible
         quotes for the same requirement (49 such pairs exist in the data), only the most recently issued one
         (highest ``quote_id``; ids are sequential) stays eligible, the others get ``superseded_duplicate_quote``.
         Before, one supplier could compete against itself and double-count in win rates.
    """
    out = df.copy()
    status_ok = out["quote_status"].map(is_available_status)
    stock_ok = out["catalog_stock_status"].ne("out_of_stock")
    if per_row_target:
        targets = list(out["project_governorate"])
    elif target_governorate:
        targets = [target_governorate] * len(out)
    else:
        targets = None
    if targets is not None:
        serves = [supplier_serves(g, r, t)
                  for g, r, t in zip(out["supplier_governorate"], out["service_radius_km"], targets)]
        serves = pd.Series(serves, index=out.index, dtype="object")
        out["service_area_checked"] = serves.notna()
        range_ok = serves.map(lambda v: True if v is None or pd.isna(v) else bool(v))
        range_bad = serves.map(lambda v: v is not None and not pd.isna(v) and not bool(v))
    else:
        out["service_area_checked"] = False
        range_ok = pd.Series(True, index=out.index)
        range_bad = pd.Series(False, index=out.index)
    out["stock_verified"] = out["catalog_stock_status"].isin(["in_stock", "low_stock", "made_to_order"])
    base_ok = status_ok & stock_ok & range_ok
    superseded = pd.Series(False, index=out.index)
    if {"requirement_id", "supplier_id", "quote_id"} <= set(out.columns):
        cand = out[base_ok].sort_values("quote_id")
        superseded.loc[cand.index[cand.duplicated(["requirement_id", "supplier_id"], keep="last")]] = True
    reason = pd.Series("", index=out.index, dtype="object")
    reason = reason.mask(~status_ok, "quote_not_available(" + out["quote_status"].astype(str) + ")")
    reason = reason.mask(status_ok & ~stock_ok, "catalog_out_of_stock")
    reason = reason.mask(status_ok & stock_ok & range_bad, "outside_supplier_service_radius")
    reason = reason.mask(superseded, "superseded_duplicate_quote")
    out["eligible"] = base_ok & ~superseded
    out["ineligible_reason"] = reason
    return out


def prepare_quotes(df: pd.DataFrame) -> pd.DataFrame:
    """Typed, keyed copy of the unified quote table (shared by the Material and Budget agents)."""
    df = df.copy()
    df["mat_key"] = df["material_name"].map(material_key)
    df["unit_key"] = df["unit"].map(unit_key)
    df["gov_key"] = df["project_governorate"].map(normalize)
    df["price"] = pd.to_numeric(df["quoted_unit_price_egp"], errors="coerce")
    df["delivery_days"] = pd.to_numeric(df["delivery_days"], errors="coerce")
    return df[df["mat_key"].notna() & df["unit_key"].notna() & (df["price"] > 0)]


def market_price(rows: pd.DataFrame, governorate=None, enforce_radius: bool = True):
    """The ONE market-price rule for a material (used by Material AND Budget so they can never disagree).

    * only AVAILABLE quotes count (pending / expired never do);
    * basis ``eligible``: the median uses quotes a supplier could actually honour -- not catalog-out-of-stock,
      not outside the supplier's service radius, one per supplier per requirement.  (Before v5 the median also
      included suppliers that cannot reach the project: 519 quotes vs 219 eligible for cement in Cairo.)
    * if quotes are available but NONE is eligible, the available median is returned with basis
      ``available_but_no_eligible_supplier`` so callers can warn loudly instead of silently trusting it;
    * the median prefers the project's own governorate when it has quotes.
    Returns None when there is no available quote at all (the caller must then flag a missing quote).
    """
    rows = add_eligibility(rows, governorate if enforce_radius else None)
    avail = rows[rows["quote_status"].map(is_available_status)]
    if avail.empty:
        return None
    elig = rows[rows["eligible"]]
    pool, basis = (elig, "eligible") if not elig.empty else (avail, "available_but_no_eligible_supplier")
    source = "all governorates"
    if governorate:
        g = pool[pool["gov_key"] == normalize(governorate)]
        if not g.empty:
            pool, source = g, f"governorate={g['project_governorate'].iloc[0]}"
    label = "available supplier quotes" if basis == "eligible" else "available supplier quotes (none eligible)"
    return {"price": float(pool["price"].median()), "basis": basis, "rows": rows,
            "source": f"{len(pool)} {label}, {source}"
                      + (", eligible suppliers only" if basis == "eligible" else "")}


def load_quotes_table() -> tuple[pd.DataFrame | None, str]:
    """Load the unified quote table (slim production file, else built from the original cleaned CSVs)."""
    path, kind = resolve_data_file("agent_quotes.csv", "07_MATERIAL_AGENT", "MERGED_DATA/material_requirements_with_quotes.csv")
    if kind == "production":
        return _read(path), "production:agent_quotes.csv"
    lib = find_library_dir("07_MATERIAL_AGENT")
    if lib is not None and (lib / "CLEANED_DATA" / "12_supplier_quotes.csv").exists():
        return build_quotes_table(lib / "CLEANED_DATA"), "library:built from 07_MATERIAL_AGENT/CLEANED_DATA"
    return None, "none"


# --------------------------------------------------------------------------------------
# Project phases (planning + risk agents)
# --------------------------------------------------------------------------------------
PHASE_COLUMNS = ["phase_id", "project_id", "phase_sequence", "phase_name", "planned_start", "planned_end",
                 "delay_days", "status"]


def load_phases(agent_folder: str) -> tuple[pd.DataFrame | None, str]:
    """One row per project phase (80,000 rows).

    Prefers the slim production file; otherwise the small cleaned ``15_project_phases.csv``; otherwise the
    legacy task-level merged file (240,000 rows, de-duplicated by phase_id).
    """
    path, kind = resolve_data_file("agent_phases.csv", agent_folder, "CLEANED_DATA/15_project_phases.csv")
    if path is not None:
        df = _read(path, usecols=lambda c: c in PHASE_COLUMNS)
        return df.drop_duplicates(subset="phase_id"), f"{kind}:{Path(path).name}"
    path, kind = resolve_data_file(None, agent_folder, "MERGED_DATA/project_phases_with_tasks.csv")
    if path is not None:
        df = _read(path, usecols=lambda c: c in PHASE_COLUMNS)
        return df.drop_duplicates(subset="phase_id"), f"{kind}:{Path(path).name}"
    return None, "none"


# --------------------------------------------------------------------------------------
# Properties (property + investment agents)
# --------------------------------------------------------------------------------------
PROPERTY_COLUMNS = ["property_id", "governorate", "city_area", "property_type", "finishing",
                    "estimated_price_per_m2_egp",
                    "distance_to_public_transport_km", "distance_to_hospital_km", "distance_to_school_km",
                    "distance_to_market_km", "electricity_connection", "water_connection", "sewer_connection",
                    "natural_gas", "internet_fiber", "road_access"]


def load_properties(agent_folder: str) -> tuple[pd.DataFrame | None, str]:
    """One row per property (50,000 rows).

    Slim production file first; else the cleaned 01_property_agent + 14_property_extended; else the legacy
    valuation-scenario file (150,000 rows = 3 scenarios per property) de-duplicated by property_id.
    """
    path, kind = resolve_data_file("agent_properties.csv", agent_folder, "MERGED_DATA/__none__")
    if kind == "production":
        return _read(path), "production:agent_properties.csv"
    lib = find_library_dir(agent_folder)
    base = lib / "CLEANED_DATA" / "01_property_agent.csv" if lib else None
    ext = lib / "CLEANED_DATA" / "14_property_extended.csv" if lib else None
    if base is not None and base.exists() and ext.exists():
        df = _read(base).merge(_read(ext, usecols=lambda c: c in PROPERTY_COLUMNS or c == "property_id"),
                               on="property_id", how="left", suffixes=("", "_ext"))
        return df[[c for c in PROPERTY_COLUMNS if c in df.columns]], "library:01_property_agent+14_property_extended"
    path, kind = resolve_data_file(None, agent_folder, "MERGED_DATA/properties_with_valuation_scenarios.csv")
    if path is not None:
        df = _read(path, usecols=lambda c: c in PROPERTY_COLUMNS).drop_duplicates(subset="property_id")
        return df, f"{kind}:{Path(path).name}"
    return None, "none"


# project_type (as the agents receive it) -> property types whose price/m2 is a fair comparison
RESIDENTIAL_TYPES = ["شقة سكنية", "فيلا"]
COMMERCIAL_TYPES = ["محل تجاري", "مكتب إداري"]
TOURISM_TYPES = ["وحدة ساحلية"]
PROJECT_TYPE_TO_PROPERTY_TYPES = {
    "residential": RESIDENTIAL_TYPES, "سكني": RESIDENTIAL_TYPES, "فيلا": RESIDENTIAL_TYPES,
    "عمارة سكنية": RESIDENTIAL_TYPES, "مجمع سكني": RESIDENTIAL_TYPES, "تشطيب وحدات": RESIDENTIAL_TYPES,
    "commercial": COMMERCIAL_TYPES, "مبنى تجاري": COMMERCIAL_TYPES, "مبنى إداري": COMMERCIAL_TYPES,
    "office": COMMERCIAL_TYPES, "tourism": TOURISM_TYPES, "منتجع سياحي": TOURISM_TYPES,
}

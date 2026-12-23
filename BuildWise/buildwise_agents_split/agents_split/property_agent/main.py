"""Property Agent:  uvicorn main:app --port 9101
المكان من الماب (إحداثيات) أو مكتوب يدوي -> بيحدد المحافظة.
بيحسب مساحة البناء، وبيجيب ملف المنطقة (خدمات ومرافق وسعر المتر) من داتا BuildWise V6 (synthetic).
الأرقام في A تقديرية (placeholder) مش أسعار سوق حقيقية."""
from pathlib import Path
from typing import Any, Literal
from uuid import UUID

import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

AGENT_NAME = "Property Agent"
import sys  # noqa: E402
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
# v5: one copy of the governorate tables / name rules (they were duplicated here and could drift apart)
from bw_common import (GOVERNORATE_CENTERS, GOVERNORATES_EN, normalize, plain, prev)  # noqa: E402


A = {
    "coverage_ratio": 0.6,           # نسبة البناء من الأرض
    "cost_per_m2_egp": 12000,        # تكلفة المتر لو مفيش تفاصيل
    "sale_price_per_m2_egp": 20000,
    "sellable_ratio": 0.8,
    "days_per_floor": 30,
    "foundation_days": 90,
    "finishing_days": 150,
    "work_days_per_month": 26,
    "contingency_ratio": 0.1,
    "trades": {  # اسم المهنة: (يوم عمل لكل م2، أجر اليوم)
        "mason": (0.35, 450), "carpenter": (0.25, 500),
        "steel_fixer": (0.20, 500), "laborer": (0.80, 300),
    },
    "materials": {  # اسم الخامة: (كمية لكل م2، سعر الوحدة، الوحدة)
        "cement": (0.35, 4000, "ton"), "steel": (0.045, 40000, "ton"),
        "sand": (0.45, 200, "m3"), "bricks": (60, 2, "piece"),
    },
}

# ---------------- الداتا ----------------
AGENT_FOLDER = "01_PROPERTY_AGENT"
DATA_FILE = "properties_with_valuation_scenarios.csv"
DISTANCE_COLUMNS = ["distance_to_public_transport_km", "distance_to_hospital_km",
                    "distance_to_school_km", "distance_to_market_km"]
UTILITY_COLUMNS = ["electricity_connection", "water_connection", "sewer_connection",
                   "natural_gas", "internet_fiber", "road_access"]
DATA_COLUMNS = (["property_id", "governorate", "city_area", "estimated_price_per_m2_egp"]
                + DISTANCE_COLUMNS + UTILITY_COLUMNS)

def read_coordinates(p):
    """بيقرا الإحداثيات بأي شكل: lat/lng أو latitude/longitude أو location={lat,lng} أو "30.04,31.23"."""
    sources = [p]
    if isinstance(p.get("location"), dict):
        sources.append(p["location"])
    for s in sources:
        lat = next((s.get(k) for k in ("lat", "latitude") if s.get(k) is not None), None)
        lng = next((s.get(k) for k in ("lng", "lon", "long", "longitude") if s.get(k) is not None), None)
        if lat is not None and lng is not None:
            try:
                return float(lat), float(lng)
            except (TypeError, ValueError):
                raise ValueError("invalid map coordinates")
    loc = p.get("location")
    if isinstance(loc, str) and "," in loc:
        parts = loc.split(",")
        if len(parts) == 2:
            try:
                return float(parts[0]), float(parts[1])
            except ValueError:
                pass  # مش أرقام -> ده عنوان مكتوب
    return None


def governorate_from_point(lat, lng):
    """أقرب عاصمة محافظة للنقطة (تقريبي: ممكن يغلط عند الحدود بين محافظتين)."""
    if not (22 <= lat <= 31.8 and 24.5 <= lng <= 37):
        raise ValueError("selected point is outside Egypt")
    return min(GOVERNORATE_CENTERS,
               key=lambda g: (GOVERNORATE_CENTERS[g][0] - lat) ** 2
                             + (GOVERNORATE_CENTERS[g][1] - lng) ** 2)


# مدن مشهورة -> محافظتها (عشان لو المستخدم كتب اسم المدينة بس)
CITY_TO_GOVERNORATE = {
    "طنطا": "الغربية", "tanta": "الغربية", "المحلة": "الغربية",
    "المنصورة": "الدقهلية", "mansoura": "الدقهلية",
    "الزقازيق": "الشرقية", "zagazig": "الشرقية",
    "الغردقة": "البحر الأحمر", "hurghada": "البحر الأحمر",
    "شرم الشيخ": "جنوب سيناء", "sharm el sheikh": "جنوب سيناء",
    "العريش": "شمال سيناء", "arish": "شمال سيناء",
    "دمنهور": "البحيرة", "damanhour": "البحيرة",
    "بنها": "القليوبية", "benha": "القليوبية", "شبرا الخيمة": "القليوبية",
    "شبين الكوم": "المنوفية", "الخارجة": "الوادي الجديد",
    "مرسى مطروح": "مطروح", "العلمين": "مطروح",
    "6 اكتوبر": "الجيزة", "السادس من اكتوبر": "الجيزة", "6th of october": "الجيزة",
    "الشيخ زايد": "الجيزة", "sheikh zayed": "الجيزة",
    "التجمع": "القاهرة", "مدينة نصر": "القاهرة", "nasr city": "القاهرة",
    "المعادي": "القاهرة", "maadi": "القاهرة", "العاصمة الادارية": "القاهرة",
}


def governorate_from_text(text):
    """لو المستخدم كتب عنوان كامل زي "مدينة نصر، القاهرة" بندوّر جواه على اسم محافظة أو مدينة."""
    if not text:
        return None
    t = plain(text)
    candidates = {g: g for g in GOVERNORATE_CENTERS}
    candidates.update(GOVERNORATES_EN)
    candidates.update(CITY_TO_GOVERNORATE)
    for name in sorted(candidates, key=lambda n: len(plain(n)), reverse=True):
        if plain(name) and plain(name) in t:
            return candidates[name]
    return None


def resolve_location(p):
    """بيرجع (المحافظة، طريقة تحديدها) سواء المكان من الماب أو مكتوب يدوي."""
    if p.get("governorate"):
        return p["governorate"], "manual: governorate"
    point = read_coordinates(p)
    if point:
        return governorate_from_point(*point), f"map: nearest governorate to {point[0]:.4f}, {point[1]:.4f}"
    text = p.get("location") if isinstance(p.get("location"), str) else p.get("address")
    found = governorate_from_text(text)
    if found:
        return found, "manual: found in address text"
    return (text, "manual: as written") if text else (None, "not provided")


def find_data_folder():
    """بيدور على فولدر FINAL_PRO_AGENT في الفولدرات اللي فوق الملف ده."""
    for parent in Path(__file__).resolve().parents:
        for candidate in (
            parent / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT",
            parent / "BuildWise_Live_Data_Tools" / "FINAL_PRO_AGENT" / "FINAL_PRO_AGENT",
        ):
            if (candidate / AGENT_FOLDER).exists():
                return candidate / AGENT_FOLDER
    return None


def load_areas():
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "_shared"))
    from bw_common import load_properties
    df, source = load_properties(AGENT_FOLDER)   # v4: slim production file, one row per property
    if df is None:
        print(f"[{AGENT_NAME}] property data not found -> no area profile")
        return None
    df = df[[c for c in DATA_COLUMNS if c in df.columns]].copy()
    if "property_id" in df.columns:
        df = df.drop_duplicates(subset="property_id")
    for col in ["estimated_price_per_m2_egp"] + DISTANCE_COLUMNS:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    df["gov_key"] = df["governorate"].map(normalize)
    df["area_key"] = df["city_area"].map(normalize)
    print(f"[{AGENT_NAME}] loaded {len(df)} properties from {source}")
    return df


AREAS = load_areas()  # بتتحمل مرة واحدة لما الـ agent يشتغل


def area_profile(governorate=None, city_area=None):
    """ملخص المنطقة من الداتا: متوسط المسافات للخدمات، أكتر حالة للمرافق، سعر المتر."""
    if AREAS is None or AREAS.empty or not governorate:
        return None
    rows = AREAS[AREAS["gov_key"] == normalize(governorate)]
    if rows.empty:
        return None
    source = f"governorate={rows['governorate'].iloc[0]}"
    if city_area:
        c = rows[rows["area_key"] == normalize(city_area)]
        if not c.empty:
            rows = c
            source += f", city_area={c['city_area'].iloc[0]}"

    profile = {"source": f"{source} ({len(rows)} properties)"}
    price = rows["estimated_price_per_m2_egp"].median()
    if pd.notna(price):
        profile["median_price_per_m2_egp"] = round(float(price))
    distances = {}
    for col in DISTANCE_COLUMNS:
        if col in rows.columns:
            m = rows[col].median()
            if pd.notna(m):
                distances[col.replace("distance_to_", "").replace("_km", "")] = round(float(m), 2)
    profile["median_distance_km"] = distances
    utilities = {}
    for col in UTILITY_COLUMNS:
        if col in rows.columns:
            counts = rows[col].dropna().astype(str).value_counts()
            if not counts.empty:
                utilities[col] = {"most_common": counts.index[0],
                                  "share_pct": round(counts.iloc[0] / counts.sum() * 100, 1)}
    profile["utilities"] = utilities
    return profile
# ----------------------------------------


def val(payload, key, *sources):
    """الأولوية: payload ثم نتائج الـ agents السابقة ثم الافتراضات."""
    for source in (payload, *sources, A):
        if source.get(key) is not None:
            return source[key]
    raise ValueError(f"missing input: {key}")


def num(payload, key, *sources):
    try:
        x = float(val(payload, key, *sources))
    except (TypeError, ValueError) as exc:
        raise ValueError(f"missing or invalid number: {key}") from exc
    if not 0 <= x < float("inf"):
        raise ValueError(f"{key} must be a positive number")
    return x


def run_agent(p, c):
    land, floors = num(p, "land_area_m2"), num(p, "floors")
    if land <= 0 or floors < 1:
        raise ValueError("land_area_m2 must be > 0 and floors >= 1")
    coverage = num(p, "coverage_ratio")
    if not 0 < coverage <= 1:
        raise ValueError("coverage_ratio must be > 0 and <= 1 (share of the land that is built)")
    footprint = land * coverage
    governorate, location_method = resolve_location(p)
    city_area = p.get("city_area")
    return {"location": p.get("location"), "governorate": governorate,
            "location_method": location_method, "city_area": city_area,
            "project_type": p.get("project_type", "residential"),
            "land_area_m2": land, "floors": floors, "footprint_m2": round(footprint, 1),
            "built_area_m2": round(footprint * floors, 1),
            "area_profile": area_profile(governorate, city_area)}


class AgentRequest(BaseModel):
    task_id: UUID
    workflow_id: UUID
    task_type: str
    payload: dict[str, Any]
    context: dict[str, Any] = Field(default_factory=dict)


class AgentResponse(BaseModel):
    task_id: UUID
    agent_name: str
    status: Literal["success", "error"]
    data: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


app = FastAPI(title=AGENT_NAME)


@app.get("/health")
def health():
    return {"status": "healthy", "agent": AGENT_NAME, "data_loaded": AREAS is not None}


@app.post("/execute", response_model=AgentResponse)
def execute(request: AgentRequest):
    try:
        data = run_agent(request.payload, request.context)
    except (ValueError, TypeError, KeyError) as exc:
        return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME,
                             status="error", error=str(exc))
    return AgentResponse(task_id=request.task_id, agent_name=AGENT_NAME, status="success",
                         data=data, metadata={"data": "BuildWise V6 synthetic"})
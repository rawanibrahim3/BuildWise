from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_prefix="BUILDWISE_",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    property_agent_url: str | None = None
    investment_agent_url: str | None = None
    planning_agent_url: str | None = None
    workforce_agent_url: str | None = None
    budget_agent_url: str | None = None
    risk_agent_url: str | None = None
    material_agent_url: str | None = None
    report_agent_url: str | None = None

    request_timeout_seconds: float = 20.0
    max_retries: int = 3
    retry_base_delay_seconds: float = 0.5
    max_concurrent_tasks: int = 8
    max_workflow_tasks: int = 20
    database_path: str = "buildwise.db"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    api_key: str | None = None
    admin_key: str | None = None  # opens /admin/ away from the server's own computer (16+ characters)
    environment: str = "development"  # "production" makes a missing API key a start-up error

    # Location analysis (free OpenStreetMap services; see docs/LOCATION.md)
    location_contact: str = "set BUILDWISE_LOCATION_CONTACT to your email"
    nominatim_url: str = "https://nominatim.openstreetmap.org"
    photon_url: str = "https://photon.komoot.io"  # backup address search if Nominatim refuses or is down
    overpass_url: str = "https://overpass-api.de/api/interpreter"
    location_timeout_seconds: float = 25.0
    location_cache_ttl_seconds: int = 86400
    development_plans_path: str = "data/development_plans.json"
    key_places_path: str = "data/key_places.json"
    extra_places_path: str = "data/extra_places.json"
    gemini_api_key: str | None = None  # optional: web signals via Gemini + Google Search grounding
    gemini_model: str = "gemini-2.5-flash"
    google_cse_api_key: str | None = None  # legacy: Custom Search is closed to new customers
    google_cse_cx: str | None = None

    @property
    def resolved_database_path(self) -> str:
        if self.database_path == ":memory:":
            return self.database_path
        path = Path(self.database_path).expanduser()
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        return str(path.resolve())

    @property
    def resolved_development_plans_path(self) -> Path:
        path = Path(self.development_plans_path).expanduser()
        return path if path.is_absolute() else PROJECT_ROOT / path

    @property
    def resolved_extra_places_path(self) -> Path:
        path = Path(self.extra_places_path).expanduser()
        return path if path.is_absolute() else PROJECT_ROOT / path

    @property
    def resolved_key_places_path(self) -> Path:
        path = Path(self.key_places_path).expanduser()
        return path if path.is_absolute() else PROJECT_ROOT / path

    @property
    def allowed_cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def agent_urls(self) -> dict[str, str | None]:
        return {
            "property": self.property_agent_url,
            "investment": self.investment_agent_url,
            "planning": self.planning_agent_url,
            "workforce": self.workforce_agent_url,
            "budget": self.budget_agent_url,
            "risk": self.risk_agent_url,
            "material": self.material_agent_url,
            "report": self.report_agent_url,
        }


@lru_cache
def get_settings() -> Settings:
    return Settings()

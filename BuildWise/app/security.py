"""Start-up safety checks (kept free of framework imports so they are trivial to test)."""

MIN_KEY_LENGTH = 16
PRODUCTION = {"production", "prod"}


def ensure_production_safe(environment: str | None, api_key: str | None) -> None:
    """Refuse to start in production with no (or a trivially short) API key."""
    if (environment or "").strip().lower() in PRODUCTION and len((api_key or "").strip()) < MIN_KEY_LENGTH:
        raise RuntimeError(
            f"BUILDWISE_API_KEY must be set to a random value of at least {MIN_KEY_LENGTH} characters "
            "when BUILDWISE_ENVIRONMENT=production (the execution endpoints must not be open)."
        )

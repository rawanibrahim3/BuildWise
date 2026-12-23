"""Make every test hermetic: never read the developer's real .env or BUILDWISE_* variables.

(Before v4, 3 tests failed on any machine whose .env had a Gemini key or agent URLs configured.)
"""
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "buildwise_agents_split" / "agents_split" / "_shared"))


@pytest.fixture(autouse=True)
def _hermetic_settings(monkeypatch):
    for key in list(os.environ):
        if key.startswith("BUILDWISE_") and key not in ("BUILDWISE_DATA_DIR", "BUILDWISE_LIBRARY_DIR"):
            monkeypatch.delenv(key, raising=False)
    from app.config import Settings
    monkeypatch.setitem(Settings.model_config, "env_file", None)
    yield

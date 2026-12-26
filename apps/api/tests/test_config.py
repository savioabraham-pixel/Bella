"""Settings parsing.

These are pure unit tests — no database, no Redis — covering the conversions that bit
during bring-up and would otherwise fail only at container start.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from app.core.config import Settings
from tests.conftest import require_test_database


@pytest.fixture(autouse=True)
def _isolate_environment(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Strip inherited configuration.

    These tests assert what Settings does with a given input, so the container's own
    DATABASE_URL and friends must not leak in — otherwise the "missing required setting"
    case would pass only because the environment happened to supply it.
    """
    for key in list(os.environ):
        if key.isupper():
            monkeypatch.delenv(key, raising=False)
    monkeypatch.chdir(tmp_path)  # somewhere with no .env to discover


BASE_ENV = {
    "DATABASE_URL": "postgresql://u:p@db:5432/bella",
    "REDIS_URL": "redis://cache:6379/0",
}


def _settings(**overrides: str) -> Settings:
    return Settings(**{**BASE_ENV, **overrides})  # type: ignore[arg-type]


def test_cors_origins_accepts_csv() -> None:
    """Compose files supply a plain comma-separated list, not JSON."""
    settings = _settings(CORS_ORIGINS="http://a.test, http://b.test")

    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_cors_origins_accepts_json_array() -> None:
    settings = _settings(CORS_ORIGINS='["http://a.test","http://b.test"]')

    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_cors_origins_ignores_empty_entries() -> None:
    settings = _settings(CORS_ORIGINS="http://a.test,,  ,http://b.test")

    assert settings.cors_origins == ["http://a.test", "http://b.test"]


def test_sqlalchemy_url_gets_the_asyncpg_driver() -> None:
    """Pydantic renders `postgresql://`; SQLAlchemy needs the driver named."""
    settings = _settings()

    assert settings.sqlalchemy_url.startswith("postgresql+asyncpg://")


# A deployed environment has to satisfy the startup validator, so these are the minimum
# settings any non-local one must carry.
# Long enough to be accepted, and too plain for the CI secret scan to take for a real one.
REAL_SECRET = "x" * 32
DEPLOYED = {
    "AUTH_PROVIDER": "firebase",
    "FIREBASE_PROJECT_ID": "bella-prod",
    "JWT_SECRET": REAL_SECRET,
    "LLM_PROVIDER": "gemini",
    "LLM_API_KEY": "a-real-key",
}


def test_is_production_flag() -> None:
    assert _settings(ENVIRONMENT="production", **DEPLOYED).is_production is True
    assert _settings(ENVIRONMENT="local").is_production is False


def test_mock_auth_is_refused_outside_local_and_test() -> None:
    """The development identity provider must not be reachable from a deployed environment.

    `mock` believes whatever an unsigned token claims, so shipping it would mean anyone
    could mint a session as anyone.
    """
    with pytest.raises(ValueError, match="AUTH_PROVIDER=mock"):
        _settings(ENVIRONMENT="staging", JWT_SECRET=REAL_SECRET)


def test_placeholder_jwt_secret_is_refused_outside_local_and_test() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET is the development placeholder"):
        _settings(
            ENVIRONMENT="production",
            AUTH_PROVIDER="firebase",
            FIREBASE_PROJECT_ID="bella-prod",
        )


@pytest.mark.parametrize(
    ("override", "problem"),
    [
        # The value `.env.example` and `compose.yaml` publish.
        ({"JWT_SECRET": "dev-only-not-a-real-secret"}, "development placeholder"),
        ({"JWT_SECRET": "dev-only-" + "x" * 40}, "development placeholder"),
        ({"JWT_SECRET": "short"}, "shorter than 32"),
        ({"LLM_PROVIDER": "mock"}, "is mock"),
        ({"LLM_FALLBACK_PROVIDER": "mock"}, "is mock"),
        ({"LLM_API_KEY": ""}, "LLM_API_KEY is missing"),
    ],
)
def test_unsafe_settings_are_refused_outside_local_and_test(
    override: dict[str, str], problem: str
) -> None:
    with pytest.raises(ValueError, match=problem):
        _settings(ENVIRONMENT="staging", **{**DEPLOYED, **override})


def test_firebase_provider_requires_a_project_id() -> None:
    with pytest.raises(ValueError, match="FIREBASE_PROJECT_ID"):
        _settings(
            ENVIRONMENT="production",
            AUTH_PROVIDER="firebase",
            JWT_SECRET=REAL_SECRET,
        )


def test_local_environment_may_use_the_development_defaults() -> None:
    settings = _settings(ENVIRONMENT="local")

    assert settings.auth_provider == "mock"
    assert settings.jwt_secret.get_secret_value() == "dev-only-change-me"


def test_missing_required_setting_fails_loudly() -> None:
    """A missing DSN must fail at startup, not on the first query."""
    with pytest.raises(ValueError, match="database_url"):
        Settings(REDIS_URL="redis://cache:6379/0")


def test_secrets_are_not_rendered_in_repr() -> None:
    settings = _settings(JWT_SECRET="super-secret-value")

    assert "super-secret-value" not in repr(settings)


def test_the_suite_refuses_a_database_that_is_not_for_tests() -> None:
    """It empties the tables it is pointed at, and the default is the development database."""
    require_test_database("postgresql+asyncpg://u:p@db:5432/bella_test")
    with pytest.raises(pytest.exit.Exception):
        require_test_database("postgresql+asyncpg://u:p@db:5432/bella")

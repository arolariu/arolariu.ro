"""Pins exp's wire contract to the shared fixtures in docs/configuration/fixtures.

The API (C#) and the website (TypeScript) parse these same fixtures in their own test suites, so a change to an exp
response shape fails all three suites together instead of drifting silently. Values are placeholders; only the key set
and the value types are contract. ``fetchedAt`` and ``version`` are volatile and never compared.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from unittest.mock import patch

from fastapi.testclient import TestClient

_FIXTURES = Path(__file__).resolve().parents[3] / "docs" / "configuration" / "fixtures"
_VOLATILE = {"fetchedAt", "version"}

_WEBSITE_CONFIG = {
    "Auth:Clerk:PublishableKey": "pk_test_placeholder",
    "Auth:Clerk:SecretKey": "sk_test_placeholder",
    "Auth:JWT:Audience": "https://localhost:3000",
    "Auth:JWT:Issuer": "https://localhost:5000",
    "Auth:JWT:Secret": "local-secret",
    "Communication:Email:ApiKey": "",
    "Endpoints:Service:Api": "https://localhost:5000",
    "Endpoints:Storage:Blob": "http://127.0.0.1:10000",
    "FeatureManagement:website.commander.enabled": "true",
    "FeatureManagement:website.web-vitals.enabled": "false",
    "Site:Environment": "Development",
    "Site:Name": "dev.arolariu.ro",
    "Site:Url": "http://localhost:3000",
}

_API_CONFIG = {
    "Auth:JWT:Secret": "api-secret",
    "Auth:JWT:Issuer": "https://localhost:5000",
    "Auth:JWT:Audience": "https://localhost:3000",
    "Identity:Tenant:Id": "tenant-id",
    "Endpoints:Database:SQL": "Server=sql;Database=db",
    "Endpoints:Database:NoSQL": "AccountEndpoint=https://cosmos.invalid;AccountKey=a2V5",
    "Endpoints:Storage:Blob": "http://127.0.0.1:10000",
    "Endpoints:Observability:Telemetry": "https://telemetry.invalid",
    "Endpoints:AI:OCR": "https://ocr.invalid",
    "Endpoints:AI:OCR:Key": "ocr-key",
}


def _fixture(name: str) -> dict[str, Any]:
    return json.loads((_FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def _shape(value: Any) -> Any:
    """Reduce a JSON value to its key set and value types so placeholders can differ."""

    if isinstance(value, dict):
        return {key: _shape(child) for key, child in value.items() if key not in _VOLATILE}
    if isinstance(value, list):
        return [_shape(child) for child in value]
    return type(value).__name__


def _get(client: TestClient, module: str, config: dict[str, str], path: str, params: dict[str, str], target: str):
    with patch(f"{module}.get_config", return_value=config):
        return client.get(path, params=params, headers={"X-Exp-Target": target})


class TestWireContract:
    def test_run_time_api_response_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.run_time", _API_CONFIG, "/api/v1/run-time", {"for": "api"}, "api")

        assert response.status_code == 200
        assert _shape(response.json()) == _shape(_fixture("run-time.api"))
        assert response.json()["config"] == _fixture("run-time.api")["config"]

    def test_run_time_website_response_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.run_time", _WEBSITE_CONFIG, "/api/v1/run-time", {"for": "website"}, "website")

        assert response.status_code == 200
        assert _shape(response.json()) == _shape(_fixture("run-time.website"))
        assert response.json()["config"] == _fixture("run-time.website")["config"]
        assert response.json()["features"] == _fixture("run-time.website")["features"]

    def test_build_time_api_response_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.build_time", _API_CONFIG, "/api/v1/build-time", {"for": "api"}, "api")

        assert response.status_code == 200
        assert _shape(response.json()) == _shape(_fixture("build-time.api"))
        assert response.json()["config"] == _fixture("build-time.api")["config"]

    def test_build_time_website_response_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.build_time", _WEBSITE_CONFIG, "/api/v1/build-time", {"for": "website"}, "website")

        assert response.status_code == 200
        assert _shape(response.json()) == _shape(_fixture("build-time.website"))
        assert response.json()["config"] == _fixture("build-time.website")["config"]

    def test_config_value_response_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.config", _WEBSITE_CONFIG, "/api/v1/config", {"name": "Site:Name"}, "website")

        assert response.status_code == 200
        assert _shape(response.json()) == _shape(_fixture("config-value"))
        assert response.json()["value"] == _fixture("config-value")["value"]

    def test_missing_required_keys_error_matches_fixture(self, client: TestClient) -> None:
        response = _get(client, "api.run_time", {}, "/api/v1/run-time", {"for": "api"}, "api")

        assert response.status_code == 500
        assert response.json() == _fixture("error-missing-keys")

    def test_unauthorized_error_matches_fixture(self, client: TestClient, monkeypatch) -> None:
        monkeypatch.setenv("INFRA", "azure")

        response = _get(client, "api.run_time", _API_CONFIG, "/api/v1/run-time", {"for": "api"}, "api")

        assert response.status_code == 401
        assert response.json() == _fixture("error-unauthorized")

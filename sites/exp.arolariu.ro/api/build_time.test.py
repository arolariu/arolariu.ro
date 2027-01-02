"""Tests for the /api/v1/build-time slice."""

from __future__ import annotations

from unittest.mock import patch

from fastapi.testclient import TestClient

_FULL_WEBSITE_CONFIG: dict[str, str] = {
    "Auth:Clerk:PublishableKey": "pk_test_placeholder",
    "Auth:Clerk:SecretKey": "sk_test_placeholder",
    "Auth:JWT:Audience": "https://localhost:3000",
    "Auth:JWT:Issuer": "https://localhost:5000",
    "Auth:JWT:Secret": "local-secret",
    "Endpoints:Service:Api": "https://localhost:5000",
    "Endpoints:Storage:Blob": "http://127.0.0.1:10000",
    "Site:Environment": "Development",
    "Site:Name": "dev.arolariu.ro",
    "Site:Url": "http://localhost:3000",
}

_EMPTY_CONFIG: dict[str, str] = {}

_FULL_API_CONFIG: dict[str, str] = {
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


class TestBuildTimeValidation:
    def test_returns_400_without_for_param(self, client: TestClient):
        with patch("api.build_time.get_config", return_value=_EMPTY_CONFIG):
            response = client.get("/api/v1/build-time", headers={"X-Exp-Target": "website"})

        assert response.status_code == 400

    def test_returns_400_for_unknown_target(self, client: TestClient):
        with patch("api.build_time.get_config", return_value=_EMPTY_CONFIG):
            response = client.get("/api/v1/build-time", params={"for": "unknown"})

        assert response.status_code == 400

    def test_returns_500_when_required_keys_missing(self, client: TestClient):
        with patch("api.build_time.get_config", return_value=_EMPTY_CONFIG):
            response = client.get(
                "/api/v1/build-time",
                params={"for": "website"},
                headers={"X-Exp-Target": "website"},
            )

        body = response.json()
        assert response.status_code == 500
        assert "missingRequiredKeys" in body


class TestBuildTimeAuthorization:
    def test_returns_401_in_azure_mode_without_identity(self, client: TestClient, monkeypatch):
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CALLER_API_IDS", "api-1")
        monkeypatch.setenv("EXP_CALLER_WEBSITE_IDS", "website-1")

        with patch("api.build_time.get_config", return_value=_FULL_WEBSITE_CONFIG):
            response = client.get("/api/v1/build-time", params={"for": "api"})

        assert response.status_code == 401


class TestBuildTimeApiDocument:
    def test_returns_only_the_telemetry_endpoint_for_the_api(self, client: TestClient):
        with patch("api.build_time.get_config", return_value=_FULL_API_CONFIG):
            response = client.get(
                "/api/v1/build-time",
                params={"for": "api"},
                headers={"X-Exp-Target": "api"},
            )

        assert response.status_code == 200
        assert response.json()["config"] == {"Endpoints:Observability:Telemetry": "https://telemetry.invalid"}


class TestBuildTimeContract:
    def test_selects_the_requested_label_when_the_store_is_label_aware(self, client: TestClient, appconfig):
        appconfig.settings[("Site:Name", "PRODUCTION")] = "arolariu.ro"

        with patch("api.build_time.get_config_for_label", return_value=_FULL_WEBSITE_CONFIG) as for_label:
            response = client.get(
                "/api/v1/build-time",
                params={"for": "website", "label": "production"},
                headers={"X-Exp-Target": "website"},
            )

        assert response.status_code == 200
        for_label.assert_called_once_with("PRODUCTION")

    def test_returns_build_time_config_for_website(self, client: TestClient):
        with patch("api.build_time.get_config", return_value=_FULL_WEBSITE_CONFIG):
            response = client.get(
                "/api/v1/build-time",
                params={"for": "website"},
                headers={"X-Exp-Target": "website"},
            )

        body = response.json()
        assert response.status_code == 200
        assert body["target"] == "website"
        assert body["contractVersion"] == "1"
        assert body["config"]["Endpoints:Service:Api"] == "https://localhost:5000"
        assert "Auth:JWT:Secret" not in body["config"]
        assert response.headers.get("Cache-Control") == "no-store"

    def test_website_document_never_serves_the_clerk_secret_key(self, client: TestClient):
        assert _FULL_WEBSITE_CONFIG["Auth:Clerk:SecretKey"]

        with patch("api.build_time.get_config", return_value=_FULL_WEBSITE_CONFIG):
            response = client.get(
                "/api/v1/build-time",
                params={"for": "website"},
                headers={"X-Exp-Target": "website"},
            )

        assert response.status_code == 200
        assert "Auth:Clerk:SecretKey" not in response.json()["config"]
        assert "sk_test_placeholder" not in response.text

    def test_website_document_does_not_require_the_clerk_secret_key(self, client: TestClient):
        config_without_secret = {k: v for k, v in _FULL_WEBSITE_CONFIG.items() if k != "Auth:Clerk:SecretKey"}

        with patch("api.build_time.get_config", return_value=config_without_secret):
            response = client.get(
                "/api/v1/build-time",
                params={"for": "website"},
                headers={"X-Exp-Target": "website"},
            )

        assert response.status_code == 200
        assert response.json()["config"]["Auth:Clerk:PublishableKey"] == "pk_test_placeholder"

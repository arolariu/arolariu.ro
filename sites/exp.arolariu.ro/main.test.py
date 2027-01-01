"""Tests for the exp FastAPI composition root."""

from __future__ import annotations

from collections.abc import Iterator
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from config.loader import ConfigLoaderStats


@pytest.fixture(autouse=True)
def mock_config(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Mock config dependencies for probe and routing tests."""

    test_config = {
        "Auth:Clerk:PublishableKey": "pk_test_placeholder",
        "Auth:Clerk:SecretKey": "sk_test_placeholder",
        "Auth:JWT:Audience": "https://localhost:3000",
        "Auth:JWT:Issuer": "https://localhost:5000",
        "Endpoints:Service:Api": "https://localhost:5000",
        "Endpoints:Storage:Blob": "http://127.0.0.1:10000",
        "Site:Environment": "Development",
        "Site:Name": "dev.arolariu.ro",
        "Site:Url": "http://localhost:3000",
    }

    with (
        patch("api.health.get_config", return_value=test_config),
        patch(
            "api.health.get_config_stats",
            return_value=ConfigLoaderStats(
                keys_loaded=len(test_config),
                load_count=1,
                last_loaded_at="2026-03-07T00:00:00+00:00",
            ),
        ),
    ):
        yield


class TestOperationalProbes:
    def test_returns_healthy(self, client: TestClient):
        response = client.get("/api/health")
        body = response.json()

        assert response.status_code == 200
        assert body["status"] == "Healthy"
        assert body["requestsServed"] == 1
        assert body["requestsByPath"]["/api/health"] == 1
        assert body["configKeysLoaded"] == 9
        assert body["configLoadCount"] == 1
        assert body["hostname"]
        assert body["processId"] > 0
        assert body["configResponsesServed"] == 0
        assert body["configResponsesByCaller"] == {}
        assert body["configValuesByCaller"] == {}

    def test_returns_ready(self, client: TestClient):
        response = client.get("/api/ready")
        body = response.json()

        assert response.status_code == 200
        assert body["status"] == "Ready"
        assert response.headers.get("X-Request-Id")
        assert response.headers.get("X-Content-Type-Options") == "nosniff"
        assert body["keysLoaded"] == 9

    def test_health_tracks_served_config_metrics(self, client: TestClient):
        website_config = {
            "Auth:Clerk:PublishableKey": "pk_test_placeholder",
            "Auth:Clerk:SecretKey": "sk_test_placeholder",
            "Auth:JWT:Audience": "https://localhost:3000",
            "Auth:JWT:Issuer": "https://localhost:5000",
            "Endpoints:Service:Api": "https://localhost:5000",
            "Endpoints:Storage:Blob": "http://127.0.0.1:10000",
            "Site:Environment": "Development",
            "Site:Name": "dev.arolariu.ro",
            "Site:Url": "http://localhost:3000",
        }

        with (
            patch("api.build_time.get_config", return_value=website_config),
            patch("api.config.get_config", return_value=website_config),
        ):
            build_time_response = client.get(
                "/api/v1/build-time",
                params={"for": "website"},
                headers={"X-Exp-Target": "website"},
            )
            config_response = client.get(
                "/api/v1/config",
                params={"name": "Endpoints:Service:Api"},
                headers={"X-Exp-Target": "website"},
            )

        health_response = client.get("/api/health")
        body = health_response.json()

        assert build_time_response.status_code == 200
        assert config_response.status_code == 200
        assert health_response.status_code == 200
        assert body["configResponsesServed"] == 2
        assert body["configValuesServed"] == 10
        assert body["configResponsesByEndpoint"] == {"build-time": 1, "config": 1}
        assert body["configResponsesByTarget"] == {"website": 2}
        assert body["configResponsesByCaller"] == {"local:website": 2}
        assert body["configValuesByTarget"] == {"website": 10}
        assert body["configValuesByCaller"] == {"local:website": 10}
        assert body["configValuesByName"]["Endpoints:Service:Api"] == 2
        assert body["requestsServed"] == 3


class TestLegacyRoutesRemoved:
    @pytest.mark.parametrize("path", ["/api/v2/build-time", "/api/v2/run-time", "/api/v2/config"])
    def test_returns_404_for_removed_routes(self, client: TestClient, path: str):
        response = client.get(path)
        assert response.status_code == 404


class TestRequestCorrelation:
    def test_preserves_upstream_request_id(self, client: TestClient):
        upstream_request_id = "trace-request-correlation-id"

        response = client.get(
            "/api/ready",
            headers={"X-Request-Id": upstream_request_id},
        )

        assert response.status_code == 200
        assert response.headers.get("X-Request-Id") == upstream_request_id


class TestStartup:
    def test_seeds_the_emulator_before_priming_the_snapshot(self) -> None:
        """Seeding must finish before the first snapshot is read from the emulator."""

        calls: list[str] = []
        with (
            patch("main.seed_emulator_from_environment", side_effect=lambda: calls.append("seed")),
            patch("main.load_config", side_effect=lambda: calls.append("load")),
        ):
            from main import app

            with TestClient(app):
                pass

        assert calls == ["seed", "load"]

    def test_startup_fails_when_seeding_fails(self) -> None:
        """A seeding failure must stop startup instead of serving an empty snapshot."""

        with (
            patch("main.seed_emulator_from_environment", side_effect=RuntimeError("emulator unreachable")),
            patch("main.load_config") as load,
        ):
            from main import app

            with pytest.raises(RuntimeError, match="emulator unreachable"), TestClient(app):
                pass

        load.assert_not_called()


class TestHealthFailureCounterMiddleware:
    """The failure counter must fire on a real readiness failure, and only then."""

    def test_records_counter_on_readiness_failure(self, client: TestClient) -> None:
        """A 503 from /api/ready must record exactly one check=config measurement."""

        with (
            patch("main.record_health_failure_metric") as recorder,
            patch("api.health.get_config", side_effect=RuntimeError("config unavailable")),
        ):
            response = client.get("/api/ready")

        assert response.status_code == 503
        recorder.assert_called_once_with(check="config")

    def test_records_nothing_when_readiness_succeeds(self, client: TestClient) -> None:
        """A healthy readiness probe must not touch the counter."""

        with patch("main.record_health_failure_metric") as recorder:
            response = client.get("/api/ready")

        assert response.status_code == 200
        recorder.assert_not_called()

    def test_records_nothing_for_liveness(self, client: TestClient) -> None:
        """/api/health is pure liveness and always 200, so it has no failure state."""

        with patch("main.record_health_failure_metric") as recorder:
            response = client.get("/api/health")

        assert response.status_code == 200
        recorder.assert_not_called()

    def test_records_nothing_for_non_health_route(self, client: TestClient) -> None:
        """A 5xx on a normal route must not be attributed to the health counter."""

        with (
            patch("main.record_health_failure_metric") as recorder,
            patch("api.config.get_config", side_effect=RuntimeError("boom")),
        ):
            client.get("/api/v1/config")

        recorder.assert_not_called()

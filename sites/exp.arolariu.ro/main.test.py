"""Tests for the exp FastAPI composition root."""

from __future__ import annotations

import logging
import uuid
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
        assert body["configValuesServed"] == 9
        assert body["configResponsesByEndpoint"] == {"build-time": 1, "config": 1}
        assert body["configResponsesByTarget"] == {"website": 2}
        assert body["configResponsesByCaller"] == {"local:website": 2}
        assert body["configValuesByTarget"] == {"website": 9}
        assert body["configValuesByCaller"] == {"local:website": 9}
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

    @pytest.mark.parametrize("hostile", ["abc forged=1 client=admin", "x" * 200, "tab\there", "semi;colon"])
    def test_an_unsafe_upstream_request_id_is_replaced_and_never_logged(
        self, client: TestClient, caplog: pytest.LogCaptureFixture, hostile: str
    ) -> None:
        caplog.set_level(logging.INFO)

        response = _get_build_time(client, {"X-Request-Id": hostile})

        echoed = response.headers["X-Request-Id"]
        assert echoed != hostile
        assert uuid.UUID(echoed)
        assert hostile not in caplog.text
        line = next(
            record.getMessage() for record in caplog.records if record.getMessage().startswith("config_request")
        )
        assert f"request_id={echoed} " in line


_WEBSITE_CONFIG = {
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

_CLIENT_HEADERS = {"X-Exp-Client": "website-build", "X-Exp-Version": "abc1234", "X-Exp-Instance": "ci-1"}


def _get_build_time(client: TestClient, extra_headers: dict[str, str] | None = None):
    with patch("api.build_time.get_config", return_value=_WEBSITE_CONFIG):
        return client.get(
            "/api/v1/build-time",
            params={"for": "website"},
            headers={"X-Exp-Target": "website", **(extra_headers or {})},
        )


class TestClientAttribution:
    def test_config_delivery_counts_by_client_name(self, client: TestClient) -> None:
        _get_build_time(client, _CLIENT_HEADERS)

        body = client.get("/api/health").json()

        assert body["configResponsesByClient"] == {"website-build": 1}

    def test_health_reports_connected_clients(self, client: TestClient) -> None:
        _get_build_time(client, _CLIENT_HEADERS)
        _get_build_time(client, _CLIENT_HEADERS)

        clients = client.get("/api/health").json()["connectedClients"]

        assert len(clients) == 1
        assert clients[0]["name"] == "website-build"
        assert clients[0]["version"] == "abc1234"
        assert clients[0]["instance"] == "ci-1"
        assert clients[0]["requestCount"] == 2
        assert clients[0]["lastTarget"] == "website"
        assert clients[0]["lastStage"] == "build-time"

    def test_request_log_line_carries_client_version_and_instance(
        self, client: TestClient, caplog: pytest.LogCaptureFixture
    ) -> None:
        caplog.set_level(logging.INFO)

        _get_build_time(client, _CLIENT_HEADERS)

        lines = [record.getMessage() for record in caplog.records if record.getMessage().startswith("config_request")]
        assert len(lines) == 1
        assert "client=website-build" in lines[0]
        assert "client_version=abc1234" in lines[0]
        assert "client_instance=ci-1" in lines[0]
        assert "target=website" in lines[0]
        assert "stage=build-time" in lines[0]
        assert "status=200" in lines[0]

    def test_log_line_never_contains_configuration_values(
        self, client: TestClient, caplog: pytest.LogCaptureFixture
    ) -> None:
        caplog.set_level(logging.DEBUG)

        _get_build_time(client, _CLIENT_HEADERS)

        assert "sk_test_placeholder" not in caplog.text
        assert "local-secret" not in caplog.text

    def test_a_hostile_client_header_is_sanitized_in_the_log(
        self, client: TestClient, caplog: pytest.LogCaptureFixture
    ) -> None:
        caplog.set_level(logging.INFO)

        _get_build_time(
            client,
            {"X-Exp-Client": "WEBSITE\x01", "X-Exp-Version": "v1 \x01\x7f" + "z" * 10_000, "X-Exp-Instance": "i" * 500},
        )

        line = next(
            record.getMessage() for record in caplog.records if record.getMessage().startswith("config_request")
        )
        assert "client=unknown" in line
        assert "\x01" not in line
        assert "\x7f" not in line
        assert len(line) < 400

    def test_an_unknown_config_path_is_logged_as_the_other_stage_but_not_registered(
        self, client: TestClient, caplog: pytest.LogCaptureFixture
    ) -> None:
        caplog.set_level(logging.INFO)

        client.get("/api/v1/nope%0d%0aforged=1", headers=_CLIENT_HEADERS)

        line = next(
            record.getMessage() for record in caplog.records if record.getMessage().startswith("config_request")
        )
        assert "stage=other" in line
        assert "status=404" in line
        assert "forged=1" not in line
        assert "\r" not in line
        assert "\n" not in line
        body = client.get("/api/health").json()
        assert body["connectedClients"] == []
        assert body["configResponsesByClient"] == {}

    def test_a_rejected_request_is_logged_but_never_registered(
        self, client: TestClient, caplog: pytest.LogCaptureFixture, monkeypatch
    ) -> None:
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CALLER_API_IDS", "api-1")
        monkeypatch.setenv("EXP_CALLER_WEBSITE_IDS", "website-1")
        caplog.set_level(logging.INFO)

        response = _get_build_time(client, {"X-Exp-Client": "anonymous-probe"})

        assert response.status_code == 401
        assert any(
            "client=anonymous-probe" in record.getMessage() and "status=401" in record.getMessage()
            for record in caplog.records
        )
        body = client.get("/api/health").json()
        assert body["connectedClients"] == []
        assert body["configResponsesByClient"] == {}

    def test_rejected_requests_never_use_up_the_client_name_table(self, client: TestClient, monkeypatch) -> None:
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CALLER_API_IDS", "api-1")
        monkeypatch.setenv("EXP_CALLER_WEBSITE_IDS", "website-1")
        for index in range(40):
            assert _get_build_time(client, {"X-Exp-Client": f"probe-{index:02d}"}).status_code == 401

        monkeypatch.setenv("INFRA", "local")
        _get_build_time(client, _CLIENT_HEADERS)

        body = client.get("/api/health").json()
        assert body["configResponsesByClient"] == {"website-build": 1}
        assert [entry["name"] for entry in body["connectedClients"]] == ["website-build"]

    def test_redirects_never_use_up_the_client_name_table(self, client: TestClient, monkeypatch) -> None:
        # A trailing slash is redirected by the router before any authorization runs, so it is answered for anyone.
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CALLER_API_IDS", "api-1")
        monkeypatch.setenv("EXP_CALLER_WEBSITE_IDS", "website-1")
        for index in range(40):
            redirected = client.get(
                "/api/v1/build-time/",
                params={"for": "website"},
                headers={"X-Exp-Client": f"probe-{index:02d}"},
                follow_redirects=False,
            )
            assert 300 <= redirected.status_code < 400

        monkeypatch.setenv("INFRA", "local")
        _get_build_time(client, _CLIENT_HEADERS)

        body = client.get("/api/health").json()
        assert body["configResponsesByClient"] == {"website-build": 1}
        assert [entry["name"] for entry in body["connectedClients"]] == ["website-build"]

    def test_forged_client_header_does_not_change_the_response_or_status(self, client: TestClient) -> None:
        plain = _get_build_time(client)
        forged = _get_build_time(client, {"X-Exp-Client": "evil-client", "X-Exp-Version": "666", "X-Exp-Instance": "x"})

        def comparable(response) -> dict:
            body = response.json()
            body.pop("fetchedAt")
            return body

        assert forged.status_code == plain.status_code == 200
        assert comparable(forged) == comparable(plain)

    def test_a_forged_client_header_does_not_bypass_authorization(self, client: TestClient, monkeypatch) -> None:
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CALLER_API_IDS", "api-1")
        monkeypatch.setenv("EXP_CALLER_WEBSITE_IDS", "website-1")

        response = _get_build_time(client, {"X-Exp-Client": "website-server"})

        assert response.status_code == 401

    def test_a_thousand_distinct_client_names_stay_bounded(self, client: TestClient) -> None:
        for index in range(1000):
            _get_build_time(client, {"X-Exp-Client": f"c{index:04d}", "X-Exp-Instance": f"i{index}"})

        body = client.get("/api/health").json()

        assert len(body["configResponsesByClient"]) <= 33
        assert body["configResponsesByClient"]["other"] == 1000 - 32
        assert len(body["connectedClients"]) <= 64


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

"""Tests for the /admin configuration editor."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def clean_loader(monkeypatch: pytest.MonkeyPatch) -> None:
    """Give each test a pristine in-memory snapshot and restore the module state afterwards."""

    import config.loader as config_loader

    for name, value in (
        ("_config", {}),
        ("_loaded", False),
        ("_last_loaded_at", None),
        ("_last_loaded_at_utc", None),
        ("_load_count", 0),
        ("_config_by_label", {}),
    ):
        monkeypatch.setattr(config_loader, name, value)


class TestAdminMeta:
    def test_admin_meta_returns_registered_clients_and_scope(self, client: TestClient):
        from runtime.clients import ClientIdentity, record_client_request

        record_client_request(ClientIdentity("website-build", "abc1234", "ci-1"), target="website", stage="build-time")

        response = client.get("/admin/api/meta")

        assert response.status_code == 200
        body = response.json()
        assert body["clientsScope"] == "this exp process only"
        assert [entry["name"] for entry in body["clients"]] == ["website-build"]
        assert body["clients"][0]["lastStage"] == "build-time"
        assert body["clients"][0]["requestCount"] == 1

    def test_admin_meta_requires_auth_in_azure_mode(self, client: TestClient, monkeypatch):
        monkeypatch.setenv("INFRA", "azure")

        response = client.get("/admin/api/meta")

        assert response.status_code == 401

    def test_admin_meta_refuses_an_unsupported_infra_mode(self, client: TestClient, monkeypatch):
        monkeypatch.setenv("INFRA", "locl")

        response = client.get("/admin/api/meta")

        assert response.status_code == 500

    def test_admin_meta_lists_api_for_the_telemetry_key(self, client: TestClient):
        response = client.get("/admin/api/meta")

        targets = response.json()["buildTimeTargetsByKey"]
        assert "api" in targets["Endpoints:Observability:Telemetry"]
        assert "Endpoints:Database:SQL" not in targets

    def test_admin_meta_lists_website_for_the_clerk_secret_it_reads_only_at_startup(self, client: TestClient):
        response = client.get("/admin/api/meta")

        assert response.json()["buildTimeTargetsByKey"]["Auth:Clerk:SecretKey"] == ["website"]

    def test_admin_page_contains_the_connected_clients_panel(self, client: TestClient):
        response = client.get("/admin")

        assert response.status_code == 200
        assert "Connected clients" in response.text
        assert 'id="clients-body"' in response.text
        assert '<th class="col-apply">Applies</th>' in response.text


class TestAdminUnsupportedInfraMode:
    @pytest.mark.parametrize("infra", ["locl", "production"])
    def test_admin_refuses_every_request_when_the_infra_mode_is_unsupported(
        self, client: TestClient, appconfig, monkeypatch, infra
    ):
        monkeypatch.setenv("INFRA", infra)

        get_response = client.get("/admin/api/config")
        put_response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert get_response.status_code == 500
        assert put_response.status_code == 500
        assert "infrastructure mode" in put_response.json()["error"]
        assert appconfig.settings == {}

    def test_admin_stays_open_in_the_proxy_mode(self, client: TestClient, appconfig, monkeypatch):
        monkeypatch.setenv("INFRA", "proxy")

        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert response.status_code == 201


class TestAdminPutConfig:
    def test_put_persists_to_emulator_when_connection_string_set(self, client: TestClient, appconfig):
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"

        with patch("api.admin.refresh_config") as refresh:
            response = client.put("/admin/api/config/Site:Name", json={"value": "renamed.arolariu.ro"})

        assert response.status_code == 200
        assert response.json() == {
            "key": "Site:Name",
            "value": "renamed.arolariu.ro",
            "label": "DEVELOPMENT",
            "existed": True,
            "persisted": True,
            "refreshed": True,
        }
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "renamed.arolariu.ro"
        refresh.assert_called_once_with()

    def test_put_is_visible_to_label_scoped_readers_immediately(self, client: TestClient, appconfig, clean_loader):
        import config.loader as config_loader

        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"
        assert config_loader.get_config_for_label("PRODUCTION")["Site:Name"] == "dev.arolariu.ro"

        response = client.put("/admin/api/config/Site:Name", json={"value": "renamed.arolariu.ro"})

        assert response.status_code == 200
        assert config_loader.get_config_for_label("PRODUCTION")["Site:Name"] == "renamed.arolariu.ro"

    def test_put_updates_a_registered_flag_under_its_feature_management_key(self, client: TestClient, appconfig):
        appconfig.settings[("FeatureManagement:website.commander.enabled", "DEVELOPMENT")] = "true"

        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/website.commander.enabled", json={"value": False})

        assert response.status_code == 200
        assert response.json()["key"] == "FeatureManagement:website.commander.enabled"
        assert appconfig.settings == {("FeatureManagement:website.commander.enabled", "DEVELOPMENT"): "false"}

    def test_put_creates_a_registered_flag_under_its_feature_management_key(self, client: TestClient, appconfig):
        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/WEBSITE.web-vitals.enabled", json={"value": True})

        assert response.status_code == 201
        assert appconfig.settings == {("FeatureManagement:website.web-vitals.enabled", "DEVELOPMENT"): "true"}

    def test_put_creates_a_new_key_with_201(self, client: TestClient, appconfig):
        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/Site:Extra", json={"value": 5})

        assert response.status_code == 201
        assert response.json()["existed"] is False
        assert appconfig.settings[("Site:Extra", "DEVELOPMENT")] == "5"

    def test_put_updates_the_stored_spelling_of_a_key_sent_in_another_case(self, client: TestClient, appconfig):
        appconfig.settings[("Custom:Key", "DEVELOPMENT")] = "old"

        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/custom:key", json={"value": "new"})

        assert response.status_code == 200
        assert response.json()["key"] == "Custom:Key"
        assert appconfig.settings == {("Custom:Key", "DEVELOPMENT"): "new"}

    def test_put_spells_a_registry_key_canonically_when_it_is_not_stored_yet(self, client: TestClient, appconfig):
        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/site:name", json={"value": "dev"})

        assert response.status_code == 201
        assert appconfig.settings == {("Site:Name", "DEVELOPMENT"): "dev"}

    @pytest.mark.parametrize("key", ["%20", "Site:Na%09me", "Site:Name%00"])
    def test_put_rejects_a_blank_or_control_character_key(self, client: TestClient, appconfig, key):
        response = client.put(f"/admin/api/config/{key}", json={"value": "x"})

        assert response.status_code == 400
        assert "key" in response.json()["error"].lower()
        assert appconfig.settings == {}

    @pytest.mark.parametrize(("value", "text"), [(True, "true"), (False, "false"), (1.5, "1.5")])
    def test_put_stores_json_scalars_as_json_text(self, client: TestClient, appconfig, value, text):
        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/Flag:Value", json={"value": value})

        assert response.status_code == 201
        assert response.json()["value"] == text
        assert appconfig.settings[("Flag:Value", "DEVELOPMENT")] == text

    @pytest.mark.parametrize("value", [[1], {"a": 1}])
    def test_put_rejects_structured_values(self, client: TestClient, appconfig, value):
        response = client.put("/admin/api/config/Flag:Value", json={"value": value})

        assert response.status_code == 400
        assert "string, number, or boolean" in response.json()["error"]
        assert appconfig.settings == {}

    def test_put_rejects_a_body_that_is_not_an_object(self, client: TestClient, appconfig):
        response = client.put("/admin/api/config/Site:Name", json=["x"])

        assert response.status_code == 400
        assert appconfig.settings == {}

    @pytest.mark.parametrize("label", ["development", " DEVELOPMENT "])
    def test_put_normalizes_the_local_label(self, client: TestClient, appconfig, label):
        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x", "label": label})

        assert response.status_code == 201
        assert response.json()["label"] == "DEVELOPMENT"
        assert appconfig.settings == {("Site:Name", "DEVELOPMENT"): "x"}

    @pytest.mark.parametrize("label", ["PRODUCTION", "staging"])
    def test_put_rejects_a_label_the_local_emulator_never_serves(self, client: TestClient, appconfig, label):
        response = client.put("/admin/api/config/Site:Name", json={"value": "x", "label": label})

        assert response.status_code == 400
        assert "DEVELOPMENT" in response.json()["error"]
        assert appconfig.settings == {}

    def test_put_reports_a_failed_persist_without_leaking_the_provider_error(self, client: TestClient, appconfig):
        class BrokenClient:
            def __enter__(self):
                return self

            def __exit__(self, *exc_info):
                return None

            def add_configuration_setting(self, setting):
                raise OSError("emulator down at http://internal-host:8483")

        import config.emulator as emulator

        with patch.object(emulator, "_create_client", return_value=BrokenClient()):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert response.status_code == 500
        assert "Failed to persist" in response.json()["error"]
        assert "internal-host" not in response.text

    def test_put_reports_a_failed_refresh_after_a_committed_write(self, client: TestClient, appconfig):
        with patch("api.admin.refresh_config", side_effect=RuntimeError("emulator went away")):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert response.status_code == 201
        assert response.json()["persisted"] is True
        assert response.json()["refreshed"] is False
        assert "emulator went away" not in response.text
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "x"

    def test_put_keeps_blocking_sdk_calls_off_the_event_loop(self, client: TestClient, appconfig):
        on_event_loop: list[bool] = []

        def record_thread(*_args: object) -> bool:
            try:
                asyncio.get_running_loop()
                on_event_loop.append(True)
            except RuntimeError:
                on_event_loop.append(False)
            return False

        with (
            patch("api.admin.persist_emulator_value", side_effect=lambda key, *_rest: (key, record_thread())),
            patch("api.admin.refresh_config", side_effect=lambda: record_thread()),
        ):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert response.status_code == 201
        assert on_event_loop == [False, False]

    def test_put_without_a_connection_string_fails_instead_of_editing_memory_only(self, client: TestClient):
        response = client.put("/admin/api/config/Site:Name", json={"value": "ephemeral"})

        assert response.status_code == 500
        assert "Failed to persist" in response.json()["error"]

    def test_put_in_azure_mode_without_a_label_is_rejected(self, client: TestClient, monkeypatch):
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setattr("api.admin._require_auth", lambda authorization: None)

        response = client.put("/admin/api/config/Site:Name", json={"value": "ephemeral"})

        assert response.status_code == 400
        assert "label" in response.json()["error"]

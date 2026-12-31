"""Tests for the /admin configuration editor."""

from __future__ import annotations

from unittest.mock import patch

from fastapi.testclient import TestClient


class TestAdminPutConfig:
    def test_put_persists_to_emulator_when_connection_string_set(self, client: TestClient, appconfig, monkeypatch):
        monkeypatch.setenv("EXP_ENVIRONMENT", "Development")
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"

        with patch("api.admin.refresh_config") as refresh:
            response = client.put("/admin/api/config/Site:Name", json={"value": "renamed.arolariu.ro"})

        assert response.status_code == 200
        assert response.json() == {
            "key": "Site:Name",
            "value": "renamed.arolariu.ro",
            "existed": True,
            "persisted": True,
        }
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "renamed.arolariu.ro"
        refresh.assert_called_once_with()

    def test_put_creates_a_new_key_with_201(self, client: TestClient, appconfig, monkeypatch):
        monkeypatch.setenv("EXP_ENVIRONMENT", "Development")

        with patch("api.admin.refresh_config"):
            response = client.put("/admin/api/config/Site:Extra", json={"value": 5})

        assert response.status_code == 201
        assert response.json()["existed"] is False
        assert appconfig.settings[("Site:Extra", "DEVELOPMENT")] == "5"

    def test_put_reports_a_failed_persist_instead_of_editing_memory_only(self, client: TestClient, appconfig):
        class BrokenClient:
            def add_configuration_setting(self, setting):
                raise OSError("emulator down")

        import config.emulator as emulator

        with patch.object(emulator, "_create_client", return_value=BrokenClient()):
            response = client.put("/admin/api/config/Site:Name", json={"value": "x"})

        assert response.status_code == 500
        assert "Failed to persist" in response.json()["error"]

    def test_put_stays_in_memory_without_a_connection_string(self, client: TestClient):
        response = client.put("/admin/api/config/Site:Name", json={"value": "ephemeral"})

        assert response.status_code in {200, 201}
        assert "persisted" not in response.json()

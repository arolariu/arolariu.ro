"""Shared pytest fixtures for exp.arolariu.ro tests."""

from __future__ import annotations

from collections.abc import Iterator
from unittest.mock import patch

import pytest
from azure.appconfiguration import ConfigurationSetting
from azure.core.exceptions import ResourceExistsError
from fastapi.testclient import TestClient

from runtime.clients import reset_clients
from runtime.metrics import reset_metrics
from telemetry.bootstrap import reset_telemetry_state

_EMULATOR_CONNECTION_STRING = "Endpoint=http://localhost:8483;Id=test;Secret=dGVzdA=="


class FakeAppConfigurationClient:
    """In-memory stand-in for the Azure SDK client; only the network boundary is faked."""

    def __init__(self) -> None:
        self.settings: dict[tuple[str, str], str] = {}
        self.open_clients = 0
        self.closed_clients = 0

    def __enter__(self) -> FakeAppConfigurationClient:
        self.open_clients += 1
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.closed_clients += 1

    def add_configuration_setting(self, setting: ConfigurationSetting) -> ConfigurationSetting:
        identity = (setting.key, setting.label)
        if identity in self.settings:
            raise ResourceExistsError("The key already exists")
        self.settings[identity] = setting.value
        return setting

    def set_configuration_setting(self, setting: ConfigurationSetting) -> ConfigurationSetting:
        self.settings[(setting.key, setting.label)] = setting.value
        return setting

    def list_configuration_settings(self, *, label_filter: str) -> Iterator[ConfigurationSetting]:
        return iter(
            ConfigurationSetting(key=key, value=value, label=label)
            for (key, label), value in self.settings.items()
            if label == label_filter
        )


@pytest.fixture(autouse=True)
def base_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Reset environment defaults so each test starts in deterministic local mode."""

    reset_metrics()
    reset_clients()
    reset_telemetry_state()
    monkeypatch.setenv("INFRA", "local")
    monkeypatch.setenv("EXP_OTEL_ENABLED", "false")
    monkeypatch.delenv("EXP_CALLER_API_IDS", raising=False)
    monkeypatch.delenv("EXP_CALLER_WEBSITE_IDS", raising=False)
    monkeypatch.delenv("EXP_LOCAL_SHARED_TOKEN", raising=False)
    monkeypatch.delenv("EXP_APPCONFIG_CONNECTION_STRING", raising=False)
    monkeypatch.delenv("EXP_SEED_FILE", raising=False)


@pytest.fixture
def appconfig(monkeypatch: pytest.MonkeyPatch) -> FakeAppConfigurationClient:
    """Point exp at an in-memory App Configuration emulator in local emulator mode."""

    import config.emulator as emulator

    fake = FakeAppConfigurationClient()
    monkeypatch.setenv("EXP_APPCONFIG_CONNECTION_STRING", _EMULATOR_CONNECTION_STRING)
    monkeypatch.setattr(emulator, "_create_client", lambda: fake)
    return fake


@pytest.fixture
def client() -> Iterator[TestClient]:
    """Create a test client with startup configuration loading suppressed."""

    with patch("main.load_config"):
        from main import app

        with TestClient(app) as test_client:
            yield test_client

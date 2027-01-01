"""Tests for the local App Configuration emulator store."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path

import pytest
from azure.core.exceptions import ServiceRequestError

import config.emulator as emulator

_CONNECTION_STRING = "Endpoint=http://localhost:8483;Id=a;Secret=b"


def _write_seed(tmp_path: Path, payload: object) -> Path:
    seed_path = tmp_path / "config.local.json"
    seed_path.write_text(json.dumps(payload), encoding="utf-8")
    return seed_path


class TestSeed:
    def test_seed_adds_missing_keys_and_preserves_existing_values(self, appconfig, tmp_path):
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "edited-in-admin"
        seed_path = _write_seed(tmp_path, {"Site:Name": "from-seed", "Site:Url": "https://localhost:3000"})

        result = emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert result == emulator.SeedResult(added=1, preserved=1, upserted=0)
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "edited-in-admin"
        assert appconfig.settings[("Site:Url", "DEVELOPMENT")] == "https://localhost:3000"

    def test_seed_upserts_override_keys_every_start(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Endpoints:Database:SQL": "from-seed", "Site:Name": "dev"})
        overrides = {"Endpoints:Database:SQL": "Server=localhost,8082"}

        first = emulator.seed_emulator(seed_path, overrides, "DEVELOPMENT")
        appconfig.settings[("Endpoints:Database:SQL", "DEVELOPMENT")] = "stale"
        second = emulator.seed_emulator(seed_path, overrides, "DEVELOPMENT")

        assert first == emulator.SeedResult(added=1, preserved=0, upserted=1)
        assert second == emulator.SeedResult(added=0, preserved=1, upserted=1)
        assert appconfig.settings[("Endpoints:Database:SQL", "DEVELOPMENT")] == "Server=localhost,8082"

    def test_seed_skips_optional_placeholders_so_a_later_fix_is_still_seeded(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Custom:Key": "<replace-with-custom-key>", "Site:Name": "dev"})

        first = emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")
        _write_seed(tmp_path, {"Custom:Key": "real-value", "Site:Name": "dev"})
        second = emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert first == emulator.SeedResult(added=1, preserved=0, upserted=0, skipped=1)
        assert second == emulator.SeedResult(added=1, preserved=1, upserted=0)
        assert appconfig.settings[("Custom:Key", "DEVELOPMENT")] == "real-value"

    def test_seed_writes_override_keys_absent_from_the_seed_file(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Site:Name": "dev"})

        result = emulator.seed_emulator(seed_path, {"Endpoints:Service:Api": "https://localhost:5000"}, "DEVELOPMENT")

        assert result.upserted == 1
        assert appconfig.settings[("Endpoints:Service:Api", "DEVELOPMENT")] == "https://localhost:5000"

    def test_seed_restores_key_case_lost_by_windows_environment_variables(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Endpoints:Database:SQL": "from-seed"})
        overrides = {
            "ENDPOINTS:DATABASE:SQL": "from-apphost",
            "ENDPOINTS:SERVICE:API": "https://localhost:5000",
        }

        emulator.seed_emulator(seed_path, overrides, "DEVELOPMENT")

        assert appconfig.settings == {
            ("Endpoints:Database:SQL", "DEVELOPMENT"): "from-apphost",
            ("Endpoints:Service:Api", "DEVELOPMENT"): "https://localhost:5000",
        }

    def test_seed_spells_a_registered_seed_key_the_way_the_registry_does(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"endpoints:database:sql": "from-seed", "Site:Name": "dev"})
        overrides = {"ENDPOINTS:DATABASE:SQL": "from-apphost"}

        emulator.seed_emulator(seed_path, overrides, "DEVELOPMENT")

        assert appconfig.settings == {
            ("Endpoints:Database:SQL", "DEVELOPMENT"): "from-apphost",
            ("Site:Name", "DEVELOPMENT"): "dev",
        }

    def test_seed_rejects_a_placeholder_behind_a_mis_cased_required_key(self, appconfig, tmp_path):
        seed_path = _write_seed(
            tmp_path,
            {"auth:clerk:publishablekey": "<replace-with-clerk-publishable-key>", "Site:Name": "dev"},
        )

        with pytest.raises(ValueError, match="Auth:Clerk:PublishableKey"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings == {}

    def test_seed_rejects_two_spellings_of_one_key(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Custom:Key": "a", "custom:key": "b"})

        with pytest.raises(ValueError, match="name the same configuration key"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings == {}

    def test_seed_stores_a_registered_feature_flag_under_its_feature_management_key(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"website.commander.enabled": True, "Site:Name": "dev"})

        emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings == {
            ("FeatureManagement:website.commander.enabled", "DEVELOPMENT"): "true",
            ("Site:Name", "DEVELOPMENT"): "dev",
        }

    def test_seed_rejects_a_feature_flag_seeded_in_both_spellings(self, appconfig, tmp_path):
        seed_path = _write_seed(
            tmp_path,
            {"website.commander.enabled": True, "FeatureManagement:website.commander.enabled": False},
        )

        with pytest.raises(ValueError, match="name the same configuration key"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings == {}

    def test_seed_rejects_an_override_that_no_key_declares(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Site:Name": "dev"})

        with pytest.raises(ValueError, match="ENDPOINTS:SERVICE:TYPO"):
            emulator.seed_emulator(seed_path, {"ENDPOINTS:SERVICE:TYPO": "x"}, "DEVELOPMENT")

        assert appconfig.settings == {}

    def test_seed_stringifies_scalars(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Flag:Enabled": True, "Limit:Count": 5, "Ratio:Value": 1.5})

        emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings[("Flag:Enabled", "DEVELOPMENT")] == "true"
        assert appconfig.settings[("Limit:Count", "DEVELOPMENT")] == "5"
        assert appconfig.settings[("Ratio:Value", "DEVELOPMENT")] == "1.5"

    @pytest.mark.parametrize("bad_value", [None, {"nested": "object"}, ["a", "list"]])
    def test_seed_rejects_null_object_and_array_values(self, appconfig, tmp_path, bad_value):
        seed_path = _write_seed(tmp_path, {"Good:Key": "ok", "Bad:Key": bad_value})

        with pytest.raises(ValueError, match="Bad:Key"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert appconfig.settings == {}

    def test_seed_rejects_a_non_object_root(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, ["not", "an", "object"])

        with pytest.raises(ValueError, match="JSON object"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

    def test_seed_names_a_missing_seed_file(self, appconfig, tmp_path):
        with pytest.raises(FileNotFoundError, match=r"config\.local\.json"):
            emulator.seed_emulator(tmp_path / "config.local.json", {}, "DEVELOPMENT")

    def test_seed_reads_a_file_written_with_a_utf8_byte_order_mark(self, appconfig, tmp_path):
        seed_path = tmp_path / "config.local.json"
        seed_path.write_bytes(b"\xef\xbb\xbf" + json.dumps({"Site:Name": "dev"}).encode("utf-8"))

        result = emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert result.added == 1
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "dev"

    def test_seed_names_the_file_when_the_json_is_malformed(self, appconfig, tmp_path):
        seed_path = tmp_path / "config.local.json"
        seed_path.write_text("{ not json", encoding="utf-8")

        with pytest.raises(ValueError, match=r"config\.local\.json"):
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

    @pytest.mark.parametrize(
        ("value", "part"),
        [
            ("Server=mssql,1433;User Id=sa;Password=;Encrypt=False;", "Password"),
            ("Server=mssql,1433;User Id=sa;PASSWORD= ;", "PASSWORD"),
            ("AccountEndpoint=http://cosmosdb:8081/;AccountKey=;", "AccountKey"),
        ],
    )
    def test_seed_refuses_an_override_that_carries_an_empty_credential(self, appconfig, tmp_path, value, part):
        keys = ["Endpoints:Database:SQL", "Endpoints:Database:NoSQL"]
        seed_path = _write_seed(tmp_path, dict.fromkeys(keys, "from-seed"))
        appconfig.settings[("Endpoints:Database:SQL", "DEVELOPMENT")] = "Server=mssql,1433;Password=kept;"

        with pytest.raises(ValueError, match=rf"Endpoints:Database:(SQL|NoSQL) \({part}\)"):
            emulator.seed_emulator(seed_path, dict.fromkeys(keys, value), "DEVELOPMENT")

        assert appconfig.settings == {("Endpoints:Database:SQL", "DEVELOPMENT"): "Server=mssql,1433;Password=kept;"}

    def test_seed_accepts_a_credential_whose_value_holds_equals_signs(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Site:Name": "dev"})
        value = "AccountEndpoint=http://cosmosdb:8081/;AccountKey=abc==;"

        result = emulator.seed_emulator(seed_path, {"Endpoints:Database:NoSQL": value}, "DEVELOPMENT")

        assert result.upserted == 1
        assert appconfig.settings[("Endpoints:Database:NoSQL", "DEVELOPMENT")] == value

    def test_seed_rejects_unfilled_placeholders_by_key_name(self, appconfig, tmp_path):
        seed_path = _write_seed(
            tmp_path,
            {"Auth:Clerk:PublishableKey": "<replace-with-clerk-publishable-key>", "Site:Name": "dev"},
        )

        with pytest.raises(ValueError, match="Auth:Clerk:PublishableKey") as error:
            emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")

        assert "<replace-with" not in str(error.value)
        assert appconfig.settings == {}


class TestReadSeedOverrides:
    def test_read_seed_overrides_maps_double_underscore_to_colon(self):
        environ = {
            "EXP_SEED_OVERRIDE__Endpoints__Database__SQL": "Server=localhost",
            "EXP_SEED_OVERRIDE__Site__Name": "dev.arolariu.ro",
            "EXP_APPCONFIG_CONNECTION_STRING": _CONNECTION_STRING,
            "PATH": "ignored",
        }

        assert emulator.read_seed_overrides(environ) == {
            "Endpoints:Database:SQL": "Server=localhost",
            "Site:Name": "dev.arolariu.ro",
        }

    def test_read_seed_overrides_rejects_a_variable_without_a_key(self):
        with pytest.raises(ValueError, match="EXP_SEED_OVERRIDE__"):
            emulator.read_seed_overrides({"EXP_SEED_OVERRIDE__": "value"})


class TestLoadAndWrite:
    def test_load_emulator_config_scopes_to_label(self, appconfig):
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev"
        appconfig.settings[("Site:Name", "PRODUCTION")] = "prod"

        assert emulator.load_emulator_config("DEVELOPMENT") == {"Site:Name": "dev"}

    def test_load_emulator_config_raises_when_the_label_holds_no_keys(self, appconfig):
        appconfig.settings[("Site:Name", "PRODUCTION")] = "prod"

        with pytest.raises(RuntimeError, match=r"DEVELOPMENT.*EXP_SEED_FILE"):
            emulator.load_emulator_config("DEVELOPMENT")

    def test_every_operation_closes_its_client(self, appconfig, tmp_path):
        seed_path = _write_seed(tmp_path, {"Site:Name": "dev"})

        emulator.seed_emulator(seed_path, {}, "DEVELOPMENT")
        emulator.load_emulator_config("DEVELOPMENT")
        emulator.write_emulator_value("Site:Name", "renamed", "DEVELOPMENT")

        assert appconfig.open_clients == 3
        assert appconfig.closed_clients == 3

    def test_create_client_requires_a_connection_string(self):
        with pytest.raises(RuntimeError, match="EXP_APPCONFIG_CONNECTION_STRING"):
            emulator._create_client()

    def test_create_client_builds_an_sdk_client_from_the_connection_string(self, monkeypatch):
        monkeypatch.setenv("EXP_APPCONFIG_CONNECTION_STRING", "Endpoint=http://localhost:8483;Id=a;Secret=dGVzdA==")

        with emulator._create_client() as client:
            assert client.__class__.__name__ == "AzureAppConfigurationClient"

    def test_load_emulator_config_raises_when_emulator_unreachable(self, monkeypatch):
        class UnreachableClient:
            def __enter__(self):
                return self

            def __exit__(self, *exc_info):
                return None

            def list_configuration_settings(self, *, label_filter: str):
                raise ServiceRequestError("connection refused")

        monkeypatch.setattr(emulator, "_create_client", lambda: UnreachableClient())

        with pytest.raises(RuntimeError, match="DEVELOPMENT"):
            emulator.load_emulator_config("DEVELOPMENT")

    def test_resolve_emulator_key_restores_the_spelling_the_store_or_registry_uses(self, appconfig):
        appconfig.settings[("Custom:Key", "DEVELOPMENT")] = "v"

        assert emulator.resolve_emulator_key("custom:key", "DEVELOPMENT") == "Custom:Key"
        assert emulator.resolve_emulator_key("site:name", "DEVELOPMENT") == "Site:Name"
        assert emulator.resolve_emulator_key("Brand:New", "DEVELOPMENT") == "Brand:New"

    @pytest.mark.parametrize(("value", "text"), [("a", "a"), (True, "true"), (False, "false"), (5, "5"), (1.5, "1.5")])
    def test_scalar_to_text_renders_json_scalars(self, value, text):
        assert emulator.scalar_to_text(value) == text

    @pytest.mark.parametrize("value", [None, [], {}, [1], {"a": 1}])
    def test_scalar_to_text_refuses_structured_values(self, value):
        assert emulator.scalar_to_text(value) is None

    def test_concurrent_edits_of_one_new_key_in_two_spellings_store_it_once(self, appconfig):
        first_scan_done = threading.Event()
        release_first_write = threading.Event()
        scans = {"count": 0}
        original_list = appconfig.list_configuration_settings

        def list_then_pause_the_first_scan(*, label_filter: str):
            scans["count"] += 1
            stored = list(original_list(label_filter=label_filter))
            if scans["count"] == 1:
                first_scan_done.set()
                assert release_first_write.wait(timeout=5)
            return iter(stored)

        appconfig.list_configuration_settings = list_then_pause_the_first_scan
        first = threading.Thread(target=emulator.persist_emulator_value, args=("Custom:Key", "a", "DEVELOPMENT"))
        second = threading.Thread(target=emulator.persist_emulator_value, args=("custom:key", "b", "DEVELOPMENT"))

        first.start()
        assert first_scan_done.wait(timeout=5)
        second.start()
        time.sleep(0.2)
        release_first_write.set()
        first.join(timeout=5)
        second.join(timeout=5)

        assert list(appconfig.settings) == [("Custom:Key", "DEVELOPMENT")]
        assert appconfig.settings[("Custom:Key", "DEVELOPMENT")] == "b"

    def test_write_emulator_value_reports_whether_the_key_existed(self, appconfig):
        created = emulator.write_emulator_value("Site:Name", "first", "DEVELOPMENT")
        updated = emulator.write_emulator_value("Site:Name", "second", "DEVELOPMENT")

        assert created is False
        assert updated is True
        assert appconfig.settings[("Site:Name", "DEVELOPMENT")] == "second"


class TestSeedFromEnvironment:
    def test_seeds_only_when_local_with_connection_string_and_seed_file(self, appconfig, tmp_path, monkeypatch):
        seed_path = _write_seed(tmp_path, {"Site:Name": "dev"})
        monkeypatch.setenv("EXP_SEED_FILE", str(seed_path))
        monkeypatch.setenv("EXP_SEED_OVERRIDE__Site__Url", "https://localhost:3000")

        result = emulator.seed_emulator_from_environment()

        assert result == emulator.SeedResult(added=1, preserved=0, upserted=1)
        assert appconfig.settings[("Site:Url", "DEVELOPMENT")] == "https://localhost:3000"

    def test_skips_without_a_connection_string(self, appconfig, tmp_path, monkeypatch):
        monkeypatch.delenv("EXP_APPCONFIG_CONNECTION_STRING")
        monkeypatch.setenv("EXP_SEED_FILE", str(_write_seed(tmp_path, {"Site:Name": "dev"})))

        assert emulator.seed_emulator_from_environment() is None
        assert appconfig.settings == {}

    def test_skips_without_a_seed_file_and_without_overrides(self, appconfig):
        assert emulator.seed_emulator_from_environment() is None
        assert appconfig.settings == {}

    def test_applies_apphost_overrides_even_without_a_seed_file(self, appconfig, monkeypatch):
        appconfig.settings[("Site:Url", "DEVELOPMENT")] = "stale"
        monkeypatch.setenv("EXP_SEED_OVERRIDE__Site__Url", "https://localhost:3000")

        result = emulator.seed_emulator_from_environment()

        assert result == emulator.SeedResult(added=0, preserved=0, upserted=1)
        assert appconfig.settings[("Site:Url", "DEVELOPMENT")] == "https://localhost:3000"

    def test_skips_in_azure_mode(self, appconfig, tmp_path, monkeypatch):
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_SEED_FILE", str(_write_seed(tmp_path, {"Site:Name": "dev"})))

        assert emulator.seed_emulator_from_environment() is None
        assert appconfig.settings == {}

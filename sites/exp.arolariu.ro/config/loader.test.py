"""Tests for config_loader module."""

import json
import threading
import time
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest


@pytest.fixture(autouse=True)
def reset_config():
    """Reset global config between tests."""
    import config.loader as config_loader

    def _reset() -> None:
        config_loader._config = {}
        config_loader._loaded = False
        config_loader._last_loaded_at = None
        config_loader._last_loaded_at_utc = None
        config_loader._load_count = 0
        config_loader._refresh_pending = False
        config_loader._load_tickets = 0
        config_loader._published_ticket = 0
        config_loader._refresh_requested_after_ticket = 0
        config_loader._forced_refreshes_in_flight = 0
        config_loader._label_epoch = 0
        config_loader._config_by_label.clear()

    _reset()
    yield
    _reset()


class TestGetConfigValue:
    def test_returns_value_for_existing_key(self):
        import config.loader as config_loader

        config_loader._config = {"test:key": "test-value"}
        config_loader._loaded = True
        from config.loader import get_config_value

        assert get_config_value("test:key") == "test-value"

    def test_returns_none_for_missing_key(self):
        import config.loader as config_loader

        config_loader._config = {"test:key": "test-value"}
        config_loader._loaded = True
        from config.loader import get_config_value

        assert get_config_value("missing:key") is None


class TestGetConfigSection:
    def test_returns_matching_keys(self):
        import config.loader as config_loader

        config_loader._config = {
            "Endpoints:Storage": "http://storage",
            "Endpoints:SQL": "http://sql",
            "Common:Auth": "secret",
        }
        config_loader._loaded = True
        from config.loader import get_config_section

        result = get_config_section("Endpoints")
        assert len(result) == 2
        assert "Endpoints:Storage" in result
        assert "Endpoints:SQL" in result
        assert "Common:Auth" not in result


class TestLoadLocalConfig:
    def test_loads_explicit_local_config_path(self, tmp_path, monkeypatch):
        config_path = tmp_path / "local-config.json"
        payload = {"Auth:JWT:Issuer": "https://example.test"}
        config_path.write_text(json.dumps(payload), encoding="utf-8")

        monkeypatch.setenv("EXP_LOCAL_CONFIG_PATH", str(config_path))

        from config.loader import _load_local_config

        result = _load_local_config()
        assert result["Auth:JWT:Issuer"] == "https://example.test"

    def test_loads_default_service_root_config_when_override_is_not_set(self, tmp_path, monkeypatch):
        config_path = tmp_path / "config.json"
        config_path.write_text(json.dumps({"Endpoints:Service:Api": "http://exp"}), encoding="utf-8")
        monkeypatch.delenv("EXP_LOCAL_CONFIG_PATH", raising=False)

        import config.loader as config_loader

        monkeypatch.setattr(config_loader, "_service_root", lambda: tmp_path)

        result = config_loader._load_local_config()
        assert result["Endpoints:Service:Api"] == "http://exp"

    def test_returns_empty_dict_for_malformed_json(self, tmp_path, monkeypatch):
        config_path = tmp_path / "broken-config.json"
        config_path.write_text("{ invalid json", encoding="utf-8")
        monkeypatch.setenv("EXP_LOCAL_CONFIG_PATH", str(config_path))

        from config.loader import _load_local_config

        assert _load_local_config() == {}

    def test_returns_empty_dict_for_non_object_payload(self, tmp_path, monkeypatch):
        config_path = tmp_path / "array-config.json"
        config_path.write_text(json.dumps(["not", "an", "object"]), encoding="utf-8")
        monkeypatch.setenv("EXP_LOCAL_CONFIG_PATH", str(config_path))

        from config.loader import _load_local_config

        assert _load_local_config() == {}

    def test_normalizes_local_config_values_to_strings(self, tmp_path, monkeypatch):
        config_path = tmp_path / "typed-config.json"
        payload = {"Feature:Enabled": True, "Feature:Limit": 5}
        config_path.write_text(json.dumps(payload), encoding="utf-8")
        monkeypatch.setenv("EXP_LOCAL_CONFIG_PATH", str(config_path))

        from config.loader import _load_local_config

        result = _load_local_config()
        assert result["Feature:Enabled"] == "True"
        assert result["Feature:Limit"] == "5"


class TestEmulatorMode:
    def test_local_with_connection_string_loads_emulator_snapshot(self, appconfig, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("EXP_ENVIRONMENT", "Development")
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"
        appconfig.settings[("Site:Name", "PRODUCTION")] = "arolariu.ro"

        assert config_loader.load_config() == {"Site:Name": "dev.arolariu.ro"}

    def test_local_emulator_is_read_under_its_single_label_whatever_the_environment(self, appconfig, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("EXP_ENVIRONMENT", "Production")
        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"

        assert config_loader.load_config() == {"Site:Name": "dev.arolariu.ro"}

    def test_local_without_connection_string_keeps_json_path(self, tmp_path, monkeypatch):
        import config.loader as config_loader

        config_path = tmp_path / "config.json"
        config_path.write_text(json.dumps({"Site:Name": "from-json"}), encoding="utf-8")
        monkeypatch.setenv("EXP_LOCAL_CONFIG_PATH", str(config_path))

        assert config_loader.load_config() == {"Site:Name": "from-json"}

    def test_get_config_for_label_serves_the_single_local_label_for_any_label(self, appconfig):
        import config.loader as config_loader

        appconfig.settings[("Site:Name", "DEVELOPMENT")] = "dev.arolariu.ro"

        # The API always asks for PRODUCTION; the local emulator only ever holds DEVELOPMENT.
        assert config_loader.get_config_for_label("production") == {"Site:Name": "dev.arolariu.ro"}
        assert config_loader.get_config_for_label("DEVELOPMENT") == {"Site:Name": "dev.arolariu.ro"}

    def test_get_config_for_label_ignores_the_label_without_a_label_aware_store(self, monkeypatch):
        import config.loader as config_loader

        config_loader._config = {"Site:Name": "default"}
        config_loader._loaded = True

        assert config_loader.get_config_for_label("PRODUCTION") == {"Site:Name": "default"}


class TestAzureLabels:
    def test_get_config_for_label_caches_each_label_and_reloads_when_stale(self, monkeypatch):
        import config.loader as config_loader

        loaded: list[str] = []
        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        monkeypatch.setattr(
            config_loader,
            "_load_azure_config",
            lambda label=None: loaded.append(label) or {"Site:Name": f"from-{label}"},
        )
        clock = {"now": 0.0}
        monkeypatch.setattr(config_loader, "time", SimpleNamespace(monotonic=lambda: clock["now"]))

        first = config_loader.get_config_for_label("PRODUCTION")
        clock["now"] = 5.0
        cached = config_loader.get_config_for_label("production")
        clock["now"] = 20.0
        stale = config_loader.get_config_for_label("PRODUCTION")
        other = config_loader.get_config_for_label("DEVELOPMENT")

        assert first == cached == stale == {"Site:Name": "from-PRODUCTION"}
        assert other == {"Site:Name": "from-DEVELOPMENT"}
        assert loaded == ["PRODUCTION", "PRODUCTION", "DEVELOPMENT"]


class TestRefreshInterval:
    def test_is_refresh_due_when_interval_elapsed(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        config_loader._loaded = True
        config_loader._last_loaded_at = 0.0

        assert config_loader._is_refresh_due(current_time=11.0) is True

    def test_is_not_due_when_interval_disabled(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "0")
        config_loader._loaded = True
        config_loader._last_loaded_at = 0.0

        assert config_loader._is_refresh_due(current_time=100.0) is False

    def test_get_config_triggers_refresh_when_due(self, monkeypatch):
        import config.loader as config_loader

        config_loader._config = {"x": "1"}
        config_loader._loaded = True
        config_loader._last_loaded_at = 0.0
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        monkeypatch.setattr(config_loader, "_load_local_config", lambda: {"x": "2"})
        monkeypatch.setattr(config_loader, "_is_refresh_due", lambda current_time=None: True)
        monkeypatch.setenv("INFRA", "local")

        result = config_loader.get_config()
        assert result["x"] == "2"


class TestForcedRefresh:
    def test_refresh_does_not_hold_the_snapshot_lock_while_loading(self, monkeypatch):
        import threading

        import config.loader as config_loader

        config_loader._config = {"x": "1"}
        config_loader._loaded = True
        config_loader._last_loaded_at = 0.0
        acquired_while_loading: list[bool] = []

        def slow_load(_infra: str) -> dict[str, str]:
            # Health probes and readers take this lock; they must not wait for the emulator round trip.
            def probe() -> None:
                got_it = config_loader._config_lock.acquire(timeout=1)
                acquired_while_loading.append(got_it)
                if got_it:
                    config_loader._config_lock.release()

            worker = threading.Thread(target=probe)
            worker.start()
            worker.join()
            return {"x": "2"}

        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", slow_load)

        assert config_loader.refresh_config() == {"x": "2"}
        assert acquired_while_loading == [True]

    def test_a_reader_whose_refresh_fails_serves_the_last_good_snapshot_and_the_next_read_retries(self, monkeypatch):
        import config.loader as config_loader

        _arm_due_refresh(config_loader, {"x": "1"})
        outcomes = iter([RuntimeError("emulator unreachable"), {"x": "2"}])

        def flaky_load(_infra: str) -> dict[str, str]:
            outcome = next(outcomes)
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", flaky_load)

        assert config_loader.get_config() == {"x": "1"}
        assert config_loader._refresh_pending is True
        assert config_loader.get_config() == {"x": "2"}

    def test_a_failed_first_load_still_raises_because_there_is_no_snapshot_to_serve(self, monkeypatch):
        import config.loader as config_loader

        def unreachable(_infra: str) -> dict[str, str]:
            raise RuntimeError("emulator unreachable")

        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", unreachable)

        with pytest.raises(RuntimeError, match="emulator unreachable"):
            config_loader.get_config()

    def test_failed_refresh_is_retried_by_the_next_read_even_without_an_interval(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "0")
        config_loader._config = {"x": "1"}
        config_loader._loaded = True
        config_loader._last_loaded_at = 0.0
        outcomes = iter([RuntimeError("emulator unreachable"), {"x": "2"}])

        def flaky_load(_infra: str) -> dict[str, str]:
            outcome = next(outcomes)
            if isinstance(outcome, Exception):
                raise outcome
            return outcome

        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", flaky_load)

        with pytest.raises(RuntimeError):
            config_loader.refresh_config()

        assert config_loader.get_config() == {"x": "2"}


class _GatedProvider:
    """A provider double whose nth load blocks until the test opens its gate, then returns its own snapshot."""

    def __init__(self, snapshots: list[dict[str, str]]):
        self.snapshots = snapshots
        self.entered = [threading.Event() for _ in snapshots]
        self.gates = [threading.Event() for _ in snapshots]
        self.calls = 0
        self._guard = threading.Lock()

    def __call__(self, *_args: object) -> dict[str, str]:
        with self._guard:
            index = self.calls
            self.calls += 1
        self.entered[index].set()
        assert self.gates[index].wait(timeout=5), f"load {index} was never released"
        return self.snapshots[index]


def _in_thread(target) -> tuple[threading.Thread, list]:
    """Run ``target`` on a thread and collect its return value (or the exception it raised)."""

    outcome: list = []

    def run() -> None:
        try:
            outcome.append(target())
        except Exception as exception:
            outcome.append(exception)

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    return worker, outcome


def _arm_due_refresh(config_loader, snapshot: dict[str, str]) -> None:
    config_loader._config = dict(snapshot)
    config_loader._loaded = True
    config_loader._last_loaded_at = 0.0
    config_loader._refresh_pending = True


class TestConcurrentLoads:
    def test_readers_keep_the_current_snapshot_while_another_reader_refreshes(self, monkeypatch):
        import config.loader as config_loader

        _arm_due_refresh(config_loader, {"x": "1"})
        provider = _GatedProvider([{"x": "2"}])
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", provider)
        refresher, refreshed = _in_thread(config_loader.get_config)
        assert provider.entered[0].wait(timeout=5)

        reader, served = _in_thread(config_loader.get_config)
        reader.join(timeout=2)

        assert not reader.is_alive(), "a reader queued behind the provider round trip"
        assert served == [{"x": "1"}]
        provider.gates[0].set()
        refresher.join(timeout=5)
        assert refreshed == [{"x": "2"}]
        assert provider.calls == 1

    def test_concurrent_first_readers_share_one_load(self, monkeypatch):
        import config.loader as config_loader

        provider = _GatedProvider([{"x": "1"}])
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", provider)
        first, first_result = _in_thread(config_loader.get_config)
        assert provider.entered[0].wait(timeout=5)
        second, second_result = _in_thread(config_loader.get_config)
        second.join(timeout=0.2)
        assert second.is_alive(), "there is no snapshot yet, so the second reader must wait for the first load"

        provider.gates[0].set()
        first.join(timeout=5)
        second.join(timeout=5)

        assert first_result == second_result == [{"x": "1"}]
        assert provider.calls == 1

    def test_a_slower_load_cannot_replace_a_newer_snapshot(self, monkeypatch):
        import config.loader as config_loader

        _arm_due_refresh(config_loader, {"x": "0"})
        provider = _GatedProvider([{"x": "read-before-the-edit"}, {"x": "read-after-the-edit"}])
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", provider)
        slow, slow_result = _in_thread(config_loader.get_config)
        assert provider.entered[0].wait(timeout=5)
        edit, edit_result = _in_thread(config_loader.refresh_config)
        assert provider.entered[1].wait(timeout=5)
        provider.gates[1].set()
        edit.join(timeout=5)

        provider.gates[0].set()
        slow.join(timeout=5)

        assert edit_result == [{"x": "read-after-the-edit"}]
        assert slow_result == [{"x": "read-after-the-edit"}]
        assert config_loader.get_config() == {"x": "read-after-the-edit"}
        assert config_loader._refresh_pending is False

    def test_a_load_that_began_before_an_edit_leaves_the_refresh_pending(self, monkeypatch):
        import config.loader as config_loader

        _arm_due_refresh(config_loader, {"x": "0"})
        provider = _GatedProvider([{"x": "read-before-the-edit"}, {"x": "read-after-the-edit"}])
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", provider)
        early, _ = _in_thread(config_loader.get_config)
        assert provider.entered[0].wait(timeout=5)
        edit, _ = _in_thread(config_loader.refresh_config)
        assert provider.entered[1].wait(timeout=5)

        provider.gates[0].set()
        early.join(timeout=5)
        assert config_loader._config == {"x": "read-before-the-edit"}
        assert config_loader._refresh_pending is True, "the edit is not in this snapshot yet"

        provider.gates[1].set()
        edit.join(timeout=5)
        assert config_loader._config == {"x": "read-after-the-edit"}
        assert config_loader._refresh_pending is False

    def test_a_label_load_that_began_before_an_edit_is_not_cached(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "300")
        provider = _GatedProvider([{"x": "read-before-the-edit"}, {"x": "read-after-the-edit"}])
        monkeypatch.setattr(config_loader, "_load_config_for_label", provider)
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", lambda _infra: {"x": "default"})
        early, early_result = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        assert provider.entered[0].wait(timeout=5)

        config_loader.refresh_config()
        provider.gates[0].set()
        early.join(timeout=5)
        provider.gates[1].set()

        assert early_result == [{"x": "read-before-the-edit"}]
        assert config_loader.get_config_for_label("PRODUCTION") == {"x": "read-after-the-edit"}
        assert provider.calls == 2

    def test_readers_do_not_start_a_second_load_while_a_forced_refresh_is_in_flight(self, monkeypatch):
        import config.loader as config_loader

        _arm_due_refresh(config_loader, {"x": "1"})
        provider = _GatedProvider([{"x": "2"}, {"x": "duplicate"}])
        monkeypatch.setattr(config_loader, "_load_config_for_infrastructure", provider)
        edit, edit_result = _in_thread(config_loader.refresh_config)
        assert provider.entered[0].wait(timeout=5)

        reader, served = _in_thread(config_loader.get_config)
        reader.join(timeout=2)

        assert not reader.is_alive(), "a reader queued behind a second provider round trip"
        assert served == [{"x": "1"}]
        assert provider.calls == 1
        provider.gates[0].set()
        edit.join(timeout=5)
        assert edit_result == [{"x": "2"}]

    def test_a_label_refresh_that_fails_serves_the_cached_label_snapshot(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        config_loader._config_by_label["PRODUCTION"] = ({"x": "cached"}, 0.0)

        def unreachable(_label: str) -> dict[str, str]:
            raise RuntimeError("azure unreachable")

        monkeypatch.setattr(config_loader, "_load_config_for_label", unreachable)

        assert config_loader.get_config_for_label("PRODUCTION") == {"x": "cached"}

    def test_a_cold_label_load_does_not_block_the_other_label(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "300")
        provider = _GatedProvider([{"x": "production"}])
        monkeypatch.setattr(
            config_loader,
            "_load_config_for_label",
            lambda label: provider() if label == "PRODUCTION" else {"x": "development"},
        )
        cold, cold_result = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        assert provider.entered[0].wait(timeout=5)

        other, other_result = _in_thread(lambda: config_loader.get_config_for_label("DEVELOPMENT"))
        other.join(timeout=2)

        assert not other.is_alive(), "the DEVELOPMENT reader queued behind the cold PRODUCTION load"
        assert other_result == [{"x": "development"}]
        provider.gates[0].set()
        cold.join(timeout=5)
        assert cold_result == [{"x": "production"}]

    def test_label_readers_keep_the_cached_snapshot_while_another_reader_refreshes(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        config_loader._config_by_label["PRODUCTION"] = ({"x": "cached"}, 0.0)
        provider = _GatedProvider([{"x": "fresh"}])
        monkeypatch.setattr(config_loader, "_load_config_for_label", provider)
        refresher, refreshed = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        assert provider.entered[0].wait(timeout=5)

        reader, served = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        reader.join(timeout=2)

        assert not reader.is_alive(), "a label reader queued behind the Azure round trip"
        assert served == [{"x": "cached"}]
        provider.gates[0].set()
        refresher.join(timeout=5)
        assert refreshed == [{"x": "fresh"}]

    def test_a_queued_cold_label_reader_serves_the_snapshot_another_reader_published(self, monkeypatch):
        import config.loader as config_loader

        monkeypatch.setenv("INFRA", "azure")
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "10")
        clock = [0.0]
        monkeypatch.setattr(
            config_loader,
            "time",
            SimpleNamespace(monotonic=lambda: clock[0], perf_counter=time.perf_counter),
        )
        first = _GatedProvider([{"x": "first"}])

        def provider(_label: str) -> dict[str, str]:
            if first.calls == 0:
                return first()
            raise RuntimeError("azure unreachable")

        monkeypatch.setattr(config_loader, "_load_config_for_label", provider)
        cold, cold_result = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        assert first.entered[0].wait(timeout=5)
        queued, queued_result = _in_thread(lambda: config_loader.get_config_for_label("PRODUCTION"))
        time.sleep(0.3)  # the second reader found no snapshot and now waits for the label lock

        clock[0] = 11.0  # when it gets the lock, the published snapshot is already due for a refresh
        first.gates[0].set()
        cold.join(timeout=5)
        queued.join(timeout=5)

        assert cold_result == [{"x": "first"}]
        assert queued_result == [{"x": "first"}], "the queued reader failed instead of serving the published snapshot"


class TestConfigStats:
    def test_returns_current_snapshot_metadata(self):
        import config.loader as config_loader

        config_loader._config = {"Endpoints:Service:Api": "https://localhost:5000"}
        config_loader._loaded = True
        config_loader._load_count = 2
        config_loader._last_loaded_at_utc = datetime(2026, 3, 7, tzinfo=UTC)

        result = config_loader.get_config_stats()

        assert result.keys_loaded == 1
        assert result.load_count == 2
        assert result.last_loaded_at == "2026-03-07T00:00:00+00:00"


class TestExtractFeatures:
    def test_defaults_to_false_for_unknown_feature(self):
        from config.loader import extract_features

        result = extract_features({}, ["some.flag"])
        assert result == {"some.flag": False}

    def test_reads_feature_management_key_true(self):
        from config.loader import extract_features

        config = {"FeatureManagement:my.flag": "true"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is True

    def test_reads_feature_management_key_false(self):
        from config.loader import extract_features

        config = {"FeatureManagement:my.flag": "False"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is False

    def test_reads_feature_management_numeric_one(self):
        from config.loader import extract_features

        config = {"FeatureManagement:my.flag": "1"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is True

    def test_reads_feature_management_numeric_zero(self):
        from config.loader import extract_features

        config = {"FeatureManagement:my.flag": "0"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is False

    def test_reads_appconfig_featureflag_json_enabled(self):
        from config.loader import extract_features

        payload = json.dumps({"id": "my.flag", "enabled": True})
        config = {".appconfig.featureflag/my.flag": payload}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is True

    def test_reads_appconfig_featureflag_json_disabled(self):
        from config.loader import extract_features

        payload = json.dumps({"id": "my.flag", "enabled": False})
        config = {".appconfig.featureflag/my.flag": payload}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is False

    def test_feature_management_takes_precedence_over_appconfig(self):
        from config.loader import extract_features

        # FeatureManagement key says True; appconfig payload says False
        payload = json.dumps({"enabled": False})
        config = {
            "FeatureManagement:my.flag": "true",
            ".appconfig.featureflag/my.flag": payload,
        }
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is True

    def test_unrecognised_feature_management_value_defaults_false(self):
        from config.loader import extract_features

        config = {"FeatureManagement:my.flag": "maybe"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is False

    def test_invalid_json_appconfig_defaults_false(self):
        from config.loader import extract_features

        config = {".appconfig.featureflag/my.flag": "not-json"}
        result = extract_features(config, ["my.flag"])
        assert result["my.flag"] is False

    def test_returns_all_requested_ids(self):
        from config.loader import extract_features

        config = {"FeatureManagement:a": "true"}
        result = extract_features(config, ["a", "b", "c"])
        assert set(result.keys()) == {"a", "b", "c"}
        assert result["a"] is True
        assert result["b"] is False
        assert result["c"] is False

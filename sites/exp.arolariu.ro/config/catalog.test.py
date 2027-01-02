"""Unit tests for target config index behavior."""

import importlib
import re
from pathlib import Path

import pytest

import config.catalog as catalog

_LAUNCHER_SOURCE = Path(__file__).resolve().parents[3] / "scripts" / "commands" / "exp" / "env.ts"


def _reload_catalog_module():
    return importlib.reload(catalog)


class TestCatalogRefreshInterval:
    def test_uses_default_when_interval_is_invalid(self, monkeypatch):
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "invalid")
        module = _reload_catalog_module()

        assert module.get_target_index("api").refresh_interval_seconds == 300

    def test_uses_default_when_interval_is_non_positive(self, monkeypatch):
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "0")
        module = _reload_catalog_module()

        assert module.get_target_index("api").refresh_interval_seconds == 300

    def test_uses_configured_positive_interval(self, monkeypatch):
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "120")
        module = _reload_catalog_module()

        assert module.get_target_index("api").refresh_interval_seconds == 120


class TestCatalogContractVersion:
    def test_api_index_has_contract_version(self):
        index = catalog.get_target_index("api")
        assert index is not None
        assert index.contract_version == "1"

    def test_website_index_has_contract_version(self):
        index = catalog.get_target_index("website")
        assert index is not None
        assert index.contract_version == "1"


class TestCatalogWebsiteBuildTimeIsPublic:
    def test_website_build_time_excludes_clerk_secret(self):
        index = catalog.get_target_index("website")
        assert index is not None

        assert "Auth:Clerk:SecretKey" not in index.build_time_keys
        assert "Auth:Clerk:PublishableKey" in index.build_time_keys

    def test_website_runtime_still_delivers_clerk_secret(self):
        index = catalog.get_target_index("website")
        assert index is not None

        assert "Auth:Clerk:SecretKey" in index.runtime_keys


class TestCatalogFeatureIds:
    def test_website_index_has_expected_feature_ids(self):
        index = catalog.get_target_index("website")
        assert index is not None
        assert "website.commander.enabled" in index.feature_ids
        assert "website.web-vitals.enabled" in index.feature_ids

    def test_api_index_has_empty_feature_ids_by_default(self):
        index = catalog.get_target_index("api")
        assert index is not None
        assert index.feature_ids == ()

    @pytest.mark.parametrize(
        "name",
        ["website.commander.enabled", "WEBSITE.Commander.Enabled", "FeatureManagement:website.commander.enabled"],
    )
    def test_feature_storage_key_is_the_prefixed_registered_spelling(self, name):
        assert catalog.get_feature_storage_key(name) == "FeatureManagement:website.commander.enabled"

    @pytest.mark.parametrize("name", ["Site:Name", "website.unknown.enabled", "FeatureManagement:unknown"])
    def test_feature_storage_key_is_none_for_anything_but_a_registered_flag(self, name):
        assert catalog.get_feature_storage_key(name) is None

    def test_feature_ids_included_in_runtime_version_hash(self):
        from config.catalog import _build_index

        built_without = _build_index("t", build_time_required_keys=["k1"])
        built_with = _build_index("t", build_time_required_keys=["k1"], feature_ids=["feat.x"])
        assert built_without.runtime_version != built_with.runtime_version


class TestCatalogWebsiteIndexedKeys:
    def test_website_runtime_requires_auth_secret(self):
        index = catalog.get_target_index("website")
        assert index is not None
        assert "Auth:JWT:Secret" in index.runtime_required_keys

    def test_website_build_time_excludes_auth_secret(self):
        index = catalog.get_target_index("website")
        assert index is not None
        assert "Auth:JWT:Secret" not in index.build_time_keys

    def test_website_indexed_keys_include_resend_key(self):
        index = catalog.get_target_index("website")
        assert index is not None
        assert "Communication:Email:ApiKey" in index.indexed_keys


class TestCatalogApiStageSplit:
    _NON_TELEMETRY_KEYS = (
        "Auth:JWT:Secret",
        "Auth:JWT:Issuer",
        "Auth:JWT:Audience",
        "Identity:Tenant:Id",
        "Endpoints:Database:SQL",
        "Endpoints:Database:NoSQL",
        "Endpoints:Storage:Blob",
        "Endpoints:AI:OCR",
        "Endpoints:AI:OCR:Key",
    )

    def test_api_build_time_keys_are_only_the_telemetry_endpoint(self):
        index = catalog.get_target_index("api")
        assert index is not None

        assert index.build_time_keys == ("Endpoints:Observability:Telemetry",)

    def test_api_run_time_keys_are_the_nine_non_telemetry_keys(self):
        index = catalog.get_target_index("api")
        assert index is not None

        assert sorted(index.runtime_keys) == sorted(self._NON_TELEMETRY_KEYS)

    def test_build_time_targets_by_key_lists_api_for_telemetry_and_website_for_site_url(self):
        targets = catalog.get_build_time_targets_by_key()

        assert targets["Endpoints:Observability:Telemetry"] == ("api",)
        assert targets["Site:Url"] == ("website",)
        assert "Endpoints:Database:SQL" not in targets

    def test_build_time_targets_by_key_lists_the_local_identity_service_for_the_jwt_settings_it_reads_once(self):
        # The local identity service loads the signing secret, issuer, and audience when it starts, so an edit reaches
        # it after a restart; the API and the website read the same keys live and are not listed.
        targets = catalog.get_build_time_targets_by_key()

        for key in ("Auth:JWT:Secret", "Auth:JWT:Issuer", "Auth:JWT:Audience"):
            assert targets[key] == ("local-identities",)

    def test_build_time_targets_by_key_lists_website_for_the_clerk_secret_it_reads_once(self):
        targets = catalog.get_build_time_targets_by_key()

        assert targets["Auth:Clerk:SecretKey"] == ("website",)
        assert targets["Auth:Clerk:PublishableKey"] == ("website",)

    def test_build_time_targets_by_key_omits_keys_the_running_website_reads_live(self):
        # The website's build-time document also lists these, but the launcher bakes only four values; the running
        # server reads the rest from its live snapshot, so an edit needs no rebuild.
        targets = catalog.get_build_time_targets_by_key()

        for key in ("Endpoints:Service:Api", "Endpoints:Storage:Blob"):
            assert key not in targets
        for key in ("Auth:JWT:Issuer", "Auth:JWT:Audience"):
            assert "website" not in targets[key]
        for key in ("Auth:Clerk:PublishableKey", "Site:Environment", "Site:Name", "Site:Url"):
            assert targets[key] == ("website",)


class TestBakedBuildTimeKeys:
    def test_website_baked_keys_match_the_launcher_allow_list(self):
        # The launcher bakes exactly these keys, so the admin page must report exactly these as needing a rebuild.
        source = _LAUNCHER_SOURCE.read_text(encoding="utf-8")
        match = re.search(r"const BUILD_TIME_KEYS[^=]*=\s*new Set\(\[(?P<keys>[^\]]*)\]\)", source)

        assert match is not None, (
            "BUILD_TIME_KEYS changed shape in env.ts; update this guard and _BAKED_BUILD_TIME_KEYS"
        )
        launcher_keys = set(re.findall(r'"([^"]+)"', match["keys"]))
        assert launcher_keys == set(catalog._BAKED_BUILD_TIME_KEYS["website"])

    def test_every_baked_key_is_in_its_targets_build_time_document(self):
        for target, keys in catalog._BAKED_BUILD_TIME_KEYS.items():
            index = catalog.get_target_index(target)
            assert index is not None
            assert set(keys) <= set(index.build_time_keys)


class TestConfigRegistry:
    def test_shared_auth_secret_is_registered_for_both_targets(self):
        definition = catalog.get_config_definition("Auth:JWT:Secret")

        assert definition is not None
        assert definition.available_for_targets == ("api", "website")
        assert "api.run-time" in definition.available_in_documents
        assert "website.run-time" in definition.required_in_documents

    def test_unique_endpoint_key_is_registered_for_website_only(self):
        definition = catalog.get_config_definition("Endpoints:Service:Api")

        assert definition is not None
        assert definition.available_for_targets == ("website",)
        assert definition.available_in_documents == ("website.build-time", "website.run-time")

    def test_refresh_interval_resolves_from_target_owners(self, monkeypatch):
        monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "180")
        module = _reload_catalog_module()

        assert module.get_refresh_interval_for_targets(("website",)) == 180
        assert module.get_refresh_interval_for_targets(("missing",)) == 300

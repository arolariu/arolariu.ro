"""Tests for self-asserted client identity parsing and the bounded in-memory client registry."""

from __future__ import annotations

import pytest

from runtime.clients import (
    MAX_CLIENT_NAMES,
    MAX_REGISTRY_ENTRIES,
    ClientIdentity,
    effective_client_name,
    get_client_registry_snapshot,
    parse_client_identity,
    record_client_request,
    reset_clients,
)


@pytest.fixture(autouse=True)
def _clean_registry() -> None:
    reset_clients()


class TestParseClientIdentity:
    def test_accepts_a_valid_identity(self):
        identity = parse_client_identity(
            {"X-Exp-Client": "website-server", "X-Exp-Version": "1a2b3c4", "X-Exp-Instance": "host-1-ab12cd34"}
        )

        assert identity == ClientIdentity(name="website-server", version="1a2b3c4", instance="host-1-ab12cd34")

    def test_header_names_are_case_insensitive(self):
        identity = parse_client_identity({"x-exp-client": "api", "x-exp-version": "2", "x-exp-instance": "i"})

        assert identity.name == "api"

    @pytest.mark.parametrize(
        "name",
        ["", "API", "1api", "a", "a b", "a_b", "x" * 41, "api\r\nforged=1", "ap\u00ef"],
    )
    def test_rejects_invalid_names(self, name: str):
        assert parse_client_identity({"X-Exp-Client": name}).name == "unknown"

    def test_a_caller_cannot_claim_the_overflow_label(self):
        # "other" in the health payload means the name table overflowed; claiming it would fake that signal.
        assert parse_client_identity({"X-Exp-Client": "other"}).name == "unknown"

    def test_a_missing_header_is_unknown(self):
        assert parse_client_identity({}) == ClientIdentity(name="unknown", version="unknown", instance="unknown")

    def test_strips_control_characters_and_truncates_values_to_64(self):
        hostile = "v1.0\r\nforged_field=1\x00" + "z" * 10_000

        identity = parse_client_identity({"X-Exp-Client": "api", "X-Exp-Version": hostile, "X-Exp-Instance": hostile})

        assert "\r" not in identity.version + identity.instance
        assert "\n" not in identity.version + identity.instance
        assert "\x00" not in identity.version + identity.instance
        assert len(identity.version) == 64
        assert len(identity.instance) == 64

    def test_a_value_cannot_carry_the_separators_of_a_log_field(self):
        identity = parse_client_identity(
            {"X-Exp-Client": "api", "X-Exp-Version": "1.0 client=admin", "X-Exp-Instance": 'i"=\\ j'}
        )

        assert identity.version == "1.0_client_admin"
        assert identity.instance == "i____j"

    def test_keeps_the_characters_a_version_or_host_label_needs(self):
        identity = parse_client_identity(
            {"X-Exp-Client": "api", "X-Exp-Version": "1.2.3-rc.1+build:7", "X-Exp-Instance": "host_1.local-ab12cd34"}
        )

        assert identity.version == "1.2.3-rc.1+build:7"
        assert identity.instance == "host_1.local-ab12cd34"


class TestEffectiveClientName:
    def test_the_33rd_distinct_name_folds_into_other(self):
        names = [f"client-{index:02d}" for index in range(MAX_CLIENT_NAMES)]
        for name in names:
            assert effective_client_name(ClientIdentity(name, "1", "i")) == name

        assert effective_client_name(ClientIdentity("client-extra", "1", "i")) == "other"
        assert effective_client_name(ClientIdentity(names[0], "1", "i")) == names[0]

    def test_unknown_never_consumes_a_name_slot(self):
        assert effective_client_name(ClientIdentity("unknown", "unknown", "unknown")) == "unknown"
        for index in range(MAX_CLIENT_NAMES):
            name = f"client-{index:02d}"
            assert effective_client_name(ClientIdentity(name, "1", "i")) == name


class TestClientRegistry:
    def test_counts_requests_per_name_and_instance(self):
        first = ClientIdentity("api", "1", "host-a")
        second = ClientIdentity("api", "1", "host-b")

        record_client_request(first, target="api", stage="run-time")
        record_client_request(first, target="api", stage="run-time")
        record_client_request(second, target="api", stage="build-time")

        entries = {(entry.name, entry.instance): entry for entry in get_client_registry_snapshot()}
        assert entries[("api", "host-a")].request_count == 2
        assert entries[("api", "host-b")].request_count == 1
        assert entries[("api", "host-b")].last_stage == "build-time"
        assert entries[("api", "host-a")].last_target == "api"

    def test_is_bounded_to_64_entries_evicting_the_least_recently_seen(self):
        for index in range(MAX_REGISTRY_ENTRIES + 5):
            record_client_request(ClientIdentity("api", "1", f"instance-{index:03d}"), target="api", stage="config")

        snapshot = get_client_registry_snapshot()

        assert len(snapshot) == MAX_REGISTRY_ENTRIES
        instances = {entry.instance for entry in snapshot}
        assert "instance-000" not in instances
        assert f"instance-{MAX_REGISTRY_ENTRIES + 4:03d}" in instances

    def test_a_folded_name_is_registered_under_other(self):
        for index in range(MAX_CLIENT_NAMES):
            record_client_request(ClientIdentity(f"client-{index:02d}", "1", "i"), target="api", stage="config")

        record_client_request(ClientIdentity("one-too-many", "1", "i"), target="api", stage="config")

        assert "other" in {entry.name for entry in get_client_registry_snapshot()}
        assert "one-too-many" not in {entry.name for entry in get_client_registry_snapshot()}

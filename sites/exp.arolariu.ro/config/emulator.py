"""Local Azure App Configuration emulator store for exp.arolariu.ro.

The emulator is the only local home of configuration values. exp seeds it once from a developer-owned JSON file,
reads snapshots from it, and writes ``/admin`` edits back to it.
"""

from __future__ import annotations

import json
import logging
import os
import threading
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path

from azure.appconfiguration import AzureAppConfigurationClient, ConfigurationSetting
from azure.core.exceptions import ResourceExistsError

from config.catalog import get_config_registry, get_feature_storage_key
from config.settings import get_appconfig_connection_string, get_runtime_infra_mode

logger = logging.getLogger(__name__)

type SeedOverrides = dict[str, str]

LOCAL_LABEL = "DEVELOPMENT"
"""The one label the local emulator holds: seeding, reads, and admin edits all use it."""

_OVERRIDE_PREFIX = "EXP_SEED_OVERRIDE__"
_PLACEHOLDER_PREFIX = "<replace-"
_CONNECTION_TIMEOUT_SECONDS = 5
_READ_TIMEOUT_SECONDS = 10
_RETRY_TOTAL = 2


@dataclass(frozen=True, slots=True)
class SeedResult:
    """Counts describing what one seeding pass did to the emulator."""

    added: int
    preserved: int
    upserted: int
    skipped: int = 0


def _create_client() -> AzureAppConfigurationClient:
    """Create the SDK client for the emulator; the single patch point for tests."""

    connection_string = get_appconfig_connection_string()
    if connection_string is None:
        raise RuntimeError("EXP_APPCONFIG_CONNECTION_STRING is required to reach the App Configuration emulator")

    return AzureAppConfigurationClient.from_connection_string(
        connection_string,
        retry_total=_RETRY_TOTAL,
        connection_timeout=_CONNECTION_TIMEOUT_SECONDS,
        read_timeout=_READ_TIMEOUT_SECONDS,
    )


def read_seed_overrides(environ: Mapping[str, str]) -> SeedOverrides:
    """Collect AppHost-owned keys from ``EXP_SEED_OVERRIDE__<Section>__<Name>`` variables.

    A double underscore stands for ``:`` so ``EXP_SEED_OVERRIDE__Endpoints__Database__SQL`` becomes
    ``Endpoints:Database:SQL``. Windows reports variable names in upper case; :func:`seed_emulator` restores the
    spelling of known keys.
    """

    overrides: SeedOverrides = {}
    for name, value in environ.items():
        if not name.upper().startswith(_OVERRIDE_PREFIX):
            continue

        key = name[len(_OVERRIDE_PREFIX) :].replace("__", ":")
        if not key.strip(":"):
            raise ValueError(f"Environment variable {name} does not name a configuration key after {_OVERRIDE_PREFIX}")

        overrides[key] = value

    return overrides


def load_emulator_config(label: str) -> dict[str, str]:
    """Load every key stored under ``label`` from the emulator.

    Raises:
        RuntimeError: The emulator is unreachable, rejected the request, or holds no keys under ``label``. exp
            never serves an empty snapshot.
    """

    try:
        with _create_client() as client:
            snapshot = {
                setting.key: setting.value or "" for setting in client.list_configuration_settings(label_filter=label)
            }
    except Exception as exception:
        raise RuntimeError(
            f"Failed to load configuration (label={label}) from the App Configuration emulator: "
            f"{type(exception).__name__}"
        ) from exception

    if not snapshot:
        raise RuntimeError(
            f"The App Configuration emulator holds no keys under label {label}; "
            "point EXP_SEED_FILE at a seed file (copy config.local.example.json to config.local.json) to seed it"
        )

    return snapshot


def write_emulator_value(key: str, value: str, label: str) -> bool:
    """Persist one value and return ``True`` when the key already existed."""

    setting = ConfigurationSetting(key=key, value=value, label=label)
    with _create_client() as client:
        try:
            client.add_configuration_setting(setting)
        except ResourceExistsError:
            client.set_configuration_setting(setting)
            return True

    return False


def scalar_to_text(value: object) -> str | None:
    """Render a string, number or boolean as App Configuration text; ``None`` for anything structured."""

    if isinstance(value, str):
        return value
    if isinstance(value, bool | int | float):
        return json.dumps(value)

    return None


def resolve_emulator_key(key: str, label: str) -> str:
    """Spell ``key`` the way the registry or the store already does, because emulator keys are case-sensitive."""

    with _create_client() as client:
        stored = [setting.key for setting in client.list_configuration_settings(label_filter=label)]

    return _canonical_key(get_feature_storage_key(key) or key, [*get_config_registry(), *stored])


# Spelling a key and writing it are two round trips; without one lock around both, two edits of the same new key in
# different cases could each find it absent and store it twice.
_persist_lock = threading.Lock()


def persist_emulator_value(key: str, value: str, label: str) -> tuple[str, bool]:
    """Spell ``key`` the way the store does, then persist ``value``; return the stored key and whether it existed."""

    with _persist_lock:
        stored_key = resolve_emulator_key(key, label)
        return stored_key, write_emulator_value(stored_key, value, label)


def _stringify_seed_value(key: str, value: object, seed_path: Path) -> str:
    text = scalar_to_text(value)
    if text is not None:
        return text

    kind = "null" if value is None else "an object" if isinstance(value, dict) else "an array"
    raise ValueError(f"Seed file {seed_path}: key '{key}' must be a string, number, or boolean, but is {kind}")


def _read_seed_file(seed_path: Path) -> dict[str, str]:
    if not seed_path.is_file():
        raise FileNotFoundError(
            f"Seed file {seed_path} does not exist; copy config.local.example.json to config.local.json and edit it"
        )

    try:
        payload = json.loads(seed_path.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError as exception:
        raise ValueError(f"Seed file {seed_path} is not valid JSON: {exception}") from exception
    if not isinstance(payload, dict):
        raise ValueError(f"Seed file {seed_path} must contain a JSON object, but contains {type(payload).__name__}")

    return {str(key): _stringify_seed_value(str(key), value, seed_path) for key, value in payload.items()}


def _canonical_key(key: str, known_keys: Iterable[str]) -> str:
    lookup = {known.lower(): known for known in known_keys}
    return lookup.get(key.lower(), key)


def _canonicalize_seed_entries(entries: Mapping[str, str], seed_path: Path) -> dict[str, str]:
    """Spell registered seed keys the way the registry and the run-time document read them.

    App Configuration keys are case-sensitive, so a mis-cased registered key would be stored as a key nothing reads
    and would slip past the placeholder guard; a feature flag seeded by its bare name would not reach the run-time
    document, which reads ``FeatureManagement:<id>``. Two entries that name one key are refused.
    """

    registry = {key.lower(): key for key in get_config_registry()}
    canonical: dict[str, str] = {}
    spellings: dict[str, str] = {}
    for key, value in entries.items():
        stored = get_feature_storage_key(key) or registry.get(key.lower(), key)
        folded = stored.lower()
        if folded in spellings:
            raise ValueError(
                f"Seed file {seed_path}: keys '{spellings[folded]}' and '{key}' name the same configuration key"
            )

        spellings[folded] = key
        canonical[stored] = value

    return canonical


# Connection-string parts that hold a credential; an override whose credential is empty must never reach the store.
_CREDENTIAL_PARTS = frozenset({"password", "pwd", "accountkey", "sharedaccesskey", "secret"})


def _empty_credential_parts(value: str) -> list[str]:
    """Return the names of the credential parts of a connection string that are present but empty."""

    parts: list[str] = []
    for segment in value.split(";"):
        name, separator, text = segment.partition("=")
        if separator and name.strip().lower() in _CREDENTIAL_PARTS and not text.strip():
            parts.append(name.strip())

    return parts


def _unfilled_required_keys(entries: Mapping[str, str], skipped: Iterable[str]) -> list[str]:
    """Return required keys whose seed value is still the ``<replace-...>`` placeholder from the example file."""

    registry = get_config_registry()
    overridden = set(skipped)
    return sorted(
        key
        for key, value in entries.items()
        if key not in overridden
        and value.startswith(_PLACEHOLDER_PREFIX)
        and key in registry
        and registry[key].required_in_documents
    )


def seed_emulator(seed_path: Path | None, overrides: SeedOverrides, label: str) -> SeedResult:
    """Seed the emulator from a developer-owned JSON file and the AppHost-owned overrides.

    Developer keys are added only when missing, so values edited later through ``/admin`` survive restarts.
    ``overrides`` carry AppHost-owned infrastructure keys that are upserted on every start, with or without a seed
    file (``None``). A required key that still holds the example file's ``<replace-...>`` placeholder stops the
    seeding, so a half-filled file cannot start exp; an optional key with a placeholder is skipped instead of stored,
    so filling it in later still seeds it.
    """

    entries = _canonicalize_seed_entries(_read_seed_file(seed_path), seed_path) if seed_path is not None else {}
    known_keys = [*get_config_registry(), *entries]
    resolved_overrides = {_canonical_key(key, known_keys): value for key, value in overrides.items()}
    declared = set(known_keys)
    undeclared = sorted(key for key in resolved_overrides if key not in declared)
    if undeclared:
        raise ValueError(
            f"{_OVERRIDE_PREFIX}* names keys that neither the exp registry nor the seed file declares: "
            f"{', '.join(undeclared)}"
        )

    empty_credentials = {
        key: parts for key, value in resolved_overrides.items() if (parts := _empty_credential_parts(value))
    }
    if empty_credentials:
        # Publishing it would persist an unusable value that survives restarts; the variable it is built from is unset.
        listed = ", ".join(f"{key} ({', '.join(parts)})" for key, parts in sorted(empty_credentials.items()))
        raise ValueError(
            f"{_OVERRIDE_PREFIX}* carries an empty credential for: {listed}; set the variable it is built from"
        )

    unfilled = _unfilled_required_keys(entries, resolved_overrides)
    if unfilled:
        raise ValueError(
            f"Seed file {seed_path}: replace the placeholder values (the '{_PLACEHOLDER_PREFIX}...' text from the "
            f"example file) for these required keys: {', '.join(unfilled)}"
        )

    added = preserved = skipped = 0
    with _create_client() as client:
        for key, value in entries.items():
            if key in resolved_overrides:
                continue

            if value.startswith(_PLACEHOLDER_PREFIX):
                skipped += 1
                continue

            try:
                client.add_configuration_setting(ConfigurationSetting(key=key, value=value, label=label))
                added += 1
            except ResourceExistsError:
                preserved += 1

        for key, value in resolved_overrides.items():
            client.set_configuration_setting(ConfigurationSetting(key=key, value=value, label=label))

    return SeedResult(added=added, preserved=preserved, upserted=len(resolved_overrides), skipped=skipped)


def seed_emulator_from_environment() -> SeedResult | None:
    """Seed the emulator when exp runs locally with a connection string; otherwise do nothing.

    ``EXP_SEED_FILE`` names the developer seed file and ``EXP_SEED_OVERRIDE__*`` carry the AppHost-owned keys. Either
    one triggers seeding, so the overrides are never skipped on an emulator that already holds keys.
    """

    if get_runtime_infra_mode() != "local" or get_appconfig_connection_string() is None:
        return None

    seed_file = os.getenv("EXP_SEED_FILE", "").strip()
    overrides = read_seed_overrides(os.environ)
    if not seed_file and not overrides:
        return None

    result = seed_emulator(Path(seed_file) if seed_file else None, overrides, LOCAL_LABEL)
    logger.info(
        "Seeded the App Configuration emulator (label=%s): %d added, %d preserved, %d upserted, %d skipped",
        LOCAL_LABEL,
        result.added,
        result.preserved,
        result.upserted,
        result.skipped,
    )
    return result

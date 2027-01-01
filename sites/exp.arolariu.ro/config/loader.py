"""Configuration loading and feature extraction for exp.arolariu.ro."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from config.emulator import LOCAL_LABEL, load_emulator_config
from config.settings import (
    get_appconfig_connection_string,
    get_refresh_interval_seconds,
    get_runtime_infra_mode,
)
from telemetry.bootstrap import (
    record_config_load_metric,
    record_current_span_exception,
    set_current_span_attributes,
    start_span,
)

logger = logging.getLogger(__name__)

type ConfigSnapshot = dict[str, str]
type FeatureSnapshot = dict[str, bool]


@dataclass(frozen=True, slots=True)
class ConfigLoaderStats:
    """Represents the current in-memory snapshot state for observability surfaces."""

    keys_loaded: int
    load_count: int
    last_loaded_at: str | None


# Global config snapshot. Access is synchronized because request handlers and
# refresh logic may run concurrently in the same process.
_config: ConfigSnapshot = {}
_loaded = False
_last_loaded_at: float | None = None
_last_loaded_at_utc: datetime | None = None
_load_count = 0
# Set by a forced refresh and cleared by the next successful load, so a refresh that failed is retried by the next
# read even when the periodic refresh is disabled.
_refresh_pending = False
_config_lock = threading.RLock()
# Held by the one reader that is loading on behalf of everyone; the others serve the snapshot they already have.
_load_lock = threading.Lock()
# Forced refreshes (admin edits) load without waiting for a reader, so readers must know one is already on the wire.
_forced_refreshes_in_flight = 0

# Loads are numbered in the order they start. A load publishes only when no later-started load already has, so a slow
# provider read can never replace a newer snapshot, and a forced refresh stays pending until a load that began after
# the edit has been published.
_load_tickets = 0
_published_ticket = 0
_refresh_requested_after_ticket = 0

# Per-label cache: label -> (snapshot, monotonic timestamp).
# Used by get_config_for_label() so that consumers can request a specific
# Azure App Configuration label without disturbing the default snapshot.
_config_by_label: dict[str, tuple[ConfigSnapshot, float]] = {}
# Bumped by every forced refresh; a label load that began under an older epoch is returned but never cached.
_label_epoch = 0


def _service_root() -> Path:
    """Return the exp service root regardless of the current module location."""

    return Path(__file__).resolve().parent.parent


def _is_refresh_due(current_time: float | None = None) -> bool:
    """Determine whether automatic refresh should run for the current snapshot."""

    if not _loaded or _last_loaded_at is None:
        return False

    if _refresh_pending:
        return True

    refresh_interval_seconds = get_refresh_interval_seconds(allow_zero=True)
    if refresh_interval_seconds == 0:
        return False

    now = current_time if current_time is not None else time.monotonic()
    return (now - _last_loaded_at) >= refresh_interval_seconds


def _resolve_local_config_paths() -> tuple[Path, Path]:
    """Resolve the primary and fallback config paths for local-mode loading."""

    local_path = os.getenv("EXP_LOCAL_CONFIG_PATH", "").strip()
    primary_path = Path(local_path) if local_path else _service_root() / "config.json"
    fallback_path = _service_root() / "config.template.json"
    return primary_path, fallback_path


def _normalize_config_snapshot(payload: Mapping[object, object]) -> ConfigSnapshot:
    """Normalize a provider payload into a plain ``dict[str, str]`` snapshot."""

    return {str(key): str(value) for key, value in payload.items()}


def resolve_environment_label() -> str:
    """Resolve the App Configuration label for the current environment."""

    environment = (
        os.getenv("EXP_ENVIRONMENT")
        or os.getenv("AZURE_FUNCTIONS_ENVIRONMENT")
        or os.getenv("ENVIRONMENT")
        or "Development"
    )
    return "PRODUCTION" if environment == "Production" else "DEVELOPMENT"


def _load_local_config() -> ConfigSnapshot:
    """Load configuration from the service-local JSON files for local development."""

    config_path, template_path = _resolve_local_config_paths()
    if not config_path.exists():
        if template_path.exists():
            logger.warning(
                "Local config not found at %s; loading template from %s",
                config_path,
                template_path,
            )
            config_path = template_path
        else:
            logger.warning("Local config not found at %s, using empty config", config_path)
            return {}

    try:
        with config_path.open("r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except (OSError, json.JSONDecodeError) as exception:
        logger.error("Failed to load local config from %s: %s", config_path, exception)
        return {}

    if not isinstance(payload, dict):
        logger.error(
            "Local config root must be a JSON object at %s, but found %s",
            config_path,
            type(payload).__name__,
        )
        return {}

    return _normalize_config_snapshot(payload)


def _load_azure_config(label: str | None = None) -> ConfigSnapshot:
    """Load configuration from Azure App Configuration plus Key Vault references.

    Args:
        label: The Azure App Configuration label to load. When ``None``, the
            label is resolved automatically from the environment via
            :func:`resolve_environment_label`.
    """

    from azure.appconfiguration.provider import AzureAppConfigurationKeyVaultOptions, SettingSelector, load
    from azure.identity import DefaultAzureCredential

    client_id = os.getenv("AZURE_CLIENT_ID")
    credential = DefaultAzureCredential(managed_identity_client_id=client_id) if client_id else DefaultAzureCredential()

    endpoint = os.getenv("AZURE_APPCONFIG_ENDPOINT")
    if not endpoint:
        raise RuntimeError("AZURE_APPCONFIG_ENDPOINT env var is required in azure mode")

    resolved_label = label if label is not None else resolve_environment_label()
    logger.info("Loading config from Azure App Configuration (endpoint=%s, label=%s)", endpoint, resolved_label)

    config = load(
        endpoint=endpoint,
        credential=credential,
        selects=[SettingSelector(key_filter="*", label_filter=resolved_label)],
        key_vault_options=AzureAppConfigurationKeyVaultOptions(credential=credential),
    )

    return _normalize_config_snapshot(dict(config))


def _load_config_for_infrastructure(infra: str) -> ConfigSnapshot:
    """Load configuration for the resolved infrastructure mode."""

    if infra == "azure":
        return _load_azure_config()

    if get_appconfig_connection_string() is not None:
        return load_emulator_config(LOCAL_LABEL)

    return _load_local_config()


def _load_config_for_label(label: str) -> ConfigSnapshot:
    """Load one Azure App Configuration label."""

    return _load_azure_config(label=label)


def load_config() -> ConfigSnapshot:
    """Load configuration based on the current ``INFRA`` environment variable."""

    global _config, _loaded, _last_loaded_at
    global _last_loaded_at_utc, _load_count, _refresh_pending, _load_tickets, _published_ticket

    with _config_lock:
        _load_tickets += 1
        ticket = _load_tickets

    infra = get_runtime_infra_mode()
    source = "azure" if infra == "azure" else "local"
    logger.info("Loading configuration (INFRA=%s)", infra)
    started_at = time.perf_counter()

    with start_span(
        "exp.config.load",
        instrumentation_scope=__name__,
        attributes={
            "exp.config.source": source,
            "exp.infra.mode": infra,
        },
    ):
        try:
            loaded_config = _load_config_for_infrastructure(infra)
        except Exception as exception:
            duration_ms = (time.perf_counter() - started_at) * 1000
            record_config_load_metric(
                source=source,
                outcome="failure",
                duration_ms=duration_ms,
            )
            record_current_span_exception(exception)
            set_current_span_attributes(
                {
                    "exp.config.outcome": "failure",
                    "exp.config.load.duration_ms": round(duration_ms, 3),
                }
            )
            raise

        duration_ms = (time.perf_counter() - started_at) * 1000
        record_config_load_metric(
            source=source,
            outcome="success",
            duration_ms=duration_ms,
        )
        set_current_span_attributes(
            {
                "exp.config.outcome": "success",
                "exp.config.keys_loaded": len(loaded_config),
                "exp.config.load.duration_ms": round(duration_ms, 3),
            }
        )

        with _config_lock:
            if ticket < _published_ticket:
                logger.info("Discarded a configuration load that finished after a newer one was published")
                return dict(_config)

            _config = loaded_config
            _loaded = True
            _last_loaded_at = time.monotonic()
            _last_loaded_at_utc = datetime.now(UTC)
            _load_count += 1
            _published_ticket = ticket
            if ticket > _refresh_requested_after_ticket:
                _refresh_pending = False
            logger.info("Loaded %d configuration keys", len(_config))
            return dict(_config)


def _refresh_if_due() -> None:
    with _config_lock:
        due = _is_refresh_due()

    if due:
        logger.info("Refreshing configuration due to refresh interval.")
        set_current_span_attributes({"exp.config.refresh_due": True})
        load_config()


def get_config() -> ConfigSnapshot:
    """Return the current configuration snapshot, loading or refreshing when needed.

    One reader at a time refreshes a stale snapshot; the others keep serving the current one rather than queueing
    behind the provider round trip. The first load has no snapshot to serve, so concurrent first readers wait for it.
    """

    with _config_lock:
        has_snapshot = _loaded
        due = not _loaded or _is_refresh_due()
        forced_refresh_running = _forced_refreshes_in_flight > 0

    if due and has_snapshot:
        # A forced refresh already has a provider call on the wire; a reader starting another would only wait twice.
        if not forced_refresh_running and _load_lock.acquire(blocking=False):
            try:
                _refresh_if_due()
            except Exception:
                # The snapshot in hand is still the last good one; the next read retries because the refresh stays due.
                logger.exception("Configuration refresh failed; serving the last good snapshot")
            finally:
                _load_lock.release()
    elif due:
        with _load_lock:
            with _config_lock:
                still_empty = not _loaded
            if still_empty:
                load_config()

    # Return a detached snapshot so callers cannot mutate shared state.
    with _config_lock:
        return dict(_config)


_ALLOWED_LABELS: frozenset[str] = frozenset({"DEVELOPMENT", "PRODUCTION"})
# One lock per label, so a cold load of one label never holds up readers of the other.
_label_load_locks: dict[str, threading.Lock] = {label: threading.Lock() for label in _ALLOWED_LABELS}


def get_config_for_label(label: str) -> ConfigSnapshot:
    """Return a configuration snapshot for the given App Configuration label.

    Only ``DEVELOPMENT`` and ``PRODUCTION`` labels are accepted. Unknown labels fall back to the default
    snapshot. The local emulator (and the legacy local JSON file) hold a single live label
    (:data:`config.emulator.LOCAL_LABEL`), so a local exp serves its default snapshot for every requested label:
    callers such as the API always ask for ``PRODUCTION``, whichever environment they run in. Only Azure App
    Configuration is label-aware.
    """

    label = label.strip().upper()
    if label not in _ALLOWED_LABELS or get_runtime_infra_mode() != "azure":
        return get_config()

    refresh_interval = get_refresh_interval_seconds(allow_zero=True)

    def fresh_snapshot() -> ConfigSnapshot | None:
        with _config_lock:
            cached = _config_by_label.get(label)
            if cached is None:
                return None

            snapshot, loaded_at = cached
            is_stale = refresh_interval > 0 and (time.monotonic() - loaded_at) >= refresh_interval
            return None if is_stale else dict(snapshot)

    if (snapshot := fresh_snapshot()) is not None:
        return snapshot

    with _config_lock:
        stale = _config_by_label.get(label)

    # One reader refreshes a stale label; the rest keep the snapshot they have instead of queueing behind Azure.
    label_lock = _label_load_locks[label]
    if stale is not None:
        if not label_lock.acquire(blocking=False):
            return dict(stale[0])
    else:
        label_lock.acquire()

    try:
        if (snapshot := fresh_snapshot()) is not None:
            return snapshot

        with _config_lock:
            epoch = _label_epoch
            # A reader that queued on the lock may find the snapshot another reader published meanwhile; it is the
            # fallback if this load fails.
            stale = _config_by_label.get(label)
        started_at = time.monotonic()
        logger.info("Loading label-specific config (label=%s)", label)
        try:
            snapshot = _load_config_for_label(label)
        except Exception:
            if stale is None:
                raise
            logger.exception("Configuration refresh failed for label %s; serving the last good snapshot", label)
            return dict(stale[0])
        with _config_lock:
            if epoch == _label_epoch:
                _config_by_label[label] = (snapshot, started_at)
        return dict(snapshot)
    finally:
        label_lock.release()


def get_config_value(key: str) -> str | None:
    """Get a single configuration value by key."""

    return get_config().get(key)


def get_config_section(prefix: str) -> ConfigSnapshot:
    """Get all config values whose keys start with the provided section prefix."""

    config_snapshot = get_config()
    section_prefix = f"{prefix}:"
    return {key: value for key, value in config_snapshot.items() if key.startswith(section_prefix)}


def refresh_config() -> ConfigSnapshot:
    """Force-refresh configuration, including every label-scoped snapshot, and return the latest default snapshot.

    The provider round trip runs outside the snapshot lock so health probes and readers never wait for it;
    ``load_config`` publishes the new snapshot under the lock. A failed refresh leaves the edit pending, and the next
    read retries it.
    """

    global _refresh_pending, _refresh_requested_after_ticket, _label_epoch, _forced_refreshes_in_flight

    with _config_lock:
        _config_by_label.clear()
        _label_epoch += 1
        _refresh_pending = True
        _refresh_requested_after_ticket = _load_tickets
        _forced_refreshes_in_flight += 1
    try:
        return load_config()
    finally:
        with _config_lock:
            _forced_refreshes_in_flight -= 1


def get_config_stats() -> ConfigLoaderStats:
    """Return a detached snapshot of in-memory configuration loader state."""

    with _config_lock:
        return ConfigLoaderStats(
            keys_loaded=len(_config),
            load_count=_load_count,
            last_loaded_at=_last_loaded_at_utc.isoformat() if _last_loaded_at_utc is not None else None,
        )


def update_config_value(key: str, value: str) -> bool:
    """Update a single key in the in-memory config snapshot.

    Returns ``True`` if the key already existed, ``False`` if it was newly
    created.  The change lives in memory only and is lost on process restart; edits that must persist go through
    :func:`config.emulator.write_emulator_value` or Azure App Configuration.
    """

    with _config_lock:
        existed = key in _config
        _config[key] = value
        return existed


def _parse_bool(value: str) -> bool | None:
    """Parse a string as a boolean flag value."""

    lower = value.strip().lower()
    if lower in {"true", "1", "yes", "on"}:
        return True
    if lower in {"false", "0", "no", "off"}:
        return False
    return None


def _extract_feature_from_json_payload(raw_value: str) -> bool | None:
    """Extract the ``enabled`` field from an Azure App Configuration feature payload."""

    try:
        payload: Any = json.loads(raw_value)
    except (ValueError, TypeError):
        return None

    if not isinstance(payload, dict):
        return None

    enabled = payload.get("enabled")
    if isinstance(enabled, bool):
        return enabled
    if isinstance(enabled, str):
        return _parse_bool(enabled)
    return None


def _resolve_feature_state(config: Mapping[str, str], feature_id: str) -> bool:
    """Resolve one feature flag using the supported precedence rules."""

    feature_management_key = f"FeatureManagement:{feature_id}"
    feature_management_value = config.get(feature_management_key)
    if feature_management_value is not None:
        parsed = _parse_bool(feature_management_value)
        if parsed is None:
            logger.warning(
                "Feature flag %s has an invalid FeatureManagement value %r; defaulting to False.",
                feature_id,
                feature_management_value,
            )
            return False

        return parsed

    app_config_key = f".appconfig.featureflag/{feature_id}"
    app_config_value = config.get(app_config_key)
    if app_config_value is not None:
        parsed = _extract_feature_from_json_payload(app_config_value)
        if parsed is None:
            logger.warning(
                "Feature flag %s has an invalid App Configuration payload; defaulting to False.",
                feature_id,
            )
            return False

        return parsed

    return False


def extract_features(config: Mapping[str, str], feature_ids: Sequence[str]) -> FeatureSnapshot:
    """Extract feature flag states for the given IDs from a config snapshot.

    The platform supports two conventions:

    1. ``FeatureManagement:<id>`` with string boolean values.
    2. ``.appconfig.featureflag/<id>`` with Azure App Configuration JSON payloads.

    When a feature is not configured, the result defaults to ``False`` so callers
    always receive a full feature map for the registered IDs.
    """

    return {feature_id: _resolve_feature_state(config, feature_id) for feature_id in feature_ids}

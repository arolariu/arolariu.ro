"""Shared environment-driven settings helpers for the exp runtime."""

from __future__ import annotations

import os
from typing import Final

DEFAULT_INFRA_MODE: Final[str] = "local"
DEFAULT_REFRESH_INTERVAL_SECONDS: Final[int] = 300


def get_runtime_infra_mode(*, default: str = DEFAULT_INFRA_MODE) -> str:
    """Return the normalized infrastructure mode for the current process."""

    raw_value = os.getenv("INFRA", default)
    normalized = raw_value.strip().lower()
    return normalized or default


def get_appconfig_connection_string() -> str | None:
    """Return the local App Configuration emulator connection string, or ``None`` when it is blank or unset."""

    return os.getenv("EXP_APPCONFIG_CONNECTION_STRING", "").strip() or None


def supports_label_selection() -> bool:
    """Return whether requests may be routed through :func:`config.loader.get_config_for_label`.

    Azure App Configuration serves each label separately. The local emulator holds a single label and
    ``get_config_for_label`` answers every requested label from it; the legacy local JSON file has no labels.
    """

    return get_runtime_infra_mode() == "azure" or get_appconfig_connection_string() is not None


def get_refresh_interval_seconds(*, allow_zero: bool = False) -> int:
    """Return the configured snapshot refresh interval in seconds.

    Parameters
    ----------
    allow_zero:
        When ``True``, preserves a configured ``0`` so callers can disable
        automatic refresh. When ``False``, non-positive values fall back to the
        default interval.
    """

    raw_value = os.getenv(
        "EXP_CONFIG_REFRESH_INTERVAL_SECONDS",
        str(DEFAULT_REFRESH_INTERVAL_SECONDS),
    ).strip()
    try:
        parsed = int(raw_value)
    except ValueError:
        return DEFAULT_REFRESH_INTERVAL_SECONDS

    if parsed < 0:
        return DEFAULT_REFRESH_INTERVAL_SECONDS

    if parsed == 0:
        return 0 if allow_zero else DEFAULT_REFRESH_INTERVAL_SECONDS

    return parsed

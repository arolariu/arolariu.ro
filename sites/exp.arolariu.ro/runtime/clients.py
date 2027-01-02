"""Self-asserted client identity and a bounded, process-local registry of the clients that called exp.

Clients announce themselves with ``X-Exp-Client``, ``X-Exp-Version``, and ``X-Exp-Instance``. The values are not
authenticated, so they are attribution only: they feed logs, metrics, health, and the admin page, and never an
authorization decision. Because any caller can send any value, every value is sanitized and every collection is bounded.
"""

from __future__ import annotations

import re
import threading
from collections import OrderedDict
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

UNKNOWN_CLIENT: Final[str] = "unknown"
OVERFLOW_CLIENT: Final[str] = "other"
MAX_CLIENT_NAMES: Final[int] = 32
MAX_REGISTRY_ENTRIES: Final[int] = 64
MAX_VALUE_LENGTH: Final[int] = 64

CLIENT_HEADER: Final[str] = "X-Exp-Client"
VERSION_HEADER: Final[str] = "X-Exp-Version"
INSTANCE_HEADER: Final[str] = "X-Exp-Instance"

_NAME_PATTERN: Final[re.Pattern[str]] = re.compile(r"^[a-z][a-z0-9-]{1,39}$")
_VALUE_DISALLOWED: Final[re.Pattern[str]] = re.compile(r"[^A-Za-z0-9._+:-]")


@dataclass(frozen=True, slots=True)
class ClientIdentity:
    """The sanitized identity a caller asserted for one request."""

    name: str
    version: str
    instance: str


@dataclass(frozen=True, slots=True)
class ClientRegistryEntry:
    """One client instance exp has served since the process started."""

    name: str
    version: str
    instance: str
    first_seen_at: str
    last_seen_at: str
    request_count: int
    last_target: str
    last_stage: str


_lock = threading.RLock()
_known_names: set[str] = set()
_registry: OrderedDict[tuple[str, str], ClientRegistryEntry] = OrderedDict()


def _header(headers: Mapping[str, str], name: str) -> str:
    """Return a header value by case-insensitive name, or an empty string."""

    wanted = name.lower()
    for key, value in headers.items():
        if key.lower() == wanted:
            return value

    return ""


def _sanitize_value(raw: str) -> str:
    """Bound a value to a safe alphabet so it can never forge a log field, a header line, or a registry key.

    Anything outside ``[A-Za-z0-9._+:-]`` (spaces, ``=``, quotes, control and non-ASCII characters) becomes ``_``.
    """

    cleaned = _VALUE_DISALLOWED.sub("_", raw.strip())
    return cleaned[:MAX_VALUE_LENGTH] or UNKNOWN_CLIENT


def parse_client_identity(headers: Mapping[str, str]) -> ClientIdentity:
    """Parse and sanitize the identity headers; an invalid, absent, or reserved (``other``) name becomes ``unknown``."""

    raw_name = _header(headers, CLIENT_HEADER).strip()
    name = raw_name if _NAME_PATTERN.fullmatch(raw_name) and raw_name != OVERFLOW_CLIENT else UNKNOWN_CLIENT
    return ClientIdentity(
        name=name,
        version=_sanitize_value(_header(headers, VERSION_HEADER)),
        instance=_sanitize_value(_header(headers, INSTANCE_HEADER)),
    )


def effective_client_name(identity: ClientIdentity) -> str:
    """Return the name to count and register under; the 33rd distinct name folds into ``other``."""

    if identity.name == UNKNOWN_CLIENT:
        return UNKNOWN_CLIENT

    with _lock:
        if identity.name in _known_names:
            return identity.name
        if len(_known_names) < MAX_CLIENT_NAMES:
            _known_names.add(identity.name)
            return identity.name

    return OVERFLOW_CLIENT


def record_client_request(identity: ClientIdentity, *, target: str, stage: str) -> None:
    """Register one request from a client instance, evicting the least recently seen entry when full."""

    name = effective_client_name(identity)
    now = datetime.now(UTC).isoformat()
    key = (name, identity.instance)

    with _lock:
        existing = _registry.pop(key, None)
        _registry[key] = ClientRegistryEntry(
            name=name,
            version=identity.version,
            instance=identity.instance,
            first_seen_at=existing.first_seen_at if existing else now,
            last_seen_at=now,
            request_count=(existing.request_count if existing else 0) + 1,
            last_target=target,
            last_stage=stage,
        )
        while len(_registry) > MAX_REGISTRY_ENTRIES:
            _registry.popitem(last=False)


def get_client_registry_snapshot() -> tuple[ClientRegistryEntry, ...]:
    """Return a detached snapshot of the registry, most recently seen first."""

    with _lock:
        return tuple(reversed(_registry.values()))


def reset_clients() -> None:
    """Clear identity state; tests call this so each one starts clean."""

    with _lock:
        _known_names.clear()
        _registry.clear()

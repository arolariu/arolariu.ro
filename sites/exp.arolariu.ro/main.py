"""exp.arolariu.ro FastAPI service exposing configuration proxy endpoints."""

from __future__ import annotations

import logging
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response

from api.admin import router as admin_router
from api.build_time import router as build_time_router
from api.common import is_non_cacheable_path, resolve_request_target
from api.config import router as config_router
from api.health import router as health_router
from api.run_time import router as run_time_router
from config.emulator import seed_emulator_from_environment
from config.loader import load_config
from runtime.clients import effective_client_name, parse_client_identity, record_client_request
from runtime.metrics import record_request
from telemetry.bootstrap import (
    get_current_trace_context,
    initialize_telemetry,
    record_current_span_exception,
    record_health_failure_metric,
    set_current_span_attributes,
    shutdown_telemetry,
    start_span,
)
from telemetry.health_policy import is_suppressed_path, should_suppress_telemetry

logger = logging.getLogger(__name__)

_CONFIG_PATH_PREFIX = "/api/v1/"
# The last path segment is caller-controlled, so only the routes exp serves are recorded by name.
_CONFIG_STAGES = frozenset({"run-time", "build-time", "config"})
# A caller-supplied request ID is echoed in a header and logged, so only a short token of safe characters is kept.
_SAFE_REQUEST_ID = re.compile(r"[A-Za-z0-9._:-]{1,64}")


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Seed the local emulator when configured, then prime the in-memory configuration snapshot."""

    initialize_telemetry(_app)
    try:
        with start_span(
            "exp.startup.prime_config",
            instrumentation_scope=__name__,
            attributes={"exp.lifecycle.phase": "startup"},
        ):
            seed_emulator_from_environment()
            load_config()
        yield
    finally:
        shutdown_telemetry()


app = FastAPI(
    title="exp.arolariu.ro",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


def _attach_standard_headers(response: Response, request_id: str) -> None:
    """Attach headers that every HTTP response should include."""

    response.headers["X-Request-Id"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"


def _attach_cache_headers(request_path: str, response: Response) -> None:
    """Disable intermediary caching for runtime-derived configuration documents."""

    if is_non_cacheable_path(request_path):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"


def _resolve_request_id(request: Request) -> tuple[str, str]:
    """Return the effective request ID and its provenance.

    An upstream ID is kept only when it is short and made of safe characters, because it is echoed in a response header
    and written to every log line; anything else is replaced so a caller cannot forge log fields.
    """

    request_id = request.headers.get("X-Request-Id", "").strip()
    if _SAFE_REQUEST_ID.fullmatch(request_id):
        return request_id, "upstream"

    return str(uuid.uuid4()), "generated"


def _record_config_request(request: Request, request_id: str, status_code: int) -> None:
    """Attribute one configuration request to its self-asserted client in the log and, when served, the registry.

    Only names and labels are logged, never configuration values. The identity is sanitized and bounded by
    ``runtime.clients``, so a hostile header cannot forge a log line or grow memory. The registry, counters, and the
    bounded name table only see requests that were served (answered with a document): the identity is self-asserted, so
    counting rejected or redirected requests (the router redirects a trailing slash before any authorization runs)
    would let an anonymous caller evict real instances or fold real clients into ``other``. Rejected requests are
    still logged under their sanitized name, which is how they are diagnosed.
    """

    if not request.url.path.startswith(_CONFIG_PATH_PREFIX):
        return

    identity = parse_client_identity(request.headers)
    target = resolve_request_target(request)
    segment = request.url.path.rstrip("/").rsplit("/", 1)[-1]
    stage = segment if segment in _CONFIG_STAGES else "other"
    served = status_code < 300
    if served:
        record_client_request(identity, target=target, stage=stage)
    logger.info(
        "config_request request_id=%s client=%s client_version=%s client_instance=%s target=%s stage=%s status=%s",
        request_id,
        # Resolving a name claims a slot in the bounded name table, which only served requests may do.
        effective_client_name(identity) if served else identity.name,
        identity.version,
        identity.instance,
        target,
        stage,
        status_code,
    )


@app.middleware("http")
async def attach_request_context(
    request: Request,
    call_next: Callable[[Request], Awaitable[Response]],
) -> Response:
    """Attach request metadata headers and log request execution details."""

    request_id, request_id_source = _resolve_request_id(request)
    started_at = time.perf_counter()
    record_request(request.url.path)
    set_current_span_attributes(
        {
            "exp.request.id": request_id,
            "exp.request.id_source": request_id_source,
            "exp.request.path": request.url.path,
        }
    )
    try:
        response = await call_next(request)
    except Exception as exception:
        trace_context = get_current_trace_context()
        record_current_span_exception(exception)
        _record_config_request(request, request_id, 500)
        logger.exception(
            "request_id=%s request_id_source=%s method=%s path=%s trace_id=%s span_id=%s",
            request_id,
            request_id_source,
            request.method,
            request.url.path,
            trace_context.trace_id if trace_context else "0",
            trace_context.span_id if trace_context else "0",
        )
        raise

    elapsed_ms = (time.perf_counter() - started_at) * 1000
    _attach_standard_headers(response, request_id)
    _attach_cache_headers(request.url.path, response)
    set_current_span_attributes(
        {
            "exp.request.id": request_id,
            "exp.request.duration_ms": round(elapsed_ms, 3),
            "exp.response.cache_disabled": is_non_cacheable_path(request.url.path),
        }
    )
    trace_context = get_current_trace_context()
    _record_config_request(request, request_id, response.status_code)

    if is_suppressed_path(request.url.path) and response.status_code >= 500:
        record_health_failure_metric(check="config")

    if not should_suppress_telemetry(request.url.path):
        logger.info(
            "request_id=%s request_id_source=%s trace_id=%s span_id=%s method=%s path=%s status=%s durationMs=%.2f",
            request_id,
            request_id_source,
            trace_context.trace_id if trace_context else "0",
            trace_context.span_id if trace_context else "0",
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
        )
    return response


app.include_router(health_router)
app.include_router(admin_router)
app.include_router(build_time_router)
app.include_router(config_router)
app.include_router(run_time_router)

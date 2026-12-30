# Python Refactor Guidance

Use this only after current behavior in `sites/exp.arolariu.ro` is characterized. Paths are relative to that site.

## What Must Not Change

- Query aliases, normalization, accepted characters, and validation messages.
- Authorization decisions for targets and shared keys.
- Status codes, error metadata, response aliases, defaults, required fields, and the exclusion of server-only fields.
- The separate response shapes of `/api/v1`, health and readiness, and admin routes.
- Cache, request ID, and security headers.
- Configuration loading and the order in which feature flags are read, which the
  [Python catalog](../../../instructions/references/python.md) owns.
- Load and refresh counters, detached snapshots, the shared lock, and the separate per-label caches.
- Metric and span names, attributes, suppression, shutdown cleanup, and side-effect order.

If preserving one of these exposes a defect or needs an auth or contract change, stop and route that work separately.

## Keep Each Owner

A route validates the query through `api/common.py`, authorizes through `security/authz.py`, reads a snapshot through `config/loader.py`,
resolves values through `config/catalog.py`, builds the response through `api/common.py`, and records metrics. In particular:

- target indexes, feature registration, and value resolution stay in `config/catalog.py`;
- loading, refresh, and caches stay in `config/loader.py`, and environment parsing stays in `config/settings.py`;
- headers, request correlation, and logging stay in the middleware in `main.py`, which contains no configuration policy.

## Keep Precise Types

- A PEP 695 `type` alias names a mapping or collection shared between modules.
- `Protocol` describes a narrow input, such as the request headers in `security/authz.py`. `TypedDict` describes dictionary-shaped data.
- A frozen, slotted dataclass holds an immutable result. `TelemetryRuntime` stays mutable because the runtime changes it.
- Moving a field between models must keep `ExpModel`'s rejection of extra fields, immutability, aliases, and defaults.

Do not replace a precise shape with `dict[str, object]`, an untyped tuple, or a dependency bag to simplify imports.

## Imports and Lazy Boundaries

- Azure SDK imports stay inside the provider wrapper functions.
- `_import_telemetry_dependencies` loads telemetry packages lazily, and gauge callbacks look up runtime metrics and loader state when they
  run. Importing either eagerly creates a cycle.
- After a move, update every direct import and external patch target. Do not add a re-export to keep an old test patch working.

## Async and Sync

Keep the lifespan and middleware asynchronous, including the order of the await, the re-raised exception, and response changes. Keep
synchronous routes synchronous: conversion changes thread use, cancellation, and exception timing.

## Common Traps

| Refactor                             | Do not                                                         |
| ------------------------------------ | -------------------------------------------------------------- |
| Share a query or response helper     | Force health or admin responses into the `/api/v1` error shape |
| Consolidate configuration resolution | Merge the two feature readers because their names look alike   |
| Split a large module                 | Import Azure or telemetry packages eagerly                     |
| Centralize environment parsing       | Leave a direct `os.getenv` branch that repeats the policy      |

Run direct tests for configuration, authorization, and telemetry. Add the route tests when a helper crosses the router boundary, and run
Ruff on the changed files.

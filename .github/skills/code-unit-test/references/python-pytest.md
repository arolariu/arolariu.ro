# Python pytest Guidance

Use this only for tests under `sites/exp.arolariu.ro`. Read the source, its nearest `*.test.py`, and `pyproject.toml` first. Paths are
relative to that site.

## Discovery

- Name tests `*.test.py`; the default `test_*.py` pattern is not collected.
- Keep the configured importlib import mode. Do not rely on path insertion or import side effects that need prepend mode.
- Keep a test beside the area it covers: `api/`, `config/`, `security/`, or `telemetry/`.

## Choose the Smallest Real Boundary

| Behavior                                                    | Proof                                                                                            | Live example                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Parsing, precedence, catalog lookup, or an immutable result | Call the real function with fixed inputs                                                         | `config/loader.test.py`, `config/catalog.test.py`, `telemetry/health_policy.test.py`   |
| Settings read from the environment                          | Set or delete the exact variables, then call the real function                                   | `telemetry/settings.test.py`, `security/authz.test.py`                                 |
| Telemetry startup                                           | Run the real bootstrap with a typed fake bundle at the external OpenTelemetry and Azure boundary | `telemetry/bootstrap.test.py`                                                          |
| Authorization decision                                      | Call the real helper with a minimal request stub                                                 | `security/authz.test.py`                                                               |
| Routes, middleware, headers, status codes, or serialization | The shared `TestClient` fixture                                                                  | `main.test.py`, `api/build_time.test.py`, `api/config.test.py`, `api/run_time.test.py` |

Do not use `TestClient` for a pure parser, resolver, settings function, or authorization helper.

## Shared Fixtures and State

`conftest.py` sets local mode, turns telemetry off, and resets metrics and telemetry state for every test. Its `client` fixture suppresses
startup configuration loading. That patch is debt, not a pattern, so a `TestClient` test does not prove startup loading.

- Change the environment with `monkeypatch.setenv` and `monkeypatch.delenv(..., raising=False)`, never through `os.environ` directly.
- Restore every configuration global a test touches. `config/loader.py` keeps the default snapshot and its load metadata separately from the
  per-label cache, so a label test must isolate `_config_by_label` as well as `_config` and `_loaded`.
- Call `reset_metrics()` and `reset_telemetry_state()` when a test starts those runtimes on purpose.
- Pass time explicitly, as in `_is_refresh_due(current_time=...)`. Do not sleep.
- Use fixed identifiers, timestamps, configuration maps, principals, and feature values. Never depend on a developer's configuration file,
  cloud identity, network, or test order.

## Import-Time State

`config/catalog.py` builds its target indexes and refresh intervals at import. When a test changes a variable that feeds them, reload the
module with `importlib.reload`, as `config/catalog.test.py` does.

Check first when the value is computed: at import, on each call, or when a process cache refreshes. Reload or reset only the module that
owns it.

## Patch Targets

The [mock-boundary catalog](mock-boundary-catalog.md) owns what may be replaced. Patch an external dependency where its consumer resolves
it. `config/loader.py` imports `azure.appconfiguration.provider.load` inside `_load_azure_config`, so replace that SDK function before the
call. Patching `api.config.get_config` resolves correctly but skips repository behavior; do not add more of those.

## Async and Sync

- The request middleware and lifespan in `main.py`, and the update route in `api/admin.py`, are asynchronous. Most other routes are
  synchronous.
- Test both kinds through `TestClient`. Do not call them in a hand-built event loop or mark a pure-function test as async.
- Prove scheduling, cancellation, or async I/O at the first real async boundary.

## HTTP Contracts

Assert the full contract, not only a status:

- the exact status and message for validation and authorization failures;
- `missingRequiredKeys` when a required entry is absent;
- target, document metadata, configuration shape, feature booleans, and the absence of server-only fields;
- `Cache-Control` and `Pragma` on runtime responses under `/api/v1`;
- the correlation and content-type headers added by the middleware;
- the difference between the `/api/v1` `ErrorResponse`, the health and readiness models, and the admin JSON shapes.

Add negative assertions for leaks: a build-time website response must not contain a run-time signing secret, and an unauthorized request
must not record a successful delivery.

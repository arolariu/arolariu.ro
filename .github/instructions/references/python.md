# Experimental Service Python Reference Catalog

Examples, edge cases and reasons behind `.github/instructions/python.instructions.md`. Paths are relative to `sites/exp.arolariu.ro`. Open
the named file before you copy its pattern.

## Types

Values that several modules share are PEP 695 aliases or frozen dataclasses, not loose dictionaries:

```python
# config/catalog.py
type ConfigKeys = tuple[str, ...]
type ConfigSnapshot = Mapping[str, str]


@dataclass(frozen=True, slots=True)
class TargetConfigIndex:
    """Describes the indexed config documents for one exp consumer target."""

    target: str
    build_time_required_keys: ConfigKeys
    ...
```

- Response models extend `ExpModel` in `models.py`. They are immutable and reject unknown fields.
- Use a `Protocol` when a function needs a small part of a larger object. `RequestLike` in `security/authz.py` has only `headers`, so that
  module does not depend on FastAPI.
- Use a `TypedDict` for a dictionary that is read from or written to JSON. It does not check anything at run time, so validate decoded data
  in code.
- Start new modules with `from __future__ import annotations`. Some older modules do not have it. Leave them as they are.

## Routes and errors

Each file in `api/` exports a `router`, and `main.py` includes it. There is no dependency injection container. A handler under `/api/v1/`
puts the steps in order, and shared helpers do the work:

```python
# api/config.py (shortened)
resolution, error = resolve_config_name_query(name, parameter_name="name")
if error is not None:
    return error

authorization_result = authorize_config_request(req, resolution.definition.available_for_targets)
if not authorization_result.is_authorized:
    return error_response(
        message=authorization_result.message,
        status_code=authorization_result.status_code,
    )
```

- Validate with `resolve_target_query` or `resolve_config_name_query`, and answer with the `build_*` helpers in `api/common.py`. For a new
  failure, add a helper there. This keeps the error shape that the README documents.
- The health routes return `HealthResponse` and `ReadyResponse`, and the operator routes own their responses. Do not assume that every route
  uses the shared error shape.
- `attach_request_context` in `main.py` is the only request middleware. It sets the request ID and the standard headers, writes the request
  log, and logs exceptions before raising them again. Extend it instead of adding another one.
- Ask before you change the status codes or the shape of a public response.

## Feature flags

The catalog holds bare IDs. Two functions add the storage prefix, and they read different keys:

| Function                                       | Used by     | Keys it reads, in order                                      |
| ---------------------------------------------- | ----------- | ------------------------------------------------------------ |
| `_resolve_feature_state` in `config/loader.py` | `/run-time` | `FeatureManagement:<id>`, then `.appconfig.featureflag/<id>` |
| `resolve_config_value` in `config/catalog.py`  | `/config`   | `<id>`, then `FeatureManagement:<id>`                        |

`_resolve_feature_state` stops at the first key that exists. If its value is unreadable, the function logs a warning and returns `False`
without trying the next key. Never put the prefix in the catalog.

## Configuration loading

- **Read the mode through `get_runtime_infra_mode()`.** Every mode except `azure` loads the local file, and a missing `INFRA` counts as
  `local`. Only `security/authz.py` reads `INFRA` itself, because it must reject requests when the mode is missing.
- **Local files never stop the service from starting.** exp uses the template when the file is missing, and an empty configuration when the
  file is unreadable. It logs both.
- **Azure mode fails immediately.** `_load_azure_config` raises `RuntimeError` without `AZURE_APPCONFIG_ENDPOINT`, because an empty
  configuration would be harder to notice.
- **Zero is a valid refresh interval.** `get_refresh_interval_seconds(allow_zero=True)` returns `0` when automatic reloads are off. Without
  the argument, `0` becomes the default interval. Pass it when you decide whether to reload, and omit it when you report the interval to a
  caller.
- **A label is never an error.** `get_config_for_label` returns the default snapshot for an unknown label, and for every label outside Azure
  mode.

## The shared snapshot

The loaded configuration is in module variables of `config/loader.py`. Requests run at the same time in one process, so `_config_lock`
protects these variables.

- Take `_config_lock` in every function that reads or changes the snapshot, and do not add a second lock.
- Return a copy, so that a caller cannot change the shared state:

```python
# config/loader.py (shortened)
def get_config() -> ConfigSnapshot:
    with _config_lock:
        if not _loaded or _is_refresh_due():
            load_config()

        # Return a detached snapshot so callers cannot mutate shared state.
        return dict(_config)
```

## Ruff

`pyproject.toml` owns the rules. Fix the code instead of adding `# noqa`, and ask before you change the rule set.

- Write `str | None` instead of `Optional[str]`.
- Use f-strings, except in logger calls. Those keep `%` formatting, so that the text is built only when the log level is active:
  `logger.info("Loaded %d configuration keys", len(_config))`.
- Do not use mutable default arguments. In Pydantic models, use `Field(default_factory=dict)`.
- Return early instead of nesting conditions, as `_parse_bool` does.

## pytest

- `conftest.py` puts every test in local mode with telemetry off. Its `client` fixture returns a FastAPI test client that skips the
  configuration load at startup.
- Keep the modules of this service real, and replace only external systems. Some older tests patch the configuration functions. Do not copy
  them. The [pytest guidance](../../skills/code-unit-test/references/python-pytest.md) explains what to patch and where.
- A module that reads an environment variable while it loads keeps the old value. Set the variable, then reload the module:

```python
# config/catalog.test.py
def test_uses_default_when_interval_is_invalid(self, monkeypatch):
    monkeypatch.setenv("EXP_CONFIG_REFRESH_INTERVAL_SECONDS", "invalid")
    module = _reload_catalog_module()

    assert module.get_target_index("api").refresh_interval_seconds == 300
```

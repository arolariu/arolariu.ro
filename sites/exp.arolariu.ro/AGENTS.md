# Experimental Service Local Guide

This FastAPI service gives the API and the website server their configuration and feature flags. The [README](README.md) owns its routes,
configuration sources, environment variables, Azure authentication and commands.

## Code layout

- `main.py` builds the app and holds the only request middleware.
- `api/` holds the routers, one per file. `api/common.py` holds the shared validation and responses.
- `config/catalog.py` lists the keys and flags that each target may read. `config/loader.py` loads the configuration and resolves flags.
- `security/authz.py` decides what a service caller may read.
- `telemetry/` sets up OpenTelemetry. `runtime/metrics.py` keeps the counters that `/api/health` returns.
- `models.py` defines the responses.

## Local rules

- Give public functions type hints.
- Use the PEP 695 `type` keyword for aliases.
- Name tests `*.test.py`, not `test_*.py`, and keep them beside the module. Do not add `__init__.py` files: pytest runs in importlib mode.
- Use bare feature flag names in the catalog. The `FeatureManagement:` prefix belongs to storage only.
- `requirements-dev.txt` includes `requirements.txt`, so install only one of them.
- `pyproject.toml` owns the Ruff rules. Fix what Ruff reports instead of suppressing it.

## Local verification

Run from `sites/exp.arolariu.ro`:

```powershell
python -m ruff check .
python -m pytest -q
```

To start the service, see [Run and check](README.md#run-and-check).

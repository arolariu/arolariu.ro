# Experimental Service Local Guide

This FastAPI service provides configuration-proxy and feature-flag behavior.

## Representative Local API

`main.py` and the router modules under `api/` own the complete live route set. The entries below are common public probes/configuration
examples, not an exhaustive inventory.

| Route                     | Responsibility                                                                      |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `/api/health`             | Liveness                                                                            |
| `/api/ready`              | Readiness                                                                           |
| `/api/v1/config?name=KEY` | One indexed configuration value after mode-specific caller and target authorization |

## Local Rules

- Ruff selects E, F, I, W, UP, B, SIM, and RUF with line length 120.
- Public functions have type hints.
- Use the PEP 695 `type` keyword for aliases.
- Tests use `*.test.py`, not `test_*.py`.
- Feature flags use bare catalog names and the `FeatureManagement:` storage prefix.
- `requirements-dev.txt` includes `requirements.txt`; install one, not both.
- Local mode (`INFRA=local`) requires `EXP_APPCONFIG_CONNECTION_STRING` and reads the App Configuration emulator's single label,
  `LOCAL_LABEL` (`DEVELOPMENT`), for every caller; there is no JSON loader, and a missing connection string fails startup.
  `config/emulator.py` owns seeding from `config.local.json` (add-missing for developer keys, upsert for `EXP_SEED_OVERRIDE__*` keys).
  `config.local.example.json` is the committed example.
- Tests reach the emulator only through the `appconfig` fixture in `conftest.py`, which fakes the SDK client at `_create_client`. Blocking
  SDK calls reached from async handlers run through `run_in_threadpool`.

## Local Verification

Run from `sites/exp.arolariu.ro`:

```powershell
python -m ruff check .
python -m pytest -q
```

## Development

Prefer the exp development command owned by root `AGENTS.md`; its Nx target sets `INFRA=local`, the emulator connection string and seed
file, and listens on port 5002. Start the emulator first with `npm run dev:config-store`. A direct run from `sites/exp.arolariu.ro` must set
`INFRA`, `EXP_APPCONFIG_CONNECTION_STRING` and `EXP_SEED_FILE` itself (see the README); `/api/v1/*` authorization returns `500` when `INFRA`
is unset, and without the seed file an empty emulator serves no configuration:

```powershell
pip install -r requirements-dev.txt
$env:INFRA = "local"
$env:EXP_APPCONFIG_CONNECTION_STRING = "Endpoint=http://localhost:8483;Id=arolariu-local;Secret=bG9jYWwtYXBwY29uZmlnLWVtdWxhdG9yLXNlY3JldC0wMDAx"
$env:EXP_SEED_FILE = "config.local.json"
python -m uvicorn main:app --reload --port 5002
```

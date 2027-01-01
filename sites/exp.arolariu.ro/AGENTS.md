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
- Local mode with `EXP_APPCONFIG_CONNECTION_STRING` reads the App Configuration emulator's single label, `LOCAL_LABEL` (`DEVELOPMENT`), for
  every caller; `config/emulator.py` owns seeding from `config.local.json` (add-missing for developer keys, upsert for
  `EXP_SEED_OVERRIDE__*` keys). `config.local.example.json` is the committed example; the JSON loader without a connection string is
  deprecated.
- Tests reach the emulator only through the `appconfig` fixture in `conftest.py`, which fakes the SDK client at `_create_client`. Blocking
  SDK calls reached from async handlers run through `run_in_threadpool`.

## Local Verification

Run from `sites/exp.arolariu.ro`:

```powershell
python -m ruff check .
python -m pytest -q
```

## Development

Prefer the exp development command owned by root `AGENTS.md`; its Nx target sets `INFRA=local` and listens on port 5002. A direct run from
`sites/exp.arolariu.ro` must set `INFRA` itself because `/api/v1/*` authorization returns `500` when it is unset:

```powershell
pip install -r requirements-dev.txt
$env:INFRA = "local"
python -m uvicorn main:app --reload --port 5002
```

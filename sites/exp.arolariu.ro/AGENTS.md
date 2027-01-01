# Configuration Service Local Guide

This FastAPI service provides configuration-proxy and feature-flag behavior to the API and the website server. [`README.md`](README.md)
describes its routes, configuration sources, environment variables, and Azure authentication.

## Representative Local API

`main.py` and the router modules under `api/` own the complete live route set. The entries below are common public probes/configuration
examples, not an exhaustive inventory.

| Route                          | Responsibility                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `/api/health`                  | Liveness                                                                            |
| `/api/ready`                   | Readiness; `keysLoaded` is `0` when a local configuration file could not be read    |
| `/api/v1/run-time?for=website` | Configuration and feature flags that the website server loads at startup            |
| `/api/v1/config?name=KEY`      | One indexed configuration value after mode-specific caller and target authorization |

## Local Rules

- Ruff selects E, F, I, W, UP, B, SIM, and RUF with line length 120. Fix a finding instead of suppressing it.
- Public functions have type hints.
- Use the PEP 695 `type` keyword for aliases.
- Tests use `*.test.py`, not `test_*.py`, and sit beside the module. Do not add `__init__.py` files: pytest runs in importlib mode.
- Feature flags use bare catalog names and the `FeatureManagement:` storage prefix.
- `requirements-dev.txt` includes `requirements.txt`; install one, not both.

## Local Verification

Run from `sites/exp.arolariu.ro`:

```powershell
python -m ruff check .
python -m pytest -q
```

The deployment workflow also runs `bandit` and requires 85% test coverage.

## Development

Prefer the exp development command owned by root `AGENTS.md`; its Nx target sets `INFRA=local` and listens on port 5002. It uses the
`python` on your `PATH`: if `npm run setup` prepared Python, activate `.venv` first. A direct run from `sites/exp.arolariu.ro` must set
`INFRA` itself because `/api/v1/*` authorization returns `500` when it is unset:

```powershell
pip install -r requirements-dev.txt
$env:INFRA = "local"
python -m uvicorn main:app --reload --port 5002
```

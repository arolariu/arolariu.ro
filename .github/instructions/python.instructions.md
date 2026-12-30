---
name: Experimental Service Python
description: Python typing, FastAPI, Ruff, and pytest conventions for the exp configuration service.
applyTo: "sites/exp.arolariu.ro/**/*.py,sites/exp.arolariu.ro/config*.json,sites/exp.arolariu.ro/pyproject.toml,sites/exp.arolariu.ro/requirements*.txt"
---

# Experimental Service Python

These rules apply to `sites/exp.arolariu.ro`. Read its `AGENTS.md` first: it owns the rules for type hints, aliases, test names, feature
flag names and Ruff. Then read the module you change and the test beside it.

## Rules

- Type every value that crosses a module or process boundary.
- Validate requests and external data where they enter the service.
- Keep route handlers thin, and put shared behavior in focused modules.
- Preserve the async behavior of FastAPI.
- Reuse the existing configuration and feature flag helpers.
- Read `pyproject.toml` and the requirements files before you assume a tool or library behavior.

## Reference Catalog

Open `references/python.md` only when the task needs a typing or FastAPI boundary decision, a feature flag resolution question, a
configuration loading, refresh or error-shape decision, or a Ruff or pytest edge case. The catalog adds examples to these rules and does not
change them.

## Validation

Run Ruff and the smallest relevant pytest selection from the service folder.

## Escalation

Ask before you add a dependency, or change the behavior of a public endpoint, authentication or security, or stored configuration.

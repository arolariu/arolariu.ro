# Python and FastAPI Review

Use this for changes under `sites/exp.arolariu.ro`. Read its local guide, the Python instruction, and the live route, configuration,
security, and telemetry owners. The [Python catalog](../../../instructions/references/python.md) owns configuration loading and feature-flag
order, and the [pytest guidance](../../code-unit-test/references/python-pytest.md) owns test boundaries.

## Flag: HTTP and Authorization

- Input used for configuration lookup or external work before it is validated.
- A mode, target, or caller check that is weaker than before. An unknown mode must be denied, and a target hint, a principal ID header, or
  an undecoded principal is not authorization.
- Sensitive configuration, secrets, identity, or provider detail in a response, log, metric, or span.
- A changed alias, status, header, or response shape, including one route family adopting another's error shape.

## Flag: Configuration and State

- Changed source precedence, label handling, cache separation, refresh timing, or import-time catalog construction.
- Shared snapshot changes without the lock, a returned reference to shared state, or unbounded cache growth.
- A Pydantic model that starts accepting extra fields or loses immutability, aliases, defaults, or required fields.
- An Azure or telemetry import that became eager, so local startup needs the cloud or an import cycle appears.

## Flag: Async and Errors

- New blocking I/O on an async request path.
- A broad catch, a success-shaped fallback, or lost provider error translation.
- Duplicate instrumentation, or missing shutdown and global-state cleanup.

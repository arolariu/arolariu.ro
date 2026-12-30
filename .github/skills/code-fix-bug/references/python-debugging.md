# Python Bug Diagnosis

Use this after reproducing a defect in `sites/exp.arolariu.ro`. Paths are relative to that site.

These documents own the behavior you compare against:

- configuration loading, the shared snapshot, and the order in which feature flags are read: the
  [Python catalog](../../../instructions/references/python.md);
- sources, labels, targets, errors, and environment variables: the [exp README](../../../../sites/exp.arolariu.ro/README.md).

## Start from the Visible Boundary

| Symptom                                | Inspect first                                                                                       | Common mistake                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Wrong source, label, or refresh result | `config/settings.py`, then `config/loader.py`                                                       | Reading `INFRA` or the refresh interval in a second module    |
| Wrong feature value                    | Whether the caller uses `resolve_config_value` or `extract_features`                                | Treating the two readers as one order. They differ on purpose |
| Wrong status, body, or header          | The route, `api/common.py`, then the middleware in `main.py`                                        | Fixing serialization in the loader                            |
| Wrong authorization outcome            | `security/authz.py`, then the target owner in `config/catalog.py`, then the route                   | Treating a target hint or a principal ID as authorization     |
| Missing or duplicate telemetry         | `main.py`, then `telemetry/health_policy.py`, `telemetry/settings.py`, and `telemetry/bootstrap.py` | Changing a predicate while the middleware uses another value  |
| Cloud-only failure                     | The wrapper that imports the Azure SDK, and its endpoint, label, and credential inputs              | Debugging the SDK first                                       |

## Configuration and Feature Flags

- For a stale value, reset the default snapshot and the per-label cache first. If the defect disappears, the cause is leaked process or test
  state, not the loader.
- `config/catalog.py` builds its target indexes on import. An environment change that feeds them needs `importlib.reload(catalog)`; settings
  helpers read the environment on each call.
- Find out which feature reader the report is about before you change either. Never store a prefixed name in the catalog to hide a reader
  defect.

## Requests and Responses

Trace in this order: route validation and authorization, catalog and configuration, typed response, middleware, and then FastAPI's own
exception handling. The middleware records the request, awaits the handler, adds headers, and applies no-store headers to the runtime
configuration paths. It records an exception and raises it again.

The response shapes are separate contracts: the shared error builder for `/api/v1`, Pydantic models for health and readiness, and the admin
routes' own JSON. Do not make one match another as a bug fix.

## Authorization

- Azure mode needs a decodable Easy Auth principal with a claim that matches the target's policy. A principal ID header alone is not enough.
- Local and proxy modes check the target header, and the shared token when one is configured.
- An unknown mode is denied.
- A key that several targets share may need `X-Exp-Target` to identify the caller.

Reproduce with the `authorize_*` helper first, then through the route. Any change to accepted identities, tokens, target ownership, or admin
access is an authorization change: stop and ask.

## Async and I/O

- Keep `await call_next(request)` and `await request.json()`. Most configuration routes and Azure wrappers are synchronous, so do not add an
  event loop around them.
- If a synchronous cloud call blocks an async route, prove the scheduling symptom separately. Changing the I/O model is structural work.

## Prove the Fix

- Assert the exact status, body, headers, and absence of forbidden values for an HTTP defect. Use a direct call for configuration and
  telemetry defects.
- Add one nearby precedence or negative case when a fallback could hide the defect.
- Leave environment, reloaded modules, caches, metrics, and telemetry clean.
- The [pytest guidance](../../code-unit-test/references/python-pytest.md) owns fixtures and patch targets. When a patch has no effect, check
  how the consumer imports the name, and whether a reload or a cached snapshot replaced it.

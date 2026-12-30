# Python Docstring Guidance

Use this for Python source in `sites/exp.arolariu.ro`. Paths are relative to that site. `pydoc-markdown.yml` publishes the modules it lists,
so symbols and module ownership in a docstring must resolve.

## Style

- Write concise triple-quoted docstrings. The live modules use both Google-style `Args:` sections (`config/loader.py`) and `Parameters`
  blocks (`config/settings.py`, `runtime/metrics.py`). Follow the module you are in, and do not reformat it.
- Add a section only for something the signature cannot show: constraints, precedence, units, side effects, or failures.
- Document public functions, models, dataclasses, protocols, and typed payloads. Document a private helper only when it encodes policy, such
  as precedence, normalization, locking, authorization, suppression, or lazy loading.
- A module docstring states what the module owns. It never lists routes, variables, commands, or versions.

## Endpoints

Describe the purpose and, when it is not obvious, the required query or header, the owner of the target, the failure outcomes, how a label
behaves in local mode, which fields stay on the server, and side effects such as delivery metrics.

Keep the decorator's `response_model`, the return type, the model, and the route tests consistent. The response shapes differ by route
family, so do not claim one error shape for all of them.

## Models and Types

- Give each response model a domain summary, and use `Field(description=...)` for meaning, units, aliases, and optional behavior.
- Stay consistent with `ExpModel`: extra fields are rejected, instances are frozen, and serialization uses aliases.
- Say what a derived document model adds. For a dataclass, say whether it is an immutable result or a mutable runtime object.
- A field is not safe for the browser merely because a model serializes it. Never put a realistic secret in an example.

## Failures and Side Effects

Use `Raises:` only for exceptions that leave the function. These boundaries are easy to describe wrongly:

- an unreadable or invalid local file is logged and gives an empty snapshot;
- Azure mode needs its endpoint and may raise provider or credential errors;
- readiness turns a configuration failure into its own response;
- the middleware records an exception and raises it again;
- some admin routes turn provider failures into their own JSON.

Name side effects such as changing the in-memory snapshot or a label cache, incrementing process metrics, installing or flushing telemetry,
changing response headers, or updating a value that a restart discards.

## Precedence

Document precedence at the function that resolves it. The two feature readers use different orders, so never write a general "flags prefer
X" statement. The [Python catalog](../../../instructions/references/python.md) holds the verified order.

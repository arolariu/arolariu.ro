# .NET Review

Use this for changes under the API, AppHost, .NET tooling, workers, Brokers, services, endpoints, registration, or DTOs. Read the API guide
and the C# and backend instructions. Read an RFC only when the finding depends on architectural intent.

The rules themselves have these owners:

- [RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md) for the service graph, cancellation, the queue contract, and the HTTP
  mapping;
- [RFC 2002](../../../../docs/rfc/2002-opentelemetry-backend-observability.md) for spans and telemetry privacy;
- [exception catalog](../../backend-vertical-slice/references/exception-telemetry-catalog.md) for the exception each classifier keeps;
- [backend edge cases](../../backend-vertical-slice/references/backend-edge-cases.md) for partitions, null results, and partial failure;
- [layer decision table](../../backend-vertical-slice/references/layer-decision-table.md) for constructors, registration, and lifetimes.

## Flag

- **Direction:** a bypassed layer, a sideways service call, or a domain dependency hidden in a locator, options bag, or factory. The
  Core.Auth topology is intentional and is not a violation.
- **Construction:** a constructor change without its registration, lifetime, architecture test, or worker scope.
- **Exceptions:** a changed marker, category, or retained inner exception; raw exception detail in a response.
- **Async:** `.Result`, `.Wait()`, an unawaited task, fire-and-forget work, a cancellation turned into a fault, a lost token, or work that
  continues after cancellation.
- **Data:** an ownership or partition value that is dropped, defaulted, or taken from the request body; a query that became broader.
- **Queue:** a stale pop receipt, a changed storage, delete, and enqueue order, a changed attempt count, or a new duplicate or loss window.
- **Transport:** a changed serialized name, nullability, status, or projection that a consumer uses; a provider type above its Broker, or a
  provider exception above the Foundation that calls it.
- **Telemetry:** a changed Activity source, name, or parent; customer content, URLs, credentials, or provider responses in a tag or log.
- **Performance:** a storage or provider call per item, repeated serialization, a broad scan, or blocking work on a hot path.

## Accept as Proof

Architecture reflection for constructor direction, a real container for registration, transport tests for serialized shape, controlled
tokens for cancellation, an operation list for queue order, and exact exception assertions for classification. A direct-layer double proves
only what the real service under test owns.

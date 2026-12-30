# Behavior-Preserving .NET Refactors

Use this for structural changes in `sites/api.arolariu.ro`, after the current behavior is characterized.

## What Must Not Change

- Public methods, interfaces, DTO shape, and serialized field names.
- Aggregate invariants, and ownership and partition values.
- Exception types, markers, the inner exception each classifier keeps, and the HTTP result.
- Call order, partial-success behavior, queue sequence, and worker scope.
- Caller cancellation, the two cancellations that services own, and token forwarding.
- Activity source, name, kind, parent, tags, metrics, and generated log events.
- Constructor shape, domain dependency count, registration, and lifetime.
- XML documentation for parameters, nullability, cancellation, and failures.

A passing happy-path test does not cover the rest of this list. Add only the characterization the move needs.

## Rules with Another Owner

- The exception that each classifier keeps, and the two owned cancellations:
  [exception catalog](../../backend-vertical-slice/references/exception-telemetry-catalog.md).
- The service graph, what each layer owns, and the queue contract: [RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md).
- Spans, tags, event IDs, and privacy: [RFC 2002](../../../../docs/rfc/2002-opentelemetry-backend-observability.md).
- Constructors, registration, lifetimes, and worker scope:
  [layer decision table](../../backend-vertical-slice/references/layer-decision-table.md).

Moving behavior to another layer preserves it only when an approved refactor restores the established owner and the exceptions, telemetry,
cancellation, and calls stay the same. A new integration, bounded context, auth behavior, stored shape, or endpoint contract is not a
refactor.

## Constructors and Registration

- Change the interface, constructor, registration, lifetime, consumers, and architecture expectation together, and only when the approved
  refactor changes that graph.
- Keep `ArgumentNullException.ThrowIfNull` and the logger setup. Do not turn a validating constructor into a primary constructor to shorten
  it.
- Add a real container test when registration, implementation, or lifetime changes. Architecture reflection cannot prove it.

## Partial Classes

The Invoices code splits one type across files: operations in `*.cs`, TryCatch and classification in `*.Exceptions.cs`, validation in
`*.Validations.cs`, and endpoints in `InvoiceEndpoints.{Handlers,Mappings,Metadata,Internals}.cs`. Some Brokers split by provider concern.

Use an existing partial before adding a type. When declarations move, keep:

- the namespace, accessibility, `sealed` modifier, and interfaces;
- one place for the constructor and fields;
- each method's wrapper, `TryCatchAsync` or `TryCatchAnalysisAsync`;
- the generated logging declaration, the Activity owner, and the XML documentation, moved with its declaration.

Splitting a file must not extract a layer or expose a private helper. Do not use `<inheritdoc/>` when it would drop text that exists only on
the implementation.

## Mapping Code

Preserve accepted requests, normalization, nullability, enum representation, the exact serialized keys, and the absence of internal fields.
`InvoiceResponseTransportContractTests` characterizes the response. Do not replace its explicit field assertions with a broad snapshot.

## Undo in Whole Units

Reverse only your own edits, never with a reset. Keep each of these together: constructor, registration, and architecture expectation; an
extracted queue helper with its token source and cleanup; a moved mapper with every consumer. A changed exception chain, cancellation
result, trace, queue order, serialized shape, or resolved service means the step was not behavior-preserving.

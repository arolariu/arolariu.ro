# API Reference Catalog

Architecture edge cases and reasons behind `.github/instructions/backend.instructions.md`. Paths are relative to `sites/api.arolariu.ro`.
Open the named file before you copy its pattern.

Look these up in their owner:

| Topic                                                                   | Owner                                                                                               |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Bounded contexts, folder layout, dependency direction                   | [RFC 2001](../../../docs/rfc/2001-domain-driven-design-architecture.md)                             |
| Service graph, layer rules, durable analysis, exception-to-HTTP mapping | [RFC 2003](../../../docs/rfc/2003-the-standard-implementation.md)                                   |
| Spans, tags, metrics, event IDs, telemetry privacy                      | [RFC 2002](../../../docs/rfc/2002-opentelemetry-backend-observability.md)                           |
| Endpoint protocol                                                       | [`minimal-apis.md`](./minimal-apis.md)                                                              |
| Nullability, async code, and the `switch` classifier                    | [`csharp.md`](./csharp.md)                                                                          |
| Choosing a layer, exception families, workflow edge cases               | The resources of the [`backend-vertical-slice`](../../skills/backend-vertical-slice/SKILL.md) skill |

## Tests enforce the service graph

The graph in RFC 2003 is checked by reflection. A new constructor parameter fails this test until the graph is approved and updated:

```csharp
// tests/arolariu.Backend.Domain.Tests/Invoices/Architecture/InvoiceStandardLayeringArchitectureTests.cs
AssertConstructorDependencies(
  typeof(InvoiceProcessingService),
  typeof(IInvoiceOrchestrationService),
  typeof(IMerchantOrchestrationService),
  typeof(IAnalysisOrchestrationService),
  typeof(ILoggerFactory));
```

When an approved change alters the graph, update this test, `InvoiceUnifiedLayeringArchitectureTests`, the table in RFC 2003, and the
registration together.

## Core.Auth is not a template

Core.Auth has no Management, Processing, Orchestration, or Foundation layer (RFC 2001 §2.1). Framework routes come from `MapIdentityApi`,
and the custom logout route uses ASP.NET Core Identity directly.

- Do not add layers to it for symmetry.
- Do not cite it as a reason to skip Management in Invoices.
- Every change to its behavior needs approval, whatever the layer.

## Queue messages are validated when they are built

`QueueAnalysisMessage` checks itself in its constructor. The queue Broker and the deserializer cannot produce an invalid message, so later
layers do not repeat the checks:

```csharp
// src/Invoices/Brokers/QueueBroker/QueueAnalysisMessage.cs
if (attemptNumber is < 1 or > 3)
{
  throw new ArgumentOutOfRangeException(
    nameof(attemptNumber),
    attemptNumber,
    "Analysis attempt number must be in the inclusive range 1 to 3.");
}
```

A payload that fails these checks becomes a malformed receipt. When you add a field, decide what an older message without it means, because
the queue can still hold messages from the previous version.

## Provider failures stop at the Foundation

A Foundation turns an SDK exception into its own exception family. The test replaces only the direct Broker, with strict behavior, and
asserts the exact outer type:

```csharp
// tests/arolariu.Backend.Domain.Tests/Invoices/Services/Foundation/AnalysisQueueFoundationServiceTests.cs
var broker = new Mock<IQueueBroker>(MockBehavior.Strict);
broker
  .Setup(candidate => candidate.DequeueMessageAsync(
    TimeSpan.FromMinutes(2),
    It.IsAny<CancellationToken>()))
  .ThrowsAsync(new RequestFailedException(503, "unavailable"));
var service = new AnalysisQueueFoundationService(broker.Object, NullLoggerFactory.Instance);

await Assert.ThrowsExactlyAsync<AnalysisFoundationDependencyException>(
  () => service.DequeueAsync(TimeSpan.FromMinutes(2), CancellationToken.None))
  .ConfigureAwait(false);
```

## Partial analysis failures are not exceptions

`AnalysisOrchestrationService` does not throw when one capability fails. It returns the changed aggregate together with the options that
failed or were blocked. Processing decides what to save and what to retry. Do not turn a partial failure into an exception, because that
would discard the results that worked.

## Partition and ownership values travel unchanged

The Broker selects the partition, but the value comes from the endpoint:

- `Guid? userIdentifier` separates a read in one user's partition from a deliberate read across partitions. Never drop it, and never replace
  it with a default in between.
- A read across partitions costs more and has no owner. The caller that asks for one must check access to the result.

## Registration

Register a type once, in its layer's group in the module of the context that owns it:

```csharp
// src/Invoices/Modules/WebApplicationBuilderExtensions.cs
// Foundation services:
services.AddScoped<IInvoiceStorageFoundationService, InvoiceStorageFoundationService>();
```

Brokers and services are scoped. The worker is a singleton, so it opens a scope for each poll. The category catalogs are immutable resources
that are loaded once. They are not a Broker and need no registration.

## Corrections

| Mistake                                                    | Why it fails                                                | Do this instead                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| An endpoint injects a Foundation, Orchestration, or Broker | It skips the classification and the workflow rules above it | Inject `IInvoiceManagementService`, and extend it if a use case is missing |
| A Foundation calls another Foundation                      | RFC 2001 §2.3 forbids sideways calls                        | Compose both in an Orchestration                                           |
| A service is registered as a singleton "to be safe"        | It would hold scoped Brokers for the life of the process    | Use the lifetime of its siblings                                           |
| A pass-through layer drops the user or partition value     | A read for one owner silently becomes a read for everyone   | Pass the value through unchanged                                           |
| A poison queue, a workflow table, or a save retry is added | RFC 2003 leaves these out on purpose                        | Propose an architecture change first                                       |

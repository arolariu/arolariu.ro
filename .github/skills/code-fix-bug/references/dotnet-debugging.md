# .NET Bug Diagnosis

Use this after a .NET symptom has been reproduced. It helps you find the first boundary that breaks. Paths are relative to
`sites/api.arolariu.ro/`.

## Symptoms

| Symptom                                            | Inspect first                                                                               | Decisive evidence                                                    | Wrong turn                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Wrong exception type or HTTP status                | The invoked service's `*.Exceptions.cs`, then the direct dependency's exception             | The injected failure, the full inner chain, and the resulting status | Patching only the endpoint, or broadening the assertion              |
| Cancellation becomes a domain or HTTP fault        | Catch order at the earliest TryCatch, retry loop, and token owner                           | A controlled token leaves unchanged and nothing runs after it        | Treating it as a dependency failure, or raising the timeout          |
| Service cannot be resolved                         | Constructor, registration module, lifetime, and worker scope                                | Resolution from a real container at the affected scope               | A duplicate registration, or injecting a lower layer into an adapter |
| Wrong or missing response field                    | DTO `From*` and `To*` methods, `src/Invoices/Serialization/`, and `QueueAnalysisMessage.cs` | A fixed aggregate or request maps to the exact JSON                  | Returning domain types, or changing the frontend expectation         |
| Provider exception appears above its Foundation    | Broker mapping, then the Foundation classifier                                              | An SDK fixture reaches a provider-neutral result                     | Mocking the Broker and calling provider behavior fixed               |
| Queue work duplicates, disappears, or overlaps     | Pop receipt, renewal, delete and enqueue order, and attempt number                          | An explicit operation list                                           | Sleeps, or using the dequeue count as the attempt                    |
| Request or worker hangs                            | First `.Result`, `.Wait()`, forgotten await, or cleanup task                                | Every task is awaited or canceled                                    | Wrapping the blocking call in `Task.Run`                             |
| No span, no parent, or a new trace for queued work | Activity source registration, `nameof`, and the stored trace parent                         | An Activity listener sees the name, source, and parent               | A second tracing mechanism                                           |
| Test passes but runtime fails                      | Registration, serializer, middleware, or hosted scope                                       | The same behavior through the boundary that fails                    | More unit mocks                                                      |
| Test passes alone but fails with its project       | Shared static telemetry, fixtures, and other users of the changed contract                  | The first project-level failure                                      | Test ordering or retries                                             |

The rules behind these rows have one owner each:

- the exception that each classifier keeps, and the two owned cancellations:
  [exception catalog](../../backend-vertical-slice/references/exception-telemetry-catalog.md);
- the service graph, the queue contract, cancellation, and the HTTP mapping:
  [RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md);
- spans, trace context, and telemetry privacy: [RFC 2002](../../../../docs/rfc/2002-opentelemetry-backend-observability.md);
- constructors, registration, and lifetimes: [layer decision table](../../backend-vertical-slice/references/layer-decision-table.md).

## Trace a Classification Failure

1. Find out whether the method uses `TryCatchAsync` or `TryCatchAnalysisAsync`.
2. Record the exact exception object the direct dependency throws.
3. Follow it one layer at a time, comparing type and reference identity with the catalog. Stop at the first layer that differs.
4. If HTTP is affected, pass the real chain to `ExceptionToHttpResultMapper`.

Correct that layer's classifier only. Do not infer the category from the outermost name.

## Separate the Transport Boundaries

A wrong response can come from four different contracts:

| Boundary                | Owner                                                              | Evidence                                                                                             |
| ----------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Request body to domain  | Request DTOs, such as `CreateInvoiceRequestDto.ToInvoice`          | Accepted fields, identifiers, metadata normalization, and invalid input                              |
| Endpoint to application | `InvoiceEndpoints.Handlers.cs`                                     | Caller identity, token or write budget, and Management arguments                                     |
| Domain to response body | `*ResponseDto.From*`                                               | Public fields, nullability, numeric category IDs, other enums as strings, and absent internal fields |
| Exception to HTTP       | `ExceptionToHttpResultMapper` and the endpoint cancellation branch | Status, type, safe detail, and timeout versus disconnect                                             |

A DTO test cannot prove which token the endpoint uses, and an endpoint double cannot prove provider serialization. If the correction changes
a contract the website uses, stop and ask.

## Find the Broker Defect

Use the real Broker with an SDK or transport double for wire, receipt, and provider-exception defects. Live examples are
`AzureStorageBrokerTests`, `DocumentMappingTests`, `DocumentIntelligenceRecordContractTests`,
`CosmosDatabaseBrokerExceptionTranslationTests` (in `InvoiceNoSqlBrokerExceptionTranslationTests.cs`), and
`MerchantNoSqlBrokerExceptionTranslationTests`. Do not add retries or domain decisions to a Broker as a local fix.

## Prove the Fix

Run the same input against the real owner with and without the correction:

- **Classification:** the same injected failure gives the wrong chain without it and the intended chain with it.
- **Cancellation:** the same controlled token is wrapped, or followed by another call, only without it.
- **Registration:** the same service collection fails to resolve, or resolves with the wrong lifetime, only without it.
- **Transport:** the same request or provider record fails the exact field or status assertion only without it.
- **Queue:** the same task order shows the stale receipt, wrong sequence, duplicate, or loss only without it.

The [MSTest guidance](../../code-unit-test/references/dotnet-mstest.md) lists a live test for each boundary.

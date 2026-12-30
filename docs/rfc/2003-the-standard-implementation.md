# RFC 2003: The Standard Implementation in arolariu.ro Backend

- **Status**: Implemented
- **Date**: 2025-01-26
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru Olariu
- **Related Components**: `sites/api.arolariu.ro/src/Invoices`, `sites/api.arolariu.ro/src/Common`, `sites/api.arolariu.ro/tests`
- **Related RFCs**: [RFC 2001](./2001-domain-driven-design-architecture.md) (bounded contexts),
  [RFC 2002](./2002-opentelemetry-backend-observability.md) (telemetry), [RFC 2004](./2004-comprehensive-xml-documentation-standard.md) (XML
  documentation)

## Summary

The Invoices bounded context implements [The Standard](https://github.com/hassanhabib/The-Standard) as a closed chain of services. Endpoints
and the analysis worker enter through one Management service, and every layer calls only the layer below it. Azure Queue Storage carries
analysis work that must outlive a request. Cosmos DB stores only invoices and merchants.

This RFC owns the dependency graph, the durable analysis contract, the product update rules, and the exception-to-HTTP mapping. Source and
architecture tests are authoritative. When they differ from this text, correct the text.

## Context

[RFC 2001](./2001-domain-driven-design-architecture.md) sets the layer order. Invoices has to fit three kinds of work into it:

- synchronous reads and writes of invoices and merchants;
- calls to document-extraction and generative providers, which are slow and can fail in part;
- background analysis that must survive the end of a request and a process restart.

None of this may leak endpoint, storage, or provider concerns into another layer. Every service must also stay small enough to test with its
direct dependencies replaced.

## Decision

### Dependency graph

| Layer         | Implementation                     | Direct domain dependencies                                                                       | Responsibility                                                                         |
| ------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Management    | `InvoiceManagementService`         | `IInvoiceProcessingService`                                                                      | The one façade for endpoints and the worker                                            |
| Processing    | `InvoiceProcessingService`         | `IInvoiceOrchestrationService`, `IMerchantOrchestrationService`, `IAnalysisOrchestrationService` | Product, scan, and metadata changes; analysis order, persistence, retries, and renewal |
| Orchestration | `InvoiceOrchestrationService`      | `IInvoiceStorageFoundationService`                                                               | Invoice and scan lifecycle                                                             |
| Orchestration | `MerchantOrchestrationService`     | `IMerchantStorageFoundationService`                                                              | Merchant persistence and lookup                                                        |
| Orchestration | `AnalysisOrchestrationService`     | `IAnalysisFoundationService`, `IAnalysisQueueFoundationService`                                  | Capability order, safe parallelism, and failure tracking                               |
| Foundation    | `InvoiceStorageFoundationService`  | `IDatabaseBroker`                                                                                | Invoice validation and persistence                                                     |
| Foundation    | `MerchantStorageFoundationService` | `IDatabaseBroker`                                                                                | Merchant validation and persistence                                                    |
| Foundation    | `AnalysisFoundationService`        | `IDocumentIntelligenceBroker`, `IGenerativeAnalysisBroker`                                       | Receipt extraction and typed generation, with bounded retries                          |
| Foundation    | `AnalysisQueueFoundationService`   | `IQueueBroker`                                                                                   | Queue input validation and failure classification                                      |

The graph is closed. A service takes no domain dependency that is missing from this table. Loggers, telemetry, options, and framework
services do not count.

The root [AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md) limits the number of direct domain collaborators. When a
service would exceed the limit, move the coordination to a higher layer. Do not hide a dependency behind a service locator, an options
object, or a generic façade.

### What each layer owns

| Layer              | Owns                                                                          | Never                                                                  |
| ------------------ | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Endpoint or worker | Binding, caller context, DTO mapping, cancellation, and results               | Calls anything except Management                                       |
| Management         | The application boundary for every adapter                                    | Calls an Orchestration, a Foundation, or a Broker                      |
| Processing         | Computation, workflow and persistence order, and retry policy                 | Calls a Foundation or a Broker                                         |
| Orchestration      | Composition of its approved Foundations                                       | Calls another Orchestration; picks an HTTP result or a provider client |
| Foundation         | Input validation, capability policy, and classification of Broker failures    | Calls another Foundation                                               |
| Broker             | Provider calls, client, container and partition selection, and record mapping | Holds workflow, application retries, or logic that spans capabilities  |

### Brokers

**Database.** `CosmosDatabaseBroker` implements `IDatabaseBroker`. All reads and writes use the Cosmos SDK, not EF Core.

| Container   | Partition key            | Operations                                 |
| ----------- | ------------------------ | ------------------------------------------ |
| `invoices`  | Invoice `UserIdentifier` | Create, read, replace, and mark as deleted |
| `merchants` | `ParentCompanyId`        | Create, read, and replace                  |

A deleted invoice stays in the container. Lists omit it, and a direct read returns 423.

**Queue.** `AzureStorageQueueBroker` implements `IQueueBroker` on the `invoice-analysis` queue. It enqueues a message, receives at most one
message with a visibility timeout from the caller, renews visibility, and deletes by message ID and pop receipt. It never creates the queue.
Bicep, Aspire, or selfhost provisions it.

**Document extraction.** `AzureDocumentIntelligenceBroker` implements `IDocumentIntelligenceBroker`. It sends a scan URI to the
`prebuilt-receipt` model and maps the answer to a provider-neutral record.

**Generative analysis.** `AzureFoundryBroker` implements `IGenerativeAnalysisBroker` on `Microsoft.Extensions.AI.IChatClient`. It requests
typed JSON Schema responses. It holds no retry policy and never logs a prompt or a response. The chat client's OpenTelemetry option
`EnableSensitiveData` stays off for the same reason.

A Broker translates provider errors when its contract says so. `IQueueBroker` lets a `RequestFailedException` reach the queue Foundation,
which classifies it. No provider exception passes above a Foundation.

### Endpoints and the worker

Invoice and merchant handlers inject only `IInvoiceManagementService`. They own route and claim validation, request budgets, DTO mapping,
and HTTP results.

Map a request DTO in the endpoint before you call Management. `UpdateProductRequestDto`, `InvoiceAnalysisRequestDto`, and
`MerchantAnalysisRequestDto` are exceptions: Processing maps them, because it needs the stored product or resolves the analysis options.

`AnalysisWorker` is a hosted service. Each poll creates a new async scope and resolves only Management inside it. The worker must not
capture a scoped service in its constructor or keep one between polls. It handles at most one message per poll and waits five seconds when
the queue is empty. A failed poll is logged, and the worker continues.

Some handlers make more than one Management call. Put new sequencing behind Management instead.

### Merchant access

A merchant is shared by the invoices that reference it.

- A caller can read a merchant only while one of their own invoices references it.
- Only the user who created a merchant can change or analyze it, and the same reference is required.

### Category and product updates

The API README owns
[category IDs and the meaning of `null` and `-1`](https://github.com/arolariu/arolariu.ro/blob/main/sites/api.arolariu.ro/README.md#category-catalogs).
A category edit changes the stored record directly. It does not start an analysis.

Products have no stable identifier, so an update or a delete selects a line by its name, ignoring case:

- `UpdateProduct` needs exactly one match. No match returns 404, and several matches return 400. A valid update writes the invoice once.
- `DeleteProduct` removes the first match. This is an accepted limit: when names repeat, the caller cannot choose the line. A stable product
  identifier would be a separate change.

### Durable analysis

#### Accept a request

1. The endpoint calls Management, which delegates to Processing.
2. Processing checks that the target exists and that the caller may analyze it, resolves the requested options, and builds a
   `QueueAnalysisMessage`.
3. Analysis Orchestration and the queue Foundation publish the message.
4. The endpoint returns 202 with the Azure Queue message ID as the body.

`QueueAnalysisMessage` carries:

- `CorrelationId`, which identifies the logical work across retries;
- `TargetType`, `TargetId`, and `RequestedBy`;
- `TargetPartitionIdentifier`, which merchant targets require;
- `InvoiceOptions` or `MerchantOptions`, but never both;
- `TraceParent`, the W3C trace context of the request;
- `AttemptNumber`, from one to three.

The constructor rejects a missing, malformed, or contradictory value, so an invalid message cannot be built or read back.

A received message comes with a receipt: the provider's message ID, the pop receipt, the dequeue count, and the next visible time. Every
renewal returns a new pop receipt. Use the latest one for the next renewal and for the delete.

#### Process a message

1. Receive one message and hide it for two minutes.
2. Load the target. A merchant message is dropped when the requester no longer owns the merchant.
3. Run the capabilities, and renew visibility every 30 seconds while they run. A failed renewal cancels the run, because the process no
   longer owns the message.
4. Take the changed aggregate and the options that failed or were blocked by a failed prerequisite.
5. Save the aggregate.
6. Delete the message.
7. If options remain and this was not attempt three, publish a replacement message with only those options and the next attempt number. It
   keeps the correlation, target, requester, partition, and trace context.

Keep this order. These rules follow from it:

- A failed save is logged, and the remaining steps still run. If the save would have stored a prerequisite, the replacement can stay blocked
  until attempt three.
- Deleting before publishing avoids duplicate replacements. If publishing then fails, that retry is lost and the failure is reported.
- Retries use new messages because the Azure dequeue count restarts with each message. `AttemptNumber` counts the logical attempts.
- After attempt three, the remaining failures are logged and dropped.
- Work that throws before the delete becomes visible again after the timeout.
- A malformed payload stays in the queue for four deliveries and is deleted on the fifth. Its content is never logged.

#### Capabilities

Receipt extraction reads the scans. Every other capability is a typed generative request.

| Capability             | Needs                                         |
| ---------------------- | --------------------------------------------- |
| Allergen assessment    | Product categories                            |
| Invoice classification | Receipt extraction and product categories     |
| Recipe generation      | Product categories and an allergen assessment |

A public request must select a capability together with what it needs. A replacement message may leave the prerequisites out, because the
earlier attempt already stored them on the aggregate.

Classification runs only for targets without a category. The provider picks an ID from the matching catalog or abstains, and the API rejects
an ID or a correlation token that it did not offer.

Foundation methods return plain values such as `ReceiptExtraction`, dictionaries, and strings. Analysis Orchestration applies them to the
aggregate.

### Exceptions and cancellation

Every service wraps its work in a TryCatch partial that follows the same steps:

1. Rethrow cancellation from the caller or the host before anything else.
2. Classify only failures of the direct dependency.
3. Wrap the failure in this layer's exception type, and keep its cause as the inner exception. The
   [exception catalog](https://github.com/arolariu/arolariu.ro/blob/main/.github/skills/backend-vertical-slice/references/exception-telemetry-catalog.md#which-inner-exception-survives)
   lists what each layer keeps.
4. Log and tag it without payload data.

Two services translate a cancellation that they own. `AnalysisFoundationService` reports a provider timeout as a dependency failure.
`InvoiceProcessingService` reports a failed visibility renewal as a dependency failure, not as the cancellation it caused.

Reads observe the request's abort token. Writes use `RequestCancellation.ForWrite`, which links host shutdown and a time budget but ignores
a client disconnect, so that a disconnect cannot leave a write half finished.

### Exception to HTTP mapping

Domain exceptions implement marker interfaces from `arolariu.Backend.Common.Exceptions`. `ExceptionToHttpResultMapper` walks the inner
exceptions and maps the innermost one that has a marker:

| Marker interface or type         | HTTP status    | Problem type                          |
| -------------------------------- | -------------- | ------------------------------------- |
| `IUnauthorizedException`         | 401            | `ProblemTypeUris.Unauthorized`        |
| `IForbiddenException`            | 403            | `ProblemTypeUris.Forbidden`           |
| `INotFoundException`             | 404            | `ProblemTypeUris.NotFound`            |
| `IAlreadyExistsException`        | 409            | `ProblemTypeUris.Conflict`            |
| `ILockedException`               | 423            | `ProblemTypeUris.Locked`              |
| `IRateLimitedException`          | 429            | `ProblemTypeUris.RateLimited`         |
| `ITimeoutException`              | 504            | `ProblemTypeUris.Timeout`             |
| `BadHttpRequestException`        | Its own status | `ProblemTypeUris.Validation`          |
| `IValidationException`           | 400            | `ProblemTypeUris.Validation`          |
| `IDependencyValidationException` | 400            | `ProblemTypeUris.Validation`          |
| `IDependencyException`           | 503            | `ProblemTypeUris.ServiceUnavailable`  |
| `IServiceException` or unmarked  | 500            | `ProblemTypeUris.InternalServerError` |

When an exception has several markers, the first matching row wins.

- Responses are RFC 7807 `ProblemDetails` with a `traceId`, never with a stack trace or an exception type. Rate-limited responses add
  `retryAfterSeconds`.
- Statuses 401, 403, 500, 503, and 504 use fixed text. The other statuses return the exception message, so write those messages for the
  caller.
- Handlers catch cancellation before the mapper. A request timeout returns 504, and so does an exhausted time budget or a host shutdown
  during a write. A client disconnect returns 499.
- `ExceptionMappingHandler` applies the same mapping to exceptions that escape a handler or happen before one runs.
- Core and Core.Auth return their results directly.

## Consequences

- HTTP requests and background work share one boundary, so both follow the same rules.
- Writes replace the whole document without a revision check. When two writes overlap, the last one wins, including over an edit made while
  an analysis runs.
- A message can be processed more than once, because the save happens before the delete. Capabilities must tolerate a repeated run.
- The queue carries the workflow state. There is nothing to migrate or clean up in the database, but there is also no analysis history to
  query.
- A small feature can touch every layer.

## Alternatives considered

The design leaves these out on purpose. Adding one is an architecture change.

- **A workflow-state store.** Visibility and `AttemptNumber` already carry the state.
- **A poison queue.** Exhausted and malformed messages are logged and deleted instead.
- **Persistence retries.** A failed save is logged, and the queue policy continues.
- **Result and patch wrappers around capability output.** An earlier version used them. Plain values replaced them, and a test keeps them
  out.

## Working with it

### Add or change an endpoint

Routes live under `/rest/v1`. The `InvoiceEndpoints` class is split by role:

| File                            | Change it for                                                    |
| ------------------------------- | ---------------------------------------------------------------- |
| `InvoiceEndpoints.Mappings.cs`  | Verb, path, authorization, rate limit, timeout, and status codes |
| `InvoiceEndpoints.Metadata.cs`  | Handler signature, binding attributes, and Swagger text          |
| `InvoiceEndpoints.Handlers.cs`  | Management calls, response mapping, and results                  |
| `InvoiceEndpoints.Internals.cs` | Shared cancellation and claim helpers                            |

`Mappings.cs` and `Metadata.cs` both declare status codes. Keep them equal to what the handler and the mapper can return.

### Add a service or a Broker

1. Check that no existing contract can be extended.
2. Create the interface and the implementation. A service also gets an `.Exceptions.cs` partial, and a `.Validations.cs` partial when it
   validates input.
3. Register the type once, in its layer's group in `src/Invoices/Modules/WebApplicationBuilderExtensions.cs`. Brokers and services are
   scoped.
4. Update the [dependency graph](#dependency-graph) and the architecture tests in the same change.

### Change the analysis

Keep the message order and the replacement rules above. A new capability needs an option on the request and on the message, a Foundation
method that returns a plain value, a place in Analysis Orchestration's order, and a prerequisite check when it depends on another
capability.

### Local data

Aspire seeds invoices, merchants, and scans before the API starts. The
[local infrastructure guide](https://github.com/arolariu/arolariu.ro/blob/main/infra/Local/readme.md#persistent-data-and-explicit-reset)
explains what persists and how to reset it. The seeding tool refuses a target that is not local and is excluded from deployment. No
production path creates seed data.

### Testing

| Boundary                       | Evidence                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Graph and adapter entry points | `InvoiceStandardLayeringArchitectureTests`, `InvoiceUnifiedLayeringArchitectureTests`                  |
| Queue order, retries, renewal  | `InvoiceProcessingServiceCurrentArchitectureTests`, `AnalysisWorkerTests`                              |
| Message contract and transport | `AnalysisQueueContractTests`, `AzureStorageBrokerTests`                                                |
| HTTP mapping                   | `ExceptionToHttpResultMapperTests`, `ExceptionHandlerPipelineTests`, `InvoiceEndpointsStatusCodeTests` |
| Cancellation and timeouts      | `EndpointCancellationTests`, `RequestTimeoutBehaviourTests`                                            |
| Category and product updates   | `InvoiceCategoryHttpBindingTests`                                                                      |

- Replace only the direct dependency of the service under test. Do not replace the owner of the behavior and claim that the boundary works.
- Constructor tests prove the direction of dependencies. Resolving a service from a real container proves the registration and its lifetime.
  You need both when you change a registration.
- Assert the exact exception type and its retained inner exception.
- For cancellation, also assert that no later dependency call happens.
- HTTP tests call a handler directly or host the endpoints in a test-built `WebApplication` with `TestServer`. They do not use
  `WebApplicationFactory<Program>`, because the production `Program` loads its configuration from the exp service at startup and registers
  Cosmos DB, SQL Server, and Azure Monitor.

## References

- [`src/Invoices`](https://github.com/arolariu/arolariu.ro/tree/main/sites/api.arolariu.ro/src/Invoices)
- [`src/Common/Http`](https://github.com/arolariu/arolariu.ro/tree/main/sites/api.arolariu.ro/src/Common/Http)
- [Architecture tests](https://github.com/arolariu/arolariu.ro/tree/main/sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/Invoices/Architecture)
- [The Standard by Hassan Habib](https://github.com/hassanhabib/The-Standard)
- [RFC 7807: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc7807)

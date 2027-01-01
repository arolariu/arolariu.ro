# RFC 2003: The Standard Implementation in arolariu.ro Backend

- **Status**: Implemented
- **Date**: 2025-01-26
- **Authors**: Alexandru Olariu
- **Related Components**: `sites/api.arolariu.ro/src/Invoices`, `sites/api.arolariu.ro/src/Common`, `sites/api.arolariu.ro/tests`
- **References**: [The Standard by Hassan Habib](https://github.com/hassanhabib/The-Standard)

---

## Abstract

This RFC documents the current implementation of The Standard in the arolariu.ro .NET 10 backend. The Invoices bounded context uses
flow-forward dependencies, provider-neutral contracts, layer-local exception classification, and the Florance Pattern. HTTP endpoints and
the analysis worker share one Management boundary. Azure Storage Queue supplies durable analysis delivery, while Cosmos DB remains
responsible only for invoice and merchant persistence.

---

## Documentation accuracy note

Source code under `sites/api.arolariu.ro/src/Invoices` is authoritative. When this RFC and the implementation differ, update this RFC from
the implemented dependency graph rather than changing code to match an obsolete example.

---

## Table of contents

1. [Problem statement](#problem-statement)
2. [Implemented service hierarchy](#implemented-service-hierarchy)
3. [Exact dependency graph](#exact-dependency-graph)
4. [Brokers](#brokers)
5. [Foundation services](#foundation-services)
6. [Orchestration services](#orchestration-services)
7. [Processing services](#processing-services)
8. [Management service](#management-service)
9. [Exposers and worker adapters](#exposers-and-worker-adapters)
10. [Durable analysis contract](#durable-analysis-contract)
11. [Accepted product identity limitation](#accepted-product-identity-limitation)
12. [Validation and exception classification](#validation-and-exception-classification)
13. [Testing approach](#testing-approach)
14. [Exception to HTTP mapping](#exception-to-http-mapping)

---

## Problem statement

The invoice domain requires synchronous CRUD, external analysis capabilities, and recoverable background execution without allowing
endpoint, persistence, or provider concerns to cross layer boundaries. The implementation therefore targets:

1. One application-facing service for every invoice endpoint and worker operation.
2. Flow-forward calls with no sideways Foundation or Orchestration dependencies.
3. One Processing service coordinating CRUD, persistence, and analysis computation.
4. Explicit capability ownership at Foundation and Broker boundaries.
5. Azure Queue delivery that survives request completion and process restarts.
6. Small, testable constructor dependency sets.

---

## Implemented service hierarchy

```mermaid
flowchart TB
  Adapters[Endpoints / AnalysisWorker]
  Management[InvoiceManagementService]
  Processing[InvoiceProcessingService]
  InvoiceOrch[InvoiceOrchestrationService]
  MerchantOrch[MerchantOrchestrationService]
  AnalysisOrch[AnalysisOrchestrationService]
  InvoiceFoundation[InvoiceStorageFoundationService]
  MerchantFoundation[MerchantStorageFoundationService]
  AnalysisFoundation[AnalysisFoundationService]
  QueueFoundation[AnalysisQueueFoundationService]
  DatabaseBroker[IDatabaseBroker]
  GenerativeBroker[IGenerativeAnalysisBroker]
  DocumentBroker[IDocumentIntelligenceBroker]
  QueueBroker[IQueueBroker]

  Adapters --> Management
  Management --> Processing
  Processing --> InvoiceOrch
  Processing --> MerchantOrch
  Processing --> AnalysisOrch
  InvoiceOrch --> InvoiceFoundation
  MerchantOrch --> MerchantFoundation
  AnalysisOrch --> QueueFoundation
  AnalysisOrch --> AnalysisFoundation
  InvoiceFoundation --> DatabaseBroker
  MerchantFoundation --> DatabaseBroker
  AnalysisFoundation --> GenerativeBroker
  AnalysisFoundation --> DocumentBroker
  QueueFoundation --> QueueBroker
```

The required direction is:

```text
Endpoint / Worker
  -> InvoiceManagementService
    -> InvoiceProcessingService
      -> approved Orchestrations
        -> capability Foundations
          -> Brokers
```

Management delegates to one Processing service and never calls an Orchestration, Foundation, or Broker directly.

---

## Exact dependency graph

Logging, telemetry, options, and framework services are supporting dependencies and do not alter the domain dependency counts below.

| Layer         | Implementation                     | Direct domain dependencies                                                                       | Count |
| ------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------ | ----: |
| Management    | `InvoiceManagementService`         | `IInvoiceProcessingService`                                                                      |     1 |
| Processing    | `InvoiceProcessingService`         | `IInvoiceOrchestrationService`, `IMerchantOrchestrationService`, `IAnalysisOrchestrationService` |     3 |
| Orchestration | `InvoiceOrchestrationService`      | `IInvoiceStorageFoundationService`                                                               |     1 |
| Orchestration | `MerchantOrchestrationService`     | `IMerchantStorageFoundationService`                                                              |     1 |
| Orchestration | `AnalysisOrchestrationService`     | `IAnalysisFoundationService`, `IAnalysisQueueFoundationService`                                  |     2 |
| Foundation    | `InvoiceStorageFoundationService`  | `IDatabaseBroker`                                                                                |     1 |
| Foundation    | `MerchantStorageFoundationService` | `IDatabaseBroker`                                                                                |     1 |
| Foundation    | `AnalysisFoundationService`        | `IDocumentIntelligenceBroker`, `IGenerativeAnalysisBroker`                                       |     2 |
| Foundation    | `AnalysisQueueFoundationService`   | `IQueueBroker`                                                                                   |     1 |

This graph is closed: Processing calls only its listed Orchestrations, and each Orchestration and Foundation calls only its listed domain
dependencies.

---

## Brokers

Brokers are thin adapters over external systems. They perform provider calls, provider response mapping, client selection, and error
translation only where their live contract owns it. `IQueueBroker` explicitly permits a raw `RequestFailedException` at its direct
Foundation boundary; that Foundation classifies it, and the provider exception must not escape above Foundation. Brokers do not validate
domain workflows, choose capabilities, coordinate aggregates, or call services.

### Database broker

`IDatabaseBroker`, implemented by the partial `CosmosDatabaseBroker`, has two persistence regions:

| Region/container | Partition                | Operations                         |
| ---------------- | ------------------------ | ---------------------------------- |
| `invoices`       | invoice `UserIdentifier` | Invoice CRUD and soft deletion     |
| `merchants`      | `ParentCompanyId`        | Merchant create, read, and replace |

Both regions use the raw Cosmos SDK paths in `CosmosDatabaseBroker.Invoices.cs` and `CosmosDatabaseBroker.Merchants.cs`. The EF model
retained on `CosmosDatabaseBroker` is dormant and is not the runtime persistence path.

A deleted invoice stays in its container. Lists omit it, and a direct read returns 423.

### Queue broker

`IQueueBroker`, implemented by `AzureStorageQueueBroker`, owns transport through the backend queue named `invoice-analysis`. It:

- assumes the queue provisioned by Azure Bicep, Aspire bootstrap, or selfhost bootstrap already exists;
- serializes and enqueues a `QueueAnalysisMessage`;
- returns Azure Queue's `MessageId`;
- receives at most one visible message with a caller-supplied visibility timeout;
- updates the message and its pop receipt when visibility is renewed;
- deletes a message by provider message identifier and current pop receipt; and
- reports queue existence and the provider's approximate message count (nothing above the Broker calls this today).

The Broker maps received provider data into `AnalysisQueueReceipt`, which carries the application message, provider `MessageId`, current pop
receipt, dequeue count, and next-visible time.

Queue creation remains an infrastructure responsibility. The Broker, Foundation, Processing service, and worker never call provider create
APIs.

### Analysis capability brokers

| Broker contract               | Implementation responsibility                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `IDocumentIntelligenceBroker` | Calls Azure AI Document Intelligence's `prebuilt-receipt` model for a scan URI and maps the response to `DocumentIntelligenceRecord`        |
| `IGenerativeAnalysisBroker`   | `AzureFoundryBroker` uses `Microsoft.Extensions.AI.IChatClient` typed JSON Schema responses and returns provider-neutral structured results |

`AzureFoundryBroker` contains no retry or orchestration policy and does not log prompt or response content. Composition supplies its
`IChatClient` and applies Microsoft.Extensions.AI OpenTelemetry with sensitive data disabled.

---

## Foundation services

Foundations are Broker-neighboring capabilities. They validate their own inputs, apply capability-specific policy, and classify direct
Broker failures.

| Foundation                         | Direct Broker ownership                                    | Responsibility                                                                                              |
| ---------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `InvoiceStorageFoundationService`  | `IDatabaseBroker`                                          | Invoice persistence                                                                                         |
| `MerchantStorageFoundationService` | `IDatabaseBroker`                                          | Merchant create, read, and replace                                                                          |
| `AnalysisFoundationService`        | `IDocumentIntelligenceBroker`, `IGenerativeAnalysisBroker` | Independent OCR and typed generation; numeric categories use a local catalog                                |
| `AnalysisQueueFoundationService`   | `IQueueBroker`                                             | Queue input validation, provider failure classification, enqueue, receive, visibility renewal, and deletion |

No Foundation calls another Foundation.

---

## Orchestration services

Orchestration services expose domain workflows over approved Foundations:

- **Invoice Orchestration** delegates invoice and scan lifecycle operations to Invoice Storage.
- **Merchant Orchestration** delegates merchant persistence and reads to Merchant Storage.
- **Analysis Orchestration** sequences OCR, generative, and queue capabilities through Analysis Foundation and Analysis Queue Foundation.

---

## Processing services

`InvoiceProcessingService` owns:

- invoice CRUD delegation, and merchant create, read, and update delegation;
- product, scan, and metadata collection operations;
- resolution of the merchants a caller can see, from the caller's own invoices. A caller can read a merchant only while one of their own
  invoices references it, and only the user who created the merchant can change or analyze it;
- loading and persistence of analysis-derived invoice or merchant changes;
- consumption of request-resolved analysis options and `QueueAnalysisMessage` creation;
- queue receive and delete delegation;
- periodic visibility renewal while an operation executes;
- delegation of invoice and merchant workflow composition to Analysis Orchestration;
- failed-only replacement-message publication; and
- logical three-attempt discard policy.

It persists only through Invoice and Merchant Orchestration. Production uses a two-minute visibility timeout and renews visibility every 30
seconds. Persistence failures are logged without changing replacement-message policy. Processing deletes the current message before
publishing a replacement, which avoids duplicate replacements but accepts a retry-loss window if enqueue fails.

---

## Management service

`InvoiceManagementService` is the application façade and has exactly one domain dependency: Invoice Processing. Every method delegates to
that boundary.

### Queue acceptance

```text
Analyze endpoint
  -> InvoiceManagementService
    -> InvoiceProcessingService (target existence, requester visibility, merchant ownership, and queue publication)
      -> AnalysisOrchestrationService
        -> AnalysisQueueFoundationService
          -> IQueueBroker
```

Invoice Processing creates `QueueAnalysisMessage` with a correlation identifier, target type and identifier, requester, optional target
partition identifier, target-specific options, W3C trace context, and logical `AttemptNumber`. Azure Queue's returned `MessageId` is
returned directly through Processing and Management. Both invoice and merchant analysis endpoints return that string as the HTTP 202
Accepted response body.

### Manual category updates

Invoice, product, and merchant categories are nullable domain-specific numeric IDs. On an update request, an omitted or null `category`
preserves the saved value and `-1` clears it. A product PUT requires a unique case-insensitive name match and replaces the invoice once. No
match returns 404, and a duplicate name returns 400 without writing. Category writes do not call Analysis Orchestration. The
[development guide](https://github.com/arolariu/arolariu.ro/blob/main/DEVELOPMENT.md#invoice-domain-category-catalogs) describes the
category IDs and how to change a catalog.

### Worker execution and persistence

```text
AnalysisWorker
  -> InvoiceManagementService
    -> InvoiceProcessingService
       -> AnalysisOrchestrationService (receive and renewal)
       -> InvoiceOrchestrationService or MerchantOrchestrationService (read target)
       -> AnalysisOrchestrationService (mutate aggregate in memory, return failed options)
       -> InvoiceOrchestrationService or MerchantOrchestrationService (persist partial success)
       -> AnalysisOrchestrationService (delete current message, enqueue replacement when needed)
```

Analysis Orchestration returns `(Invoice, InvoiceAnalysisOptions?)` or `(Merchant, MerchantAnalysisOptions?)`. Successful capability values
are applied directly to the loaded aggregate; the optional option record contains only direct failures and dependency-blocked capabilities.
Processing then attempts to persist the aggregate, deletes the current message, and publishes a replacement with `AttemptNumber + 1` when
failures remain below attempt three. Attempt-three failures are logged and discarded. Persistence is an ordinary full-document replacement
with no revision check, so an edit saved while an analysis is running is overwritten. A merchant message whose requester does not own the
merchant is deleted without analysis. The design has no poison queue, external workflow-state store, or persistence retry.

Malformed provider payloads retain message ID, pop receipt, raw payload, and dequeue count without exposing payload content to logs.
Processing leaves deliveries one through four for visibility recovery and deletes the fifth delivery with `InvalidStructuredOutput`.

---

## Exposers and worker adapters

All invoice and merchant endpoint handlers inject `IInvoiceManagementService`. Handlers own route and claim validation, request budgets, DTO
mapping, HTTP results, and exception-to-ProblemDetails translation; they do not inject lower-layer contracts. The product-update and
analysis request DTOs are the exception to handler-side mapping: they pass through Management and are mapped in Processing.

Reads observe the request's abort token. Writes use `RequestCancellation.ForWrite`, which links host shutdown and a time budget but ignores
a client disconnect, so that a disconnect cannot leave a write half finished.

`AnalysisWorker` is a host adapter. It creates a fresh service scope for each poll and resolves only `IInvoiceManagementService`. It
processes at most one received message per iteration through `ProcessAnalysisAsync` and waits five seconds when no message is visible.

### Local development bootstrap

Aspire starts a tooling-only one-shot bootstrap before the API. On first launch it seeds a deterministic Alice/Bob/Charlie/Dmitryi scenario
(Cosmos invoice/merchant documents and Azurite scan blobs) and records completion; later launches create nothing and preserve custom data
and seed edits. The confirmed **Reset local data** dashboard command deletes local Cosmos, storage, and SQL user data and restores the
scenario. The tooling project references domain models for invariant-safe fixture construction but is not part of the Management →
Processing → Orchestration → Foundation → Broker runtime graph. It is excluded from deployment manifests and refuses non-emulator targets.

SQL, Redis, Cosmos and Azurite data, emulator schemas, indexes, and named volumes are retained between launches. No production seed path
exists.

---

## Durable analysis contract

### Message contract

`QueueAnalysisMessage` is the provider-neutral durable request. It carries:

- `CorrelationId`;
- `TargetType` (`Invoice` or `Merchant`);
- `TargetId`;
- `RequestedBy`;
- `TargetPartitionIdentifier`, required for merchant targets and null on invoice messages created by the factory;
- exactly one of `InvoiceOptions` or `MerchantOptions`;
- `TraceParent`; and
- `AttemptNumber` in the inclusive range one through three.

The constructor rejects empty required identifiers, unsupported target types, missing or malformed trace context, attempts outside that
range, merchant targets without a partition, or an invalid combination of target type and options.

### Visibility and retries

Receiving a message makes it invisible for two minutes. Analysis Processing renews visibility every 30 seconds and replaces the receipt's
pop receipt with the value returned by Azure Queue. If renewal fails, coordinated execution is cancelled because the process can no longer
safely assume exclusive visibility.

Capability failures use replacement-message retries because Azure dequeue count resets for every newly published message. The replacement
preserves correlation, target, requester, partition, and W3C trace context while carrying only failed and blocked options. The approved
ordering is persistence, delete current message, then enqueue replacement. If replacement enqueue fails after deletion, the retry is lost
and the failure surfaces through the worker boundary. A message can also run more than once, because its result is saved before it is
deleted, so a capability must tolerate a repeated run.

Custom invoice options may select dependent-only capabilities for internal replacement messages and use prerequisite values already
persisted on the aggregate. Public request DTOs retain dependency-closed validation. Queue availability is a deployment prerequisite;
per-iteration failures are logged without terminating the hosted worker.

If prerequisite enrichment succeeds in memory but aggregate persistence fails, a dependent-only replacement may reload without that
prerequisite and remain blocked until attempt three. This is an accepted consequence of log-only persistence failures and the absence of
external workflow state.

### Capability stack

Invoice analysis combines typed receipt extraction with structured generation. For uncategorized targets the provider selects from the
corresponding flat list or abstains. The API validates returned IDs and correlation tokens.

Some invoice capabilities build on others, and a public request must select them together:

| Capability             | Needs                                          |
| ---------------------- | ---------------------------------------------- |
| Allergen assessment    | Product classification                         |
| Invoice classification | Receipt extraction and product classification  |
| Recipe generation      | Product classification and allergen assessment |

Foundation capability contracts return direct values: `ReceiptExtraction`, summary tuples, category dictionaries, persisted allergen
dictionaries, recipe collections, and merchant description strings. Analysis Orchestration owns sequencing, safe parallelism, aggregate
mutation, failure tracking, and dependency blocking. The former capability-result, patch, and execution-result wrappers are not part of the
implementation.

---

## Accepted product identity limitation

Products have no stable identifier, so update and delete select a line by case-insensitive name. `UpdateProduct` requires exactly one match
and rejects a duplicate name as a validation failure. `DeleteProduct` removes the first match, so duplicate names leave the deleted line
ambiguous. This ambiguity is accepted; introducing a stable product identifier is separate follow-up work.

---

## Validation and exception classification

Each layer validates and classifies only what it owns:

| Layer           | Validation/classification focus                                           |
| --------------- | ------------------------------------------------------------------------- |
| Broker          | Provider errors and primitive provider response mapping                   |
| Foundation      | Structural/capability validation and direct Broker failures               |
| Orchestration   | Foundation composition and cross-capability contract validation           |
| Processing      | Used-data-only validation, computation, and direct Orchestration failures |
| Management      | Application-facade delegation and direct Processing failures              |
| Endpoint/Worker | Protocol or host concerns                                                 |

Every service classifies failures in its `*.Exceptions.cs` partial. The analysis, invoice storage, and merchant storage Foundations
implement validation helpers in `*.Validations.cs` partials. Invoice and Merchant Orchestration and Invoice Processing also retain empty
validation partials as approved extension points; these files add no validation logic.

Caller and host cancellation is propagated without reclassification. Two layers translate a cancellation they own: Analysis Foundation
reports a provider-side cancellation as a dependency failure wrapping a `TimeoutException`, and Processing reports a failed visibility
renewal as a dependency failure instead of the cancellation it triggered. Domain exceptions retain marker interfaces such as validation,
dependency validation, dependency, not found, conflict, locked, rate limited, unauthorized, and forbidden so the HTTP mapper can select the
correct status through nested layer wrappers.

---

## Testing approach

Tests should enforce:

- the dependency counts and ownership in the exact graph;
- endpoints and the worker resolve the invoice domain only through Management;
- no Endpoint-to-Processing, Processing-to-Foundation/Broker, Orchestration-to-Orchestration, or Foundation-to-Foundation bypass exists;
- message serialization, Azure `MessageId` acknowledgements, receive behavior, pop-receipt updates, visibility renewal, logical attempt
  serialization, and malformed-payload deletion on dequeue five;
- Processing persists successful aggregate sections before current-message deletion;
- failed-only replacements preserve trace context and increment `AttemptNumber`;
- attempt three deletes and discards without another enqueue;
- persistence failures remain log-only while queue policy continues;
- replacement enqueue failures occur after one current-message deletion;
- Analysis Orchestration returns aggregate tuples and includes blocked dependents in failed options;
- obsolete capability-result, patch, mapper, and execution-result types are absent;
- the product update endpoint makes one Management `UpdateProduct` call, which writes the invoice at most once;
- category edits are validated and the `-1` clear command is never persisted;
- replacement Broker mappings return provider-neutral contracts; and
- cancellation and exception markers survive every layer.

The suites for each boundary:

| Boundary                          | Evidence                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Graph and adapter entry points    | `InvoiceStandardLayeringArchitectureTests`, `InvoiceUnifiedLayeringArchitectureTests`                  |
| Queue order, retries, and renewal | `InvoiceProcessingServiceCurrentArchitectureTests`, `AnalysisWorkerTests`                              |
| Message contract and transport    | `AnalysisQueueContractTests`, `AzureStorageBrokerTests`                                                |
| HTTP mapping                      | `ExceptionToHttpResultMapperTests`, `ExceptionHandlerPipelineTests`, `InvoiceEndpointsStatusCodeTests` |
| Cancellation and timeouts         | `EndpointCancellationTests`, `RequestTimeoutBehaviourTests`                                            |
| Category and product updates      | `InvoiceCategoryHttpBindingTests`                                                                      |

Unit tests mock direct dependencies. Broker integrations use focused integration tests or provider test doubles. The backend domain and
application coverage target remains 85% or higher.

---

## Exception to HTTP mapping

Invoices is the only bounded context that raises domain exceptions. It classifies them using marker interfaces from
`arolariu.Backend.Common.Exceptions`; Core and Core.Auth return results directly. Endpoint handlers delegate response construction to
`ExceptionToHttpResultMapper`; `ExceptionMappingHandler` is the defense-in-depth handler for exceptions that escape before or around an
endpoint.

Cancellations are classified before the mapper: endpoints call `HandleCancellation`, returning 504 (`ProblemTypeUris.Timeout`) when the
request timeout or the write scope fired (write budget elapsed or host stopping) and 499 when the client disconnected;
`ExceptionMappingHandler` applies the request-timeout split to cancellations that escape a handler.

| Marker interface/type            |      HTTP status | Problem type                          |
| -------------------------------- | ---------------: | ------------------------------------- |
| `IUnauthorizedException`         |              401 | `ProblemTypeUris.Unauthorized`        |
| `IForbiddenException`            |              403 | `ProblemTypeUris.Forbidden`           |
| `INotFoundException`             |              404 | `ProblemTypeUris.NotFound`            |
| `IAlreadyExistsException`        |              409 | `ProblemTypeUris.Conflict`            |
| `ILockedException`               |              423 | `ProblemTypeUris.Locked`              |
| `IRateLimitedException`          |              429 | `ProblemTypeUris.RateLimited`         |
| `ITimeoutException`              |              504 | `ProblemTypeUris.Timeout`             |
| `BadHttpRequestException`        | exception status | `ProblemTypeUris.Validation`          |
| `IValidationException`           |              400 | `ProblemTypeUris.Validation`          |
| `IDependencyValidationException` |              400 | `ProblemTypeUris.Validation`          |
| `IDependencyException`           |              503 | `ProblemTypeUris.ServiceUnavailable`  |
| `IServiceException`              |              500 | `ProblemTypeUris.InternalServerError` |
| Unclassified                     |              500 | `ProblemTypeUris.InternalServerError` |

The mapper walks the inner-exception chain and chooses the innermost classifiable exception. When that exception has several markers, the
first matching row wins. ProblemDetails responses include `traceId`, omit stack traces and exception type/source details, use non-leaking
messages for 401/403/500/503/504, and add `retryAfterSeconds` for rate limits. The other statuses return the exception message, so write
those messages for the caller.

---

## References

- **The Standard Book**: <https://github.com/hassanhabib/The-Standard>
- **RFC 2001**: [Domain-Driven Design Architecture](./2001-domain-driven-design-architecture.md)
- **RFC 2002**: [OpenTelemetry Backend Observability](./2002-opentelemetry-backend-observability.md)
- **RFC 2004**: [Comprehensive XML Documentation Standard](./2004-comprehensive-xml-documentation-standard.md)

---

**Document Version**: 1.4.0 **Last Updated**: 2026-12-31 **Maintainer**: Alexandru Olariu ([@arolariu](https://github.com/arolariu))

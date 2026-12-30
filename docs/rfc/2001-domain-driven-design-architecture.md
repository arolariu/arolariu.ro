# RFC 2001: Domain-Driven Design Architecture

- **Status**: Implemented
- **Date**: 2025-10-12
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `sites/api.arolariu.ro`
- **Related RFCs**: [RFC 2002](./2002-opentelemetry-backend-observability.md) (telemetry), [RFC 2003](./2003-the-standard-implementation.md)
  (service layers), [RFC 2004](./2004-comprehensive-xml-documentation-standard.md) (XML documentation)

## Summary

The API is a modular monolith: one deployable .NET process, split into bounded contexts. Each context owns its language, its domain types,
and its external dependencies. Invoices is the only context with a full domain model. Its calls go one layer down at a time and never
sideways.

This RFC owns the context map, the domain modelling rules, and the direction of dependencies.
[RFC 2003](./2003-the-standard-implementation.md) records how Invoices fills each layer.

## 1. Context

A layered application without explicit boundaries tends to decay in the same ways:

- Business rules scatter across services, and domain types become plain data holders.
- Any class can depend on any other class.
- One business concept gets different names in different places.
- Computation, persistence, and provider calls share one method, so a failure in one breaks the others.

The design has to keep rules next to the data they protect, give every capability one owner, let long-running work survive a restart, and
stay testable through small interfaces.

## 2. Decision

### 2.1 Bounded contexts

| Context   | Path             | Owns                                                                    | Shape                                                             |
| --------- | ---------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Core      | `src/Core/`      | Host, middleware, health checks, OpenAPI, and composition               | Composition root without domain services                          |
| Core.Auth | `src/Core.Auth/` | Identity endpoints and persistence                                      | Endpoints use ASP.NET Core Identity directly                      |
| Invoices  | `src/Invoices/`  | Invoices, merchants, products, scans, metadata, and analysis            | Every layer in [section 2.3](#23-layers-and-dependency-direction) |
| Common    | `src/Common/`    | Shared HTTP, exception, telemetry, configuration, and domain base types | Library for the other contexts                                    |

A context may use a subset of the layers, or a topology that a framework owns. Core.Auth does this on purpose. It has no Management,
Processing, Orchestration, or Foundation layer. Do not add them for symmetry, and do not use Core.Auth as a precedent for Invoices.

Common holds primitives that several contexts need today. It must not become a way around another context's boundary.

Invoices is organized by role:

```text
Invoices/
├── DDD/                   # Aggregates, entities, value objects, and analysis contracts
├── DTOs/                  # Request and response contracts
├── Endpoints/             # HTTP adapters
├── Workers/               # Background host adapters
├── Services/              # Management, Processing, Orchestration, and Foundation
├── Brokers/               # Adapters for external systems
├── Categories/            # Loader for the category catalogs
├── Resources/Categories/  # Embedded category catalogs
├── Serialization/         # JSON converters
└── Modules/               # Service registration, endpoint mapping, metrics, and log events
```

### 2.2 Domain model

| Kind            | Meaning                                                  | In Invoices                                                                   |
| --------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Aggregate root  | Owns a consistency boundary and its rules                | `Invoice`, with its scans, products, payment information, and recipes         |
| Entity          | Has an identity and a lifecycle                          | `Merchant`, which invoices reference by identifier                            |
| Value object    | Is defined by its values                                 | `PaymentInformation`, `Product`, and the allergen, category, and recipe types |
| Domain contract | Carries provider-neutral input or results between layers | `QueueAnalysisMessage`, `ReceiptExtraction`, and the analysis options         |

Follow these rules:

- Derive aggregates and entities from `NamedEntity<T>` or `BaseEntity<T>`. The base types carry the identifier, the audit fields, and the
  soft-delete flag.
- Keep a rule in the type that owns the data. Work that spans several aggregates belongs in Processing.
- Reference another aggregate or entity by identifier, not by embedding it.
- Make new value objects immutable. `PaymentInformation` and `Product` are mutable because analysis fills them in steps.
- Never use a provider SDK type as a domain contract.

### 2.3 Layers and dependency direction

```text
Endpoint or worker -> Management -> Processing -> Orchestration -> Foundation -> Broker
```

- Each layer calls only the next one. No layer is skipped, even when the use case is small.
- Sideways calls are not allowed. An Orchestration never calls another Orchestration, and a Foundation never calls another Foundation.
- Services depend on the interface of the next layer, never on an implementation or a provider SDK.
- The limit on direct domain collaborators is in the root [AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md).

[RFC 2003](./2003-the-standard-implementation.md#what-each-layer-owns) defines what each layer owns. These rules apply to Invoices, not to
Core.Auth.

### 2.4 Persistence boundaries

- A persistence Broker exposes only the containers and primitive operations that its context needs.
- The Broker owns provider calls, partition selection, and record mapping. Validation, authorization, coordination, and workflow policy
  belong above it.
- Provider exceptions stop at the Foundation. The Broker translates them, or the Foundation classifies them.
- Ownership and partition values travel unchanged from the endpoint to the Broker. No layer drops or replaces them.

Invoices stores invoices and merchants in Cosmos DB. Core.Auth stores identity data in SQL Server. Neither database holds the state of a
running analysis.

### 2.5 External systems

- Each external system has its own Broker contract. Document extraction, generative analysis, and queueing are separate contracts.
- A provider can be replaced behind its contract without a change to the services above it.
- The Foundation owns input validation and application retries. The Broker makes the call, configures its client, and maps the answer.

### 2.6 Work that outlives a request

Work that must survive a request or a restart goes through a queue that the backend owns. Queue transport stays in the Broker and the
Foundation. Ordering, persistence, and retries stay in Processing. The worker that receives a message enters through Management, like any
other adapter.

[RFC 2003](./2003-the-standard-implementation.md#durable-analysis) owns the message and retry contract.

## 3. Consequences

What gets easier:

- Every capability has one owner, and a provider change stays local.
- Domain code can be tested without a provider.
- HTTP requests and background work share one application boundary.

What gets harder:

- There are more interfaces and types than in a conventional layered application. A small feature can touch every layer.
- Durable work needs visibility renewal and a bounded retry policy.
- Processing has to combine the results of several Orchestrations, because they cannot call each other.

## 4. Alternatives considered

- **Microservices.** The current scale does not justify the operational cost. The context boundaries keep the option open.
- **Event sourcing.** It was left out for the same reason.

## 5. Working with it

### 5.1 Place a change

1. Find the context that already owns the behavior, using the table in [section 2.1](#21-bounded-contexts).
2. Find the layer that owns the decision, using the table in [RFC 2003](./2003-the-standard-implementation.md#what-each-layer-owns).
3. Extend the existing contract. Add a new type only when the existing one cannot express the outcome.
4. Expose the change upward, one layer at a time, until Management offers it to the endpoint or worker.

Move a type into Common only when a second context needs it now. The root
[AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md) lists the changes that need approval first, such as a new bounded
context, a new dependency, or a schema change.

### 5.2 Testing

Architecture tests must prove that:

- endpoints and workers depend only on Management;
- each service's constructor takes only the next layer's contracts, with no sideways dependency;
- each Foundation depends only on its own Broker contracts;
- cancellation and exception markers pass through every layer.

[RFC 2003](./2003-the-standard-implementation.md#testing) names the suites. The root
[AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md) owns the coverage target.

## 6. References

- [Domain-Driven Design by Eric Evans](https://www.domainlanguage.com/ddd/)
- [Implementing Domain-Driven Design by Vaughn Vernon](https://vaughnvernon.com/)

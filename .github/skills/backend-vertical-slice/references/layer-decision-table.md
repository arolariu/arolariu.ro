# Backend Layer Decision Table

This applies to Invoices only. Core.Auth, Core, and Common keep their own topology.

- [RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md#what-each-layer-owns) owns the dependency graph, what each layer owns,
  and what it never calls.
- The [Backend Expert](../../../agents/backend-expert.agent.md) owns the matrices that match a request to a layer.
- This file covers what to extend and how to keep the graph honest.

## Extend Before Creating

| Existing capability                                               | Minimal extension                                     | Avoid                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| Management already returns the required result                    | Adapter or DTO mapping and its tests                  | A second path for the same use case              |
| Processing owns the workflow but the façade is missing            | Management and its Processing contract                | New Orchestration, Foundation, or Broker types   |
| Processing can sequence the required Orchestrations               | That Processing service and focused tests             | A second Processing service without its own role |
| An Orchestration already composes the required Foundations        | One operation on it, exposed upward as needed         | A call from one Orchestration to another         |
| A Foundation owns the Broker capability                           | Validation and classification beside that Broker call | A second Foundation for the same capability      |
| A Broker wraps the target system                                  | One operation on it and on its Foundation             | A new Broker, or provider types above the Broker |
| Only documentation, telemetry tags, or exception coverage changes | The existing artifact and test                        | Empty interfaces, partials, or registrations     |

A layer that only passes the call through may need a new method, but not a new service type.

## Constructors, Contracts, and Lifetimes

- Do not hide an extra domain collaborator in `IServiceProvider`, an options bag, a delegate, or a factory.
- `InvoiceStandardLayeringArchitectureTests.cs` pins every service constructor, and `InvoiceUnifiedLayeringArchitectureTests.cs` pins the
  adapters and public contracts. Never edit an expectation to admit an unapproved dependency.
- Keep transport DTOs out of services unless the public Management contract already accepts them.
- Register a new or replaced implementation once, in `src/Invoices/Modules/WebApplicationBuilderExtensions.cs`. Brokers and services are
  scoped. Only the long-lived SDK clients (`CosmosClient`, `AzureOpenAIClient`) are singletons.
- `AnalysisWorker` is hosted as a singleton. It creates a scope for each poll and resolves Management inside it, so never inject a scoped
  service into its constructor or keep one between polls.

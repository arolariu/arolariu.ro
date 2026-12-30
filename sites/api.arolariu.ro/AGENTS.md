# API Local Guide

The root `AGENTS.md` owns versions, commands, safety, C# testing, and Git rules. This file adds only what is specific to the API. The
[README](README.md) explains how to run it and how to change a category catalog.

## The Standard

Invoices uses the full service chain:

```text
Endpoints -> Management -> Processing -> Orchestration -> Foundation -> Brokers
```

- Endpoints map HTTP and call only the Management façade. The analysis worker does the same.
- Management exposes application use cases and delegates to Processing.
- Processing owns heavy computation and multi-stage workflows.
- Orchestration coordinates Foundation services.
- Foundation owns CRUD and domain validation. A Foundation never calls another Foundation.
- Brokers wrap external systems and contain no business logic.
- The root `AGENTS.md` sets the collaborator budget. Support dependencies such as `ILoggerFactory` do not count.
- Core.Auth is a deliberate exception. Its endpoints call ASP.NET Core Identity directly.

## Bounded Contexts

| Context   | Path             | Responsibility                                                          |
| --------- | ---------------- | ----------------------------------------------------------------------- |
| Core      | `src/Core/`      | Host, configuration, middleware, health                                 |
| Core.Auth | `src/Core.Auth/` | Authentication and identity                                             |
| Invoices  | `src/Invoices/`  | Invoices, merchants, analysis                                           |
| Common    | `src/Common/`    | Shared HTTP, exception, telemetry, configuration, and domain primitives |

## Service Contract

- Follow the partial-class split of the service you change.
- Wrap service methods with the repository TryCatch pattern.
- Start an OpenTelemetry Activity for observable service work. Add only non-sensitive tags.
- Classify exceptions with the existing marker interfaces.
- Map endpoint exceptions through the shared exception-to-HTTP mapper.
- Pass partition and owner values through every layer unchanged.
- Register a new service in the module of its own bounded context.

## Local Verification

Use the API build and test commands from the root `AGENTS.md`. Pick the smallest project or test filter that covers the change.

## Architecture References

RFCs 2001 to 2004 cover the API. The [README](README.md#architecture) says which one owns each topic. Read the owner before you change a
pattern it describes.

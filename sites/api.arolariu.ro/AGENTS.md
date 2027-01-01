# API Local Guide

Root `AGENTS.md` owns repository-wide versions, commands, safety, C# testing, and Git rules. This file records only API architecture. The
[README](README.md) explains how to run the API.

## The Standard

Invoices implements the full Standard chain:

```text
Endpoints -> Management -> Processing -> Orchestration -> Foundation -> Brokers
```

- Invoices endpoints map HTTP and depend on the Management façade. The analysis worker also enters through Management.
- Management exposes application use cases and delegates to Processing.
- Processing owns heavy computation and multi-stage workflows.
- Orchestration coordinates Foundation services.
- Foundation owns CRUD and domain validation.
- Brokers wrap external systems and contain no business logic.
- Foundation services never call other Foundation services.
- Follow root `AGENTS.md` for the direct-domain collaborator budget; framework and support dependencies such as `ILoggerFactory` do not
  count.
- Core.Auth is a deliberate exception and calls ASP.NET Core Identity managers directly from its endpoints.

## Bounded Contexts

| Context   | Path             | Responsibility                                                      |
| --------- | ---------------- | ------------------------------------------------------------------- |
| Core      | `src/Core/`      | Host, infrastructure, middleware, health                            |
| Core.Auth | `src/Core.Auth/` | Authentication and identity                                         |
| Invoices  | `src/Invoices/`  | Invoice lifecycle, merchants, analysis, category catalogs           |
| Common    | `src/Common/`    | Shared HTTP, exception, telemetry, configuration, and DDD contracts |

## Service Contract

- Follow the existing partial-class separation in the target service: `*.Exceptions.cs`, and `*.Validations.cs` where one exists.
- Wrap service methods with the repository TryCatch pattern.
- Start an OpenTelemetry Activity for observable service work, and add only non-sensitive tags.
- Classify exceptions with the existing marker interfaces.
- Map endpoint exceptions through the shared exception-to-HTTP mapper.
- Pass partition and owner values through every layer unchanged.
- Register new services in the owning bounded-context extension.

## Local Verification

Use the API build/test commands owned by root `AGENTS.md`, selecting the smallest relevant project or test subset.

## Architecture References

- RFC 2001 - domain-driven design
- RFC 2002 - backend observability
- RFC 2003 - The Standard
- RFC 2004 - XML documentation
- `docs/backend/` - practical guides for The Standard, telemetry, tracing, event IDs, and `ConfigureAwait`

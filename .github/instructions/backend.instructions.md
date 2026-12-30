---
name: API Architecture
description: DDD and The Standard rules for the arolariu.ro API.
applyTo: "sites/api.arolariu.ro/**/*.cs,sites/api.arolariu.ro/**/*.csproj,sites/api.arolariu.ro/**/Program.cs,sites/api.arolariu.ro/**/appsettings*.json"
---

# API Architecture

## Scope

Owns API-specific DDD, service-layer, telemetry, exception, endpoint, and persistence boundaries.

## Required Inputs

- `sites/api.arolariu.ro/AGENTS.md`
- C# instructions
- One sibling implementation in the same bounded context and layer
- RFC 2001-2004 when architecture, observability, exceptions, or docs change

## Rules

`sites/api.arolariu.ro/AGENTS.md` sums up the service chain and the service contract. RFC 2003 owns the details. These rules add to them:

- Endpoints own protocol, caller-claim/access, DTO, and result decisions. Preserve documented existing multi-call behavior when touched, but
  put new domain sequencing behind Management.
- Preserve partition and ownership boundaries in storage calls.
- Core.Auth deliberately injects ASP.NET Core Identity managers from endpoints; do not report that established topology as an Invoices-style
  layer bypass.
- Do not commit connection strings or credentials.

## Reference Catalogs

Read the owning RFC when the task needs one of:

- the service graph, the durable analysis workflow, or the exception-to-HTTP mapping: RFC 2003;
- a span, a tag, a metric, an event ID, or telemetry privacy: RFC 2002.

Open `references/backend.md` only when the task needs one of:

- changing the constructor dependencies of a service, which architecture tests check;
- a queue-message field, a provider failure, or a partial analysis failure;
- a partition, ownership-flow, or DI-registration decision;
- deciding how much of the Invoices topology applies to Core.Auth.

Open `references/minimal-apis.md` only when the task needs one of:

- adding, changing, or reviewing a Minimal API route group, verb/path mapping, handler binding source, request/response DTO projection, or
  `IResult` / `TypedResults` outcome;
- aligning `Accepts`, `Produces`, endpoint naming, authorization, rate-limit, request-timeout, Swagger, or OpenAPI metadata with live
  handler behavior;
- choosing the test that protects an endpoint contract.

Open both catalogs only when a change crosses the endpoint-to-Management boundary and needs both protocol and domain-architecture decisions.
Neither catalog replaces `backend-vertical-slice`, the `code-*` skills, or the rules and escalation below.

## Validation

Use the API local guide's smallest build and MSTest selection.

## Escalation

Ask before auth/security behavior, schema/data migration, a new bounded context, dependency, external integration, or layer change.

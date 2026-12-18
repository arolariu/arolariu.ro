# ADR: Repair backend live E2E drift without changing access policy

## Context

Hourly backend live run `50299041054` reported 18 failed assertions while its health probe remained healthy and all 45 HTTP requests
completed. The retained Newman JSON shows that the backend did not time out or suffer dependency request failures.

The failures are a combination of fixture drift and one validation-classification defect:

- The metadata PATCH fixture uses keys that the documented client-owned namespace policy rejects.
- The merchant fixture asks caller-scoped endpoints to expose a standalone merchant before any caller invoice references it.
- The immediate merchant relationship read can lag the successful 202 mutation response.
- A semantically invalid invoice request reaches `Validator`, whose reflection call cannot invoke the protected message constructors
  used by invoice exceptions. The resulting `MissingMethodException` is wrapped as a service error and mapped to 500.

`sites/api.arolariu.ro/AGENTS.md`, RFC 2001, and RFC 2003 require transport concerns at endpoints, CRUD validation in Foundation,
flow-forward exception classification, and merchant persistence behind the existing Management-to-Broker chain. Current endpoint
tests and comments also establish that merchant visibility is intentionally derived from the authenticated caller's invoices rather
than from a parent-company partition alone.

## Decision

Approve the smallest contract-preserving repair:

1. Correct the generic validator's constructor selection so it can create the repository's public or non-public exception message
   constructors and retain the original safe message in the existing exception chain.
2. Add regression coverage at the validator and Invoice Foundation boundary; do not add an endpoint special case for request 40.
3. Update the Postman collection to use existing `user.`, `custom.`, or `import.` metadata keys consistently.
4. Update the merchant scenario to associate the caller's invoice before collection/detail/update checks, isolate fixture variables,
   and use the mutation response plus a delayed read rather than one immediate read as the only evidence.
5. Keep current merchant authorization, metadata namespace policy, Cosmos partitioning, and consistency settings unchanged.

## Alternatives

### Widen standalone merchant visibility

Rejected for this issue. Parent-company filtering is a narrower partition query, not an authorization source. Exposing standalone
merchants would disclose referenced invoice and audit identifiers outside the caller's established invoice relationship.

### Relax metadata namespace validation

Rejected. The endpoint deliberately prevents clients from mutating server-owned OCR, workflow, credential, token, lease, and other
internal metadata. The live fixture should use the public mutation contract.

### Add an E2E-only 500 exception mapping

Rejected. A service exception is not a client error, and an endpoint-specific exemption would leave the validation helper broken for
other Foundation callers.

### Force a stronger Cosmos consistency level

Rejected. It would change latency, cost, and persistence behavior for an assertion-order issue. The collection can instead establish
the relationship before visibility checks and assert the successful mutation response directly.

## Consequences

### Positive

- Invalid semantic invoice bodies return the intended 400 Problem Details response through the established marker mapping.
- Generic custom validation exceptions retain their useful, safe messages instead of becoming constructor failures.
- Newman exercises the same merchant visibility and metadata policy enforced for real callers.
- No authorization policy, public route, database schema, dependency, or infrastructure setting changes.

### Negative

- The live collection remains sequence-dependent because merchant visibility depends on invoice state.
- Fixing the shared validator requires focused regression coverage for a Common utility as well as the Invoices boundary.
- Immediate cross-partition reads after a write remain unsuitable as the sole E2E oracle; the collection must provide direct mutation
  evidence and a later read.

### Follow-up decisions outside this ADR

Harmonizing metadata namespaces between initial invoice creation and later metadata PATCH would be a separate public/security
contract decision. Changing standalone merchant ownership, merchant creation authorization, or Cosmos consistency also requires a
new approval decision.

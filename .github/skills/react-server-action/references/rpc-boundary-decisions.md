# RPC Boundary Decisions

[RFC 1007](../../../../docs/rfc/1007-advanced-frontend-patterns.md) owns the rule that a Server Action is a public endpoint, and the shared
result type. This file owns the details that every new or changed `"use server"` export must settle.

## Server Action or Private Helper

| Consumer                                                                       | Boundary                                                                |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| A Client Component, form, or event handler                                     | Server Action                                                           |
| Only server code: a Server Component, metadata, Route Handler, webhook, or job | A private helper that imports `"server-only"`                           |
| Both                                                                           | A private implementation, plus a narrow validated action for the client |

The directive and the import graph define the boundary. A folder named `actions` does not.

## Trust Sequence

Check in this order, unless the protocol needs a different order to avoid disclosure:

1. Bound the payload size, then parse and validate its shape at runtime.
2. Find out whether the policy needs a principal, allows anonymous or public access, or has both branches.
3. When it needs a principal, authenticate and take the identity from the server session.
4. When it allows public access, verify the stored policy on the server. Do not trust a flag from the caller.
5. Authorize this operation on this resource.
6. Run the read or mutation, and validate the response.
7. Return the typed result.

Never accept an owner, user, tenant, role, or sharing value from the caller, even when it has the right type. `validateStringIsGuidType`
proves only the format, and it accepts the `EMPTY_GUID` and `LAST_GUID` sentinels, so it never replaces step 5.

## Authorization and Disclosure

- Middleware protects matched navigation, not an action call.
- A page's access check does not carry over to an action that is called later.
- An API check is defense in depth. It does not replace the action's own rule.
- Being signed in does not prove permission for the resource, or permission to contact a recipient.
- Preserve the not-found or forbidden policy. Different messages, timing, or metadata can reveal that a resource exists.

A change to any of these is an auth change. Route it through `react-auth`, and get approval.

## Transport and Result

RFC 1007 lists the helper and error code for each failure. In practice:

- Treat browser input and response JSON as `unknown`, and reuse `fetchWithTimeout`, the transport parsers, and `ServerActionResult<T>` where
  the callers already use them.
- Never map an error status with `createErrorResult(new Error(...))`. It returns that error's own text to the browser and reports a network
  or timeout code. Use `createHttpErrorResult(response.status, userMessage)`.
- Never return a stack trace, raw backend or provider text, a token, or an object that may hold a secret.

## Timeouts and Side Effects

Navigating away does not stop server work. `fetchWithTimeout` bounds the call but replaces a caller's `signal`, so passing cancellation
through needs an approved change to that wrapper.

For each mutation, decide:

- whether a retry is safe before and after an unknown outcome;
- who creates the idempotency key, and which operation it names;
- what a duplicate submission does;
- which side effect commits first, and how a partial failure is reported.

Never promise cancellation after an irreversible effect has committed.

## Tests

Test the action itself, and select what applies:

- missing, malformed, oversized, unknown, and contradictory input fails before any side effect;
- a caller-supplied owner or user cannot replace the server identity;
- no session, the wrong role, the wrong owner, and an unshared user are refused, and the protected call never runs;
- missing and forbidden resources follow the disclosure policy;
- valid input produces the exact request and typed result;
- each relevant `4xx`, `5xx`, network, timeout, and malformed response maps correctly;
- telemetry holds no secret, token, or sensitive payload;
- the same idempotency key does not repeat the effect, and a partial failure is reported;
- a private helper cannot enter a client graph.

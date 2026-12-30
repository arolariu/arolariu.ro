# Access-Control Decisions

Use this before you propose, implement, test, or roll back auth behavior.

## Who Enforces What

| Boundary                  | Owns                                                                        | Does not prove                                   |
| ------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------ |
| `src/proxy.ts` middleware | Coarse authentication for the admin path                                    | Resource ownership, or safety of a Server Action |
| Server page or layout     | The redirect, render, or not-found decision for that request                | Authorization of later browser calls             |
| Route Handler             | Signature, session, input, and resource checks for that endpoint            | Safety of another handler or action              |
| Server Action             | Its own authentication, authorization, input validation, and resource check | Safety because of the component that calls it    |
| API                       | Domain and resource enforcement, as defense in depth                        | Permission to leave out the website's checks     |
| Client Component          | Presentation after the server authorized it                                 | Protection of data or a mutation                 |

[RPC boundary decisions](../../react-server-action/references/rpc-boundary-decisions.md) owns the order of checks inside an action.

## Settle the Policy First

- Which actors exist, and is the resource private, public, shared, owner-only, role-only, soft-deleted, or missing?
- Is this a read, a disclosure of metadata, or a mutation?
- Which server boundary derives the identity? Never authorize from a client-provided user, role, email, owner, or sharing list.
- For public or shared access, check the stored policy, not a flag from the client.
- Should an inaccessible resource look forbidden or missing, or redirect? Changing between them can reveal that it exists, so it is a
  behavior change.
- Does every action and handler repeat the check? A denied request must not reach the protected read or mutation.

## Prepare the Change

Write this down before you ask for approval:

- the exact route, action, or resource behavior to change, and the approval for it;
- source pointers and the observed result for every affected actor, then the proposed redirect, status, or result;
- the matcher, page, handler, action, and API that enforce it, and where the identity comes from.

## Actor and Resource Tests

Mark each combination that applies as allow or deny, with the expected response:

- guest: private, public, and missing;
- signed-in user without access: private, public, shared, and missing;
- shared user: shared, unshared, and soft-deleted;
- owner: active, soft-deleted, and missing;
- required role: correct role, wrong role, and no session;
- forged owner, role, or sharing input;
- expired or invalid session, and an invalid webhook signature.

Use unit or integration tests for server policy. Use Playwright for middleware redirects, session navigation, and provider integration.

## Rollback and Telemetry

- Name the smallest matcher, policy, or action change to revert, and keep the old tests so that they prove the restored behavior.
- Avoid a data migration for a code-only change. If data must change, get a separate approval for a compatible rollback.
- Watch authorization denials, redirect loops, action auth failures, and unexpected public access. Set the threshold and the person who
  decides.
- Record the operation, a coarse outcome, and a resource class. Never record session tokens, JWTs, webhook secrets, raw claims, email
  addresses, or resource content.

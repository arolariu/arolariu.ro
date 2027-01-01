# Live Authentication and Authorization Surfaces

These pointers describe current behavior. Read source and tests before proposing a change.

## Clerk matcher

- `sites/arolariu.ro/src/proxy.ts`
- `sites/arolariu.ro/src/proxy.test.ts`

Admin protection is the custom `isProtectedAdminPath()` check, not a Clerk route matcher. It decodes the path (malformed encoding throws
`MalformedAdminPathError` with `statusCode` 400), collapses repeated slashes, and tests the case-insensitive prefix `/^\/admin.*$/iu` before
calling `auth.protect()`, so `/administrator` matches too. `proxy.test.ts` pins that behavior, including the malformed-path failure, to
Clerk's `createRouteMatcher(["/admin(.*)"])` for guest and authenticated requests. It also proves that a failed `auth.protect()` call
propagates instead of letting the request through. No admin route currently exists. The broader Next matcher also runs middleware for
dynamic pages and API routes, but that does not make all of them protected. Changing either the admin path test or the Next matcher is auth
behavior and requires explicit approval.

## Server-page redirect

- `sites/arolariu.ro/src/app/auth/page.tsx`
- `sites/arolariu.ro/src/app/auth/page.spec.tsx`
- `sites/arolariu.ro/src/lib/actions/user/fetchUser.ts`

The auth page performs its authenticated-user redirect on the server before rendering the client island. It asks
`fetchAaaSUserFromAuthService` and sends a signed-in visitor to `/`. That helper rethrows a failed lookup, so the segment's `error.tsx`
renders instead of the sign-in choices. Preserve that ownership. The existing browser spec is broad; an approved redirect change needs
deterministic guest and authenticated coverage.

## Invoice guest/public/shared/owner policy

- `sites/arolariu.ro/src/app/domains/invoices/view-invoice/[id]/page.tsx`
- `sites/arolariu.ro/src/app/domains/invoices/view-invoice/[id]/island.tsx`
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.ts`
- `sites/api.arolariu.ro/src/Invoices/Endpoints/InvoiceEndpoints.Handlers.cs`
- `sites/api.arolariu.ro/src/Invoices/Brokers/DatabaseBroker/CosmosDatabaseBroker.Invoices.cs`
- `sites/api.arolariu.ro/src/Common/Http/ExceptionToHttpResultMapper.cs`

After a successful API read, the server page permits public invoices (`sharedWith` contains `LAST_GUID`), or authenticated owners and
explicitly shared users, and shows the forbidden screen to other actors. Fetch status and the returned soft-delete flag take different
paths:

- A `404` API result goes to the route's `not-found.tsx`. A signed-in non-owner can receive `404` during the initial partition read, before
  the API looks for a shared or public invoice.
- An owner reading their soft-deleted invoice receives `InvoiceLockedException` from the database Broker, mapped to HTTP `423`.
  `fetchInvoice` preserves that status, and the page renders the forbidden screen for non-`404` failures.
- If a successfully returned invoice has `isSoftDeleted` set, the page's explicit guard calls `notFound()`.

The island uses owner state for presentation; it is not the access boundary. `fetchInvoice` is a public Server Action and its documented
owner/shared behavior must be independently verified rather than inferred from the page.

## Route Handlers

- `sites/arolariu.ro/src/app/api/auth/clerk/route.ts`
- `sites/arolariu.ro/src/app/api/user/route.ts`

The Clerk webhook verifies its signature before user metadata mutation and answers an invalid request with `400`. `/api/user` derives Clerk
identity server-side and has an established guest fallback, which also covers an internal error. It answers `200` with
`Cache-Control: no-store` in every case, so that no cache replays one visitor's identity to another. Either failure/fallback contract is
security-sensitive.

## Server Action authorization evidence

- `sites/arolariu.ro/src/lib/actions/email/sendEmail.ts`
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/createInvoice.ts`

`sendEmail` requires a Clerk session. `createInvoice` builds its API token from the server session. Neither is a template for an ownership
policy: derive the owner on the server in new code, and do not silently alter the policy of an existing action. Use `react-server-action`
for RPC mechanics and this skill for any approved auth-policy decision.

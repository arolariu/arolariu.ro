# Live Authentication and Authorization Surfaces

These pointers show where each decision lives. Read the source and its tests before proposing a change. Paths are relative to
`sites/arolariu.ro/src/`.

## Middleware

`proxy.ts` and `proxy.test.ts`.

The admin check is the custom `isProtectedAdminPath()`, not a Clerk route matcher. It decodes the path (malformed encoding throws
`MalformedAdminPathError` with status 400), collapses repeated slashes, and tests the case-insensitive prefix `/^\/admin.*$/iu` before it
calls `auth.protect()`. `proxy.test.ts` pins that behavior to Clerk's `createRouteMatcher(["/admin(.*)"])` for guests and signed-in users,
including the malformed path. No admin route exists yet.

The wider Next.js matcher decides where the middleware runs. It does not decide what is protected. Changing either one is an auth change and
needs approval.

## Server Redirect

`app/auth/page.tsx` redirects a signed-in visitor on the server, before it renders the island. Keep that decision there. A redirect change
needs deterministic guest and signed-in tests.

## Invoice Access

`app/domains/invoices/view-invoice/[id]/page.tsx` decides guest, public, shared, and owner access on the server. Its island uses the owner
state only for presentation. The invoice actions are separate public endpoints, so check the policy in each action and never infer it from
the page.

## Route Handlers

- `app/api/auth/clerk/route.ts` verifies the webhook signature before it changes user metadata.
- `app/api/user/route.ts` derives the identity from Clerk on the server and has an established guest result.

Both failure behaviors are security-sensitive.

## Server Actions

`lib/actions/email/sendEmail.ts` requires a session. For any action, `react-server-action` owns the mechanics, and this skill owns an
approved policy change.

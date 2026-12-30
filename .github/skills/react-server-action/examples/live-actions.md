# Live Server Action Examples

Read the action, its caller, helper, parser, and test together. These files show mechanics. They do not approve an access policy:
[RPC boundary decisions](../references/rpc-boundary-decisions.md) owns that. Paths are relative to `sites/arolariu.ro/`.

## API Transport

`src/app/domains/invoices/_actions/invoices/fetchInvoice.ts` shows an identifier check, session-derived credentials, `fetchWithTimeout`,
`withSpan`, an error status mapped with `createHttpErrorResult`, and a body parsed by `src/types/invoices/transport.ts`.
`src/lib/utils.server.ts` owns the helpers.

## Email

`src/lib/actions/email/sendEmail.ts` requires a session, resolves only templates registered in `emails/_registry.ts`, and forwards an
optional idempotency key. Its callers own its different result shape. A change also needs a decision about who may contact the recipient.

## Private Helper

`src/lib/actions/storage/fetchConfig.ts` imports `"server-only"` and has no `"use server"`, so a browser cannot use it to read an arbitrary
configuration key. Use this shape for reads that the server owns.

## Tests

Add a new suite to `realHttpTests` in `vitest.config.ts`. It then runs in the `server-http` project with the real action, auth,
configuration, and transport. `tests/setup/server-http.ts` replaces only Clerk and `fetch`, and `tests/setup/blob-sdk.ts` replaces the Azure
SDK. A suite in the `website` project runs against stubs, so it cannot prove transport or error mapping.

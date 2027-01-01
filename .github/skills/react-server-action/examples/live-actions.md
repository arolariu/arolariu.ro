# Live Server Action Examples

These files are evidence of current behavior, not blanket approval of every detail. Read the action, caller, helper, parser, and test
together.

## Invoice transport actions

- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.ts`
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.test.ts`
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/createInvoice.ts`
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/createInvoice.test.ts`
- `sites/arolariu.ro/src/types/invoices/transport.ts`
- `sites/arolariu.ro/src/lib/utils.server.ts`

Useful live patterns include identifier checks, session-derived backend credentials, `fetchWithTimeout`, `withSpan`, transport parsing from
`unknown`, and discriminated results. The API actions under `_actions/` map a non-OK response with
`createHttpErrorResult(response.status, userMessage)`: it keeps the HTTP status, derives the error code, and returns only the prepared user
message, as [Transport and result](../references/rpc-boundary-decisions.md#transport-and-result) requires. Do not map a response with
`createErrorResult(new Error(...))`: for an ordinary `Error` it returns that error's own text, ignores the `defaultMessage` argument, and
reports `NETWORK_ERROR` or `TIMEOUT_ERROR`. The outer `catch` returns the message of whatever was thrown, so throw only text that a visitor
may read. `view-scans/_actions/createInvoiceFromScans.ts` has its own per-scan result shape; do not take error mapping from it.

Inspect authorization separately. `fetchInvoice` documents owner/shared access and relies on the downstream boundary for that decision.
These actions show transport mechanics, not an ownership policy: derive the owner on the server in a new action. Do not silently preserve or
fix an existing policy—route material auth behavior changes to `react-auth`.

## User-triggered email action

- `sites/arolariu.ro/src/lib/actions/email/sendEmail.ts`
- `sites/arolariu.ro/src/lib/actions/email/sendEmail.test.ts`
- `sites/arolariu.ro/emails/_registry.ts`

`sendEmail` enforces a Clerk session, resolves only registered templates, merges fixed variant props defensively, and forwards an optional
idempotency key. It also demonstrates a distinct result shape owned by its callers. For a new material change, validate address/template/ICU
inputs at runtime and confirm who owns authorization to contact the recipient; do not infer that authentication alone is sufficient.

## Private server-only contrast

- `sites/arolariu.ro/src/lib/actions/storage/fetchConfig.ts`
- `sites/arolariu.ro/src/lib/actions/storage/fetchConfig.test.ts`

`fetchConfig.ts` imports `"server-only"` and intentionally omits `"use server"` so a caller cannot turn a configuration key into an
arbitrary RPC relay. Use this boundary for server-owned reads.

## Test interpretation

Most invoice and scan action suites, including both listed above, run in the `server-http` Vitest project
(`sites/arolariu.ro/vitest.config.ts`). It executes the real action, auth, configuration, and transport modules;
`tests/setup/server-http.ts` substitutes only Clerk and `fetch`, and `tests/setup/blob-sdk.ts` the Azure SDK. Add new action suites to that
project's `realHttpTests` list. The remaining suites (for example `fetchMerchant`, `analyzeMerchant`, and `addInvoiceProduct`) still run in
the `website` project against `tests/stubs/**` aliases, where `fetchWithTimeout` is `vi.fn()` and `createErrorResult` is a copy. Only
`createHttpErrorResult` and `mapHttpStatusToErrorCode` are the real functions there, so these suites cannot prove repository transport or
thrown-error mapping.

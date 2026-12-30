# Mock-Boundary Catalog

This catalog owns the rule for test doubles in every stack. Open it before adding or keeping one.

## Never Replace Repository Code

Do not use `vi.mock(...)`, `vi.doMock(...)`, a new alias, `unittest.mock.patch`, or a hand-written copy to replace repository code. That
includes `@/...`, relative modules, stores, actions, utilities, contexts, parsers, `@arolariu/components`, and the exp service's own
modules. A test cannot prove behavior that it replaced.

If the behavior cannot run without such a replacement, move the test outward to an integration or E2E boundary, or report the missing seam.

In C#, an injected direct-layer interface is a valid seam only when the real service owns the coordination, validation, or classification
being asserted. The double proves nothing about the Broker or service it stands for.

Existing replacements are migration debt, not a pattern. Keep them unless the task includes migrating them, and never extend or copy them:

- the `legacyServerAliases` in `sites/arolariu.ro/vitest.config.ts`, which apply only to the `website` project;
- the store suites that replace the storage module, such as `sites/arolariu.ro/src/stores/createEntityStore.test.ts`;
- the hook suites that replace the store barrel and Server Actions, such as
  `sites/arolariu.ro/src/app/domains/invoices/_hooks/invoice/useInvoices.test.tsx`;
- the startup loader patch in `sites/exp.arolariu.ro/conftest.py`.

## Allowed Boundaries

A double at one of these edges proves how repository code uses the edge. It never proves how the external system behaves.

| Boundary                           | Allowed double                                                                | Assert                                                     | Prefer the real thing when                            |
| ---------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- |
| HTTP                               | Controlled `fetch`, response, or test server                                  | The request, and the parsed result or exact failure        | You test only the parser or the request builder       |
| Azure SDK or another provider      | SDK client, transport, or a provider record fixture                           | Repository mapping, call, classification, and cancellation | A real Broker mapper accepts a deterministic record   |
| Clerk                              | External shim or injected provider result                                     | The auth-dependent outcome, never token internals          | You test claim or identifier parsing                  |
| Next.js runtime                    | Navigation, cache, or font shim                                               | The call the repository makes                              | You render components or helpers                      |
| SvelteKit virtual modules          | The configured `$app/*` and `$service-worker` shims                           | The repository consumer's outcome                          | –                                                     |
| Time                               | Fake timers, or a clock passed in                                             | State before and after the threshold, and cleanup          | A fixed timestamp is enough                           |
| Browser API                        | A narrow spy for clipboard, `URL`, observers, media queries, or event targets | The user result and the cleanup                            | The DOM environment already supports it               |
| IndexedDB                          | The configured external implementation                                        | Stored shape, rehydration, removal, merge, and failure     | Always keep the repository store and adapter real     |
| C# direct layer or Broker contract | A strict injected substitute                                                  | Arguments, token, order, and the exact failure             | The Broker mapping or provider contract is under test |
| Logging and telemetry              | A listener or logger, when observability is the behavior                      | Safe event, tag, and level, with no sensitive data         | Logging is incidental                                 |

- Turn fake timers on only in tests that own scheduled work. Advance them through the public interaction, flush the promises they create,
  and restore real timers.
- Spy on one browser method, not on all of `window`, `document`, or `URL`.
- Fixed dates, identifiers, and ordering are fixtures, not mocks.

## When a Fake Signals a Design Problem

Stop a test-only task and report the pressure when the test needs to:

- replace a private helper or several repository modules to render one component;
- copy a production DTO, store, or service into the test;
- change module globals or import order just to reach the behavior;
- carry business rules that can drift from production;
- open a new production seam only for the test.

An approved structural improvement belongs to `code-refactor`.

## Good Examples

- `sites/arolariu.ro/src/types/invoices/transport.test.ts` feeds unknown values to the real parser.
- `sites/arolariu.ro/src/app/domains/invoices/upload-scans/_hooks/usePreviewUrlLifecycle.test.tsx` controls only `URL.revokeObjectURL`.
- `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.test.ts` runs the real action, auth, and transport code;
  `sites/arolariu.ro/tests/setup/server-http.ts` replaces only Clerk and `fetch`.
- `InvoiceProcessingServiceCurrentArchitectureTests.cs` uses strict direct-layer contracts to prove coordination and classification.

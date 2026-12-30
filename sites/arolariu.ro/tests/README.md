# Website tests

How the unit and browser tests of this site are set up, and how to add one. The testing policy and coverage targets are in the root
[`AGENTS.md`](../../../AGENTS.md).

## Commands

Run these from `sites/arolariu.ro`:

| Task                      | Command                                                      |
| ------------------------- | ------------------------------------------------------------ |
| All unit tests            | `npm run test:unit`                                          |
| One file                  | `npx vitest run src/lib/utils.generic.test.ts`               |
| Watch mode                | `npx vitest`                                                 |
| Unit tests, short summary | `npx vitest run src emails --coverage.reporter=text-summary` |
| All browser tests         | `npm run test:e2e`                                           |
| Tagged browser tests      | `npx playwright test --grep @smoke`                          |

Place a test next to its source. Vitest runs `*.test.ts(x)` files and Playwright runs `*.spec.tsx` files.

## Vitest projects

`npm run test:unit` runs three projects. [`vitest.config.ts`](../vitest.config.ts) assigns each file to one of them by path:

| Project        | Runs                                                                               | Setup                                                                       |
| -------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `website-lean` | The `leanTests` list: pure logic, parsers, emails, and a few components            | None. Runs in Node, unless the file asks for Happy DOM                      |
| `server-http`  | The `realHttpTests` list: Server Actions, and the dialogs and wizard that use them | [`setup/server-http.ts`](setup/server-http.ts). Node or Happy DOM, as above |
| `website`      | Every other test, in Happy DOM                                                     | [`vitest.setup.ts`](../vitest.setup.ts) and the aliases to `stubs/`         |

All three replace the `server-only` and `client-only` markers with empty modules.

## Write a new test

Run the real repository code. Replace only what lies outside it: HTTP, Clerk, the Next.js runtime, SDK clients, and browser APIs. The stubs
and mocks of the `website` project break this rule. They are old debt, so do not add to them.

### Pure logic and self-contained components

Add the file to `leanTests`. A component test starts with `// @vitest-environment happy-dom` and wraps the component in the providers it
needs.

### Server Actions and the UI that calls them

Add the file to `realHttpTests` and answer the HTTP request:

```typescript
import {expect, it} from "vitest";
import {fetchAtHttp} from "../../../../../../tests/setup/server-http";
import {fetchInvoice} from "./fetchInvoice";

it("reports a missing invoice", async () => {
  fetchAtHttp.mockResolvedValue(new Response("", {status: 404}));

  const result = await fetchInvoice({invoiceId: "11111111-1111-4111-8111-111111111111"});

  expect(result).toMatchObject({success: false, error: {code: "NOT_FOUND", status: 404}});
});
```

The setup signs in a test user and supplies an API address and a signing key. Configuration, token signing, transport, and parsing stay
real. A test that reaches Next.js caching or routing mocks `next/cache` or `next/navigation` itself.

Code that reads or writes scans also needs `setup/blob-sdk.ts`. It replaces only the Azure SDK client, so the repository still picks the
container and maps the metadata. Call `stubStorageConfig()` when storage is the only thing the test reaches. When the test also answers API
requests, use `respondToStorageConfig(url)` inside your own `fetchAtHttp` implementation.

## The `website` project

### Stubs

These imports resolve to files in `stubs/`:

| Import                              | What the stub does                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| `@/instrumentation.server`          | Runs the callback of `withSpan` and ignores all telemetry                                         |
| `@/lib/config/configProxy`          | Returns nothing until the test sets a value                                                       |
| `@/lib/utils.server`                | Mocks HTTP and JWT. `createHttpErrorResult` and `mapHttpStatusToErrorCode` are the real functions |
| `@/lib/azure/storageClient`         | Returns nothing until the test sets a value. `rewriteAzuriteUrl` returns its input                |
| `@/lib/actions/storage/fetchConfig` | Returns nothing until the test sets a value                                                       |
| `@/lib/actions/user/fetchUser`      | Returns nothing until the test sets a value                                                       |

The stub is the module, so do not mock it again. Import the function and set its value:

```typescript
import {fetchBFFUserFromAuthService} from "@/lib/actions/user/fetchUser";

beforeEach(() => {
  vi.mocked(fetchBFFUserFromAuthService).mockResolvedValue({user: null, userIdentifier: "test-user", userJwt: "test-jwt"});
});
```

The aliases match only the `@/` form. A test of the real module imports it by relative path, as `src/lib/azure/storageClient.test.ts` does.

### Global mocks

`vitest.setup.ts` also mocks these modules for every test of this project:

| Module                              | Behavior                                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `next/navigation`                   | The router methods do nothing, the path is `/`, and there are no search parameters                   |
| `next/cache`                        | `revalidatePath` and `revalidateTag` do nothing                                                      |
| `next/font/google`                  | Returns fixed font objects                                                                           |
| `next-intl`, `next-intl-selector`   | Translations return the key path, the locale is `en`, and `useFormatter` returns plain strings       |
| `@clerk/nextjs`                     | The visitor is signed out                                                                            |
| `@azure/*`, `@opentelemetry/*` SDKs | Mocks or empty modules, because the real ones crash under Happy DOM. `@opentelemetry/api` stays real |

The same file loads the `jest-dom` matchers and an in-memory IndexedDB (`fake-indexeddb`), and sets a fake `RESEND_API_KEY`.

### Override a global mock

The `next/navigation` mock returns plain functions, so `vi.mocked(useRouter).mockReturnValue(...)` throws. Mock the module again in the test
file:

```typescript
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

import {useRouter} from "next/navigation";

beforeEach(() => {
  vi.mocked(useRouter).mockReturnValue({push: vi.fn(), replace: vi.fn()} as never);
});
```

## Mock rules

- The root config sets `mockReset` and `restoreMocks`. Between tests, a bare `vi.fn()` loses its values and `vi.fn(impl)` goes back to
  `impl`. Set values in `beforeEach`, never at module scope.
- `vi.mock` factories run before the imports of the file. They can use only literals and variables from `vi.hoisted()`.

## Asynchronous tests

- To test a Hook callback that returns a promise, await it with `invokeHookCallback()` and then assert. A `waitFor` that only waits for
  `isSaving` to become `false` is not needed.
- Use `waitFor` when the code schedules work on its own: effects, debouncing, timers, and browser callbacks.
- Use `await import(...)` only when the test controls when a module is evaluated.

## Helpers

Import helpers by relative path, because no alias covers `tests/`.

| Helper                             | Use                                                                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| `invokeHookCallback`               | Runs a Hook callback inside `act` and returns its result                                           |
| `installChartLayout`, `hoverChart` | Give Recharts a size under Happy DOM, and open a chart tooltip                                     |
| `helpers/builders/`                | Builds valid invoices, merchants, scans, HTTP responses, action results, and user or Azure objects |

## Browser tests

[`playwright.config.ts`](../playwright.config.ts) reads its settings from `tests/config/`:

| Variable              | Effect                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `E2E_USE_PROD=true`   | Builds the site and tests the standalone server over HTTP, as CI does. Without it, Playwright uses `next dev` over HTTPS |
| `TEST_ENV=local-full` | Also runs `@cross-browser` tests in Firefox and WebKit, and `@responsive` tests on an iPhone. The default is Chromium    |
| `BASE_URL`            | Changes the address that the tests open                                                                                  |
| `PLAYWRIGHT_WORKERS`  | Changes the number of workers                                                                                            |
| `PLAYWRIGHT_DEBUG`    | `true` prints which configuration was chosen                                                                             |

- Import `test` and `expect` from `tests/fixtures`. The fixtures add `safeNavigate`, which opens a page and reports its status, and
  `checkA11y`, which runs axe. They also attach a screenshot when a test fails.
- Tag titles with `tagged(...)` from `tests/utils`, so `--grep` can select them.
- `global-setup.ts` stores an accepted EULA cookie, so pages open without the consent screen.
- Header and footer specs use the page objects in `tests/page-objects/`.
- Reports go to `code-cov/`.

CI also runs [`container/runtime-configuration.smoke.mjs`](container/runtime-configuration.smoke.mjs) against the built image.

## Coverage

Coverage is always on. Its thresholds therefore apply to every run, even to a single file. The root
[`vitest.config.ts`](../../../vitest.config.ts) sets the thresholds and the shared exclusions. The site config adds its own: the telemetry
bootstrap, email templates, `InvoicePDF.tsx`, stories, and styles.

# TypeScript Test Decisions

Use this for TypeScript, React, Svelte, worker, and Node tests. Reopen an example before imitating it. The
[mock-boundary catalog](mock-boundary-catalog.md) owns every rule about doubles.

## Find the Owning Project First

The nearest Vitest config decides the environment, setup files, aliases, and include patterns. The root config is only a base. It resets and
restores mocks between tests, so configure an approved double in `beforeEach`.

| Owner                         | Projects                                                                                                                                                                           |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Website                       | `website` (Happy DOM, global setup, legacy aliases), `website-lean` (Node by default, no global setup or legacy aliases), and `server-http` (Node by default, real server modules) |
| Status site                   | `status-logic` (Node) and `status-app` (jsdom)                                                                                                                                     |
| CV site and component library | One project each                                                                                                                                                                   |

`sites/arolariu.ro/vitest.config.ts` assigns website files to projects by path, so check which one includes your test. The
[website testing guide](../../../../sites/arolariu.ro/tests/README.md) owns the harness: stubs, global setup, and test-local setup.

`*.test.ts` and `*.test.tsx` belong to Vitest. Playwright uses `*.spec.tsx` in the website and `*.spec.ts` elsewhere.

## Choose the Boundary

Website paths are relative to `sites/arolariu.ro/src/`.

| Behavior                                                     | Boundary                                               | Live example                                                                                                                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parser, guard, formatter, reducer, or ordering               | Unit test with no doubles                              | `types/invoices/transport.test.ts`, `app/domains/invoices/_utils/labelUtilities.test.ts`                                                                            |
| React markup or interaction                                  | Testing Library `render` with `userEvent`              | `app/domains/invoices/_components/analysis/InvoiceAnalysisControls.test.tsx`; `button`, `select`, and `dialog` tests in `packages/components/src/components/ui/`    |
| React state or lifecycle without markup                      | `renderHook` with the real provider                    | `hooks/usePagination.test.tsx`, `app/domains/invoices/_contexts/DialogContext.test.tsx`, `app/domains/invoices/upload-scans/_hooks/usePreviewUrlLifecycle.test.tsx` |
| Svelte markup or interaction                                 | `@testing-library/svelte`                              | CV `src/components/ThemeToggle.test.ts`; status `src/lib/components/table/UptimeBar.test.ts`                                                                        |
| Svelte rune hook                                             | `$effect.root` with `flushSync`                        | Status `src/lib/hooks/useMinuteTick.svelte.test.ts`                                                                                                                 |
| Server Action or server transport                            | The `server-http` project                              | `app/domains/invoices/_actions/invoices/fetchInvoice.test.ts`                                                                                                       |
| Browser worker                                               | The real host, with only the `Worker` runtime supplied | `workers/react/useWorker.test.tsx`                                                                                                                                  |
| Promise or abort race                                        | A test that controls which side settles first          | `workers/host/raceWithSignal.test.ts`                                                                                                                               |
| Persisted client state                                       | The real store and adapter on the configured IndexedDB | `stores/storage/indexedDBStorage.test.ts` covers the adapter only                                                                                                   |
| Node script or CLI worker                                    | The Node environment                                   | `scripts/workers/lint.worker.test.ts`, `scripts/workers/shell.test.ts`, `sites/status.arolariu.ro/scripts/probe.test.ts`                                            |
| Navigation, redirects, real focus, uploads, or several pages | Playwright                                             | `app/auth/page.spec.tsx`                                                                                                                                            |

- Move outward when a unit would have to replace a repository module. Removing the owner of the behavior does not make the test stronger.
- No existing store suite is an approved example, because the current ones replace the storage module.
- Do not mock Next.js internals to unit-test a Server Component. Test its private helper, or use a build, route, or Playwright boundary.
- A contract shared with the API needs the frontend transport test and the backend DTO or endpoint test.

## React

- Query by role, accessible name, label, or relationship. Await `userEvent` actions.
- Assert the visible result and the exact callback payload. For a rejected action, assert that the callback, navigation, or state change did
  not happen.
- Assert focus, Escape, arrow keys, `aria-expanded`, error announcements, and focus return when they are part of the contract.
- Assert the initial state before acting, so the final assertion cannot pass from setup.
- Put synchronous hook transitions in `act` and await asynchronous callbacks inside it. `sites/arolariu.ro/tests/helpers/hookAsync.ts` wraps
  the second case. Use `waitFor` only for work that is scheduled independently.
- Use `rerender` to prove latest-value and stale-work behavior. After `unmount`, assert the released resource, not only that nothing threw.
- Treat the Strict Mode setup, cleanup, and remount as expected.

## Svelte

- The CV theme is a module singleton. Clearing the DOM does not recreate it: reset it through its public API, or call `vi.resetModules()`
  and import it again. The CV setup clears `localStorage` before each test.
- For a rune hook, create it inside `$effect.root`, call `flushSync` after each write or scheduled callback, then dispose the root and
  assert the cleanup.
- To prove a canceled animation frame, spy on the exact pending frame ID. "Does not throw" is not proof.

## Node and Workers

- Test an exported planner or parser instead of the process that calls it. An exported step list does not prove that the worker thread or
  the external tool works.
- Write only to a directory the test owns, and remove it afterwards.
- A worker result must stay structured-cloneable.

## Timing, State, and Transport

- Install fake timers before the code creates its timer. Assert the state before the threshold, advance only what matters, and restore real
  timers.
- Assert the `hasHydrated` change before any empty state. "Not hydrated" and "empty" are different results.
- For persistence, start from stale or invalid stored input and assert the partialized fields and the removed state.
- Give the parser `unknown` input. Cover valid, malformed, optional, additive, date, identifier, enum, and sentinel cases that apply. A
  malformed successful response is a server-contract error, not a user validation error.

## Fixtures and Sensitivity

- `sites/arolariu.ro/tests/helpers/builders/` holds typed, deterministic builders for domain data, HTTP responses, auth, Azure, Server
  Actions, and stores. Use a small inline fixture when a builder would hide the point of the test.
- Use contrasting inputs for different branches. Avoid broad snapshots, `toBeDefined`, sleeps, and tests that only raise coverage.
- When coverage misses its threshold, add a missing behavior case. Never lower the threshold or exclude testable code.
- A test that passes alone but fails in a group leaks state. Reset the store, timer, or browser global it owns; do not add retries or order.

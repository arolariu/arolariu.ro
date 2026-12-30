# TypeScript Debugging Decisions

Use this after a TypeScript, React, Svelte, worker, or Node symptom has been captured. It points to the owner of each boundary. Website
paths are relative to `sites/arolariu.ro/src/`.

## Find the First Broken Boundary

| First symptom                             | Inspect first                                                                         | Prove                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Wrong or inaccessible React output        | Props, provider, loading or error branch, translation, and markup                     | The same public input gives the wrong role, name, or value                    |
| Stale callback or late state update       | Effect dependencies, refs, abort owner, cleanup, and promise order                    | A controlled rerender or unmount lets stale work win                          |
| Hydration flash or mismatch               | Server output, island props, browser reads, `hasHydrated`, and stored state           | State before hydration is treated as settled                                  |
| Server-only import or browser API failure | Directives and the full import graph                                                  | A client module imports server code, or server evaluation touches the browser |
| Server Action returns the wrong result    | Input guard, auth, request helper, status mapping, and parser                         | The exact request, status, and body reach the wrong branch                    |
| Stored entity returns or disappears       | Store action, `partialize`, hydration callback, adapter, and write order              | Known stored state merges or deletes wrongly                                  |
| Svelte value does not update              | `$state` owner, `$derived`, reads inside `$effect`, and singleton lifetime            | The dependency is missing or has the wrong owner                              |
| Svelte or SSR import crashes              | Module-scope code, `$app/environment`, and setup order                                | Browser work runs while the module loads                                      |
| Timer, frame, or listener leaks           | Setup, replacement, and teardown                                                      | One lifecycle creates two resources or keeps one                              |
| Worker call hangs or rejects late         | Boot handshake, abort race, timeout, restart, and cloneable data                      | One event order blocks the state                                              |
| Tool works by hand but not in a worker    | Worker URL, working directory, config lookup, and platform spawn wrapper              | The two processes resolve different files                                     |
| Import, type, or build failure            | The nearest `tsconfig`, Vite and Vitest aliases, package exports, and generated files | The code is valid in one graph and not in another                             |

A toast, an empty state, or a timeout is usually an effect. Rule out the earlier parser, state, or import step first.

## React

- Start from the accessible tree. A wrong role or name may be the defect itself; switching to a test ID hides it.
- Four causes look alike: a missing dependency reads old state, an unstable dependency restarts work, a late resolution still commits after
  cleanup, or Strict Mode exposes a resource that cannot be recreated.
- Aborts from cleanup or a newer request are normal in every environment. They must not reach the user or allow a late state write.
- Styling does not disable a composed non-native button. `packages/components/src/components/ui/button.tsx` shows the semantics to keep.

## Server, Client, and Actions

- Decide where code runs from its importers, not from its name. The
  [server/client decision table](../../react-server-component/references/server-client-decision-table.md) owns the boundary. Do not fix a
  graph by making a private helper `"use server"` or by moving a whole page to the client.
- For hydration, compare three things separately: the initial HTML, the first client render, and the state after hydration.
- Follow a Server Action in order: input guard, auth, request helper, status mapping, parser, result. `types/invoices/transport.ts` owns
  wire validation, and `lib/utils.server.ts` owns result and error mapping. A cast or a partial object only moves the failure into the UI.

## Stores and Persistence

- Read the owning store first. Invoices and merchants use the entity factory; scans and preferences have their own contracts.
- Seed one stored record with the stale or invalid field, run the real adapter and merge, and observe `hasHydrated`, stored fields,
  in-memory selection, and selector output separately.
- Do not clear the user's storage as a general fix.

## Svelte

- An `$effect` reruns only for values it read last time, so a read that looks unused may be what makes it work.
- The CV theme is a singleton created on import. Guard browser access with `$app/environment`. A second mount of a layout singleton can
  duplicate global listeners.
- `UptimeBar.svelte` has a fixed server width and a client `ResizeObserver`. Debug first markup, resize, and tooltip separately.

## Workers

A worker bug belongs to one of four contracts: loading and construction, the boot handshake, a call (serialization, timeout, abort,
correlation), or disposal and restart. Reproduce the earliest one that fails. `workers/host/raceWithSignal.ts` owns the race between a
result and an abort.

For the Node workers in `scripts/workers/`, separate the step table from thread loading and from the external tool. A passing test of one
does not prove the others.

## Modules and Configuration

| Failure                                                 | Check                                                                                                                           |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| An alias works in the editor but not in a test or build | TypeScript paths against Vite, Vitest, and package exports                                                                      |
| A `$app/*` import fails in a unit test                  | The project's plugin, browser conditions, and virtual-module mappings                                                           |
| A public package import is missing                      | `packages/components/src/index.ts`, the package exports, and the built entry together                                           |
| A type changed after code moved                         | Exported signature, literal inference, discriminants, and `satisfies`                                                           |
| Generated files are missing                             | Run `npm run generate -- artifacts i18n`. Never edit generated output                                                           |
| `sites/arolariu.ro/messages/en.d.json.ts` is stale      | Next.js writes this ignored file when it loads `next.config.ts` for `dev`, `build`, or `typegen`; the generate command does not |
| Optional or indexed access differs between projects     | The merged `tsconfig`; strict flags differ between the website and CV                                                           |

Do not fix a module error with a second barrel, a broad alias, a copy, `any`, or a module mock.

## Prove the Fix

Use the same input and assertion with and without the correction, at the boundary that owns the defect. The
[TypeScript test decisions](../../code-unit-test/references/typescript-tests.md) list a live test for each boundary, and only an external
edge may be replaced.

# TypeScript Refactor Decisions

Use this for TypeScript, React, Svelte, worker, and Node refactors, after the current behavior is characterized. A test of the new internal
arrangement is not characterization; prefer assertions that stay useful after the old files disappear.

## What Must Not Change

- Rendered HTML, loading, error, and empty states, focus, keyboard order, accessible names, and reduced motion.
- Localized copy, message keys, metadata, URL state, and navigation.
- Props, hook results, exported types, discriminants, defaults, callback arguments, and errors.
- Server data, auth and ownership checks, transport parsing, status mapping, and spans.
- Async order, aborts, cleanup, and the first client render.
- Stored fields, in-memory fields, merge behavior, and `hasHydrated`.
- Svelte render mode, rune dependencies, singleton lifetime, and global listener ownership.
- Worker location, cloneable input and result, working directory, step order, and platform behavior.
- Package entry points, barrels, and stylesheet loading.

## Decisions with Another Owner

- Which artifact owns a piece of website code: the [Frontend Expert](../../../agents/frontend-expert.agent.md).
- Server or client: the [server/client decision table](../../react-server-component/references/server-client-decision-table.md).
- Local state, Context, URL, or Zustand: [state placement](../../react-client-store/references/state-placement-decision-table.md). Moving
  state to a new store, or changing a stored shape, is an architecture change that needs approval.
- Moves across a route, package, or site: [dependency boundaries](dependency-boundary-decisions.md).

Behavior, directives, and imports decide ownership. A `use*` filename does not make a Hook, and a folder under `lib/actions` does not make a
Server Action.

## React

- When you extract a client island, compare the transitive imports before and after adding `"use client"`. Move only code that needs the
  client, pass the smallest serializable props, and keep auth and ownership checks on the server.
- When you extract a Hook, leave the markup in the component. Preserve dependencies, cleanup, abort ownership, and stable callbacks.
- `DialogContext.tsx` splits state from actions and uses a ref, so a stable callback reads the latest payload. Merging the contexts, or
  adding the payload to the dependencies, changes rerender behavior.
- `scansStore.tsx` has a lifecycle that `createEntityStore.ts` does not cover. Do not generalize it only to remove lines.

## Component Library

A component moves with its test, story, and CSS Module, and its export from `packages/components/src/index.ts`. A passing local test does
not prove that the export is reachable. `button.tsx` with its sibling files shows the full set; `async-boundary.tsx` is the example without
styles. Do not replace Base UI state or focus behavior with classes.

## Styles, Copy, and Metadata

- Keep the class order, focus styles, theme variables, and reduced-motion rules of the moved markup. Animation names and custom properties
  may have other consumers.
- Status-site `SegmentTooltip` computes its own viewport flip. Do not fold it into the generic `Popover`.
- Keep the same message keys in `en`, `ro`, and `fr`. Do not rename keys as cleanup.
- Keep metadata in the server route and build it with the shared helper.

## Svelte

- Both Svelte sites are standalone. Do not add `@arolariu/components`, a website alias, or another workspace package to remove duplication.
- Move a decision to plain TypeScript only when it has no rune, lifecycle, or DOM ownership. `keyboardShortcuts.ts` and `pageLogic.ts` in
  the status site's `src/lib/routes/` are the live examples: the route keeps the bindings, and the function receives and returns all state.
- Before moving a rune hook, characterize its `$effect` reads, cleanup, and server fallback values.
- Moving a component between folders updates every consumer and its test in the same step.

## Types and Modules

- Compare the exported type before and after the move: return type, readonly input, optionality, literal members, generic inference, and
  callback parameters.
- Keep `satisfies` where consumers rely on literal keys. An explicit `Record<string, ...>` annotation loses them.
- A type that moves across a barrel can create a runtime cycle unless its import is type-only.
- Do not use `any`, a broad assertion, or `!` to make a move compile, and do not make an internal symbol public to shorten an import.
- Keep default exports where the framework needs them: pages, layouts, configuration, and worker entry points.
- Keep `types/invoices/transport.ts` as the runtime parser. Do not replace validation with a cast or a second expression.

## Workers and Node

`scripts/workers/lint.worker.ts` separates the step table from execution, and `shell.ts` owns platform spawning. A move across them needs a
test of the table and a run of the affected process; one does not replace the other. Dynamic configuration imports must keep their module
format, export shape, and resolution base.

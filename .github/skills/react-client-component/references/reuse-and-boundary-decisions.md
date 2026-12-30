# Reuse and Boundary Decisions

Use this before you create or move a component. Website paths are relative to `sites/arolariu.ro/src/`.

## Reuse Scope

| Signal                                                                        | Owner                                                  | Live example                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| It knows one route's types, actions, messages, or layout                      | The route's `_components/`, `_cards/`, or `_dialogs/`  | `app/domains/invoices/_components/category/CategoryPicker.tsx` |
| Unrelated routes use it, but it still knows website navigation, auth, or copy | `components/`                                          | `components/Navigation.tsx`, `components/Footer.tsx`           |
| It knows no domain, and has reusable semantics and styling                    | `packages/components/`, only when the task asks for it | `packages/components/src/components/ui/button.tsx`             |

Prefer repeating a small route composition over a shared primitive that knows a domain. Search the current exports before you add a button,
dialog, empty state, loader, tooltip, or field.

## Boundary and State

- The [server/client decision table](../../react-server-component/references/server-client-decision-table.md) owns where code runs. Put
  `"use client"` on the smallest file that needs it. Do not add it only because the parent is a client component.
- The [state placement table](../../react-client-store/references/state-placement-decision-table.md) owns where state lives. A Context keeps
  state and actions typed, keeps provider values stable where consumers depend on it, and throws a clear error outside its provider.

## Render, Event, or Effect

| Behavior                                                      | Put it in                                                  |
| ------------------------------------------------------------- | ---------------------------------------------------------- |
| Filtered, sorted, paginated, or display values                | Render; memoize only for a structural or measured reason   |
| A submit, toggle, selection, or navigation by the user        | The event handler                                          |
| A subscription, a timer, or synchronizing the cookie or theme | An effect with complete dependencies and cleanup           |
| Data that a route request needs                               | The server, not a client effect                            |
| Data that a changing client value owns                        | `react-client-hook`, with protection against stale results |

`hooks/usePagination.tsx` shows derivation, `app/domains/invoices/_hooks/analysis/useAnalysisSubmission.tsx` shows timer cleanup and stale
results, and `app/_components/PreferencesSubscriptions.tsx` shows subscriptions. Never copy props into state to keep them in sync.

## Composition

1. Use the native element when it owns the behavior.
2. Otherwise use the exported primitive. Compose it with `render`; `asChild` no longer exists. Set `nativeButton={false}` when a button
   renders a non-button element, and style a real link with `buttonVariants()`.
3. For library work, follow the [component instructions](../../../instructions/components.instructions.md): Base UI composition, the React
   19 `ref` prop, and a test, story, stylesheet, and barrel export for each component.
4. Expose a `ref` only when consumers need the node.

A different element, keyboard contract, ref target, or public prop is a behavior change. Read every consumer first.

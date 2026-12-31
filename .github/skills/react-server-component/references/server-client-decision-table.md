# Server/Client and Data Ownership Decisions

Use this resource before selecting a page boundary. Live source has authority; the table narrows the inspection needed rather than replacing
it. [RFC 1007](../../../../docs/rfc/1007-advanced-frontend-patterns.md) owns the server-first rule.

## Rendering boundary

| Signal                                                                         | Default owner                                                          | Evidence to inspect                                                                                                 | Avoid                                                                     |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Route shell, layout, metadata, server config, cookies, or initial request data | Server `page.tsx` / `layout.tsx`                                       | `sites/arolariu.ro/src/app/layout.tsx`, `sites/arolariu.ro/src/app/about/page.tsx`                                  | Adding `"use client"` to make one descendant interactive                  |
| Hooks, browser APIs, event handlers, client contexts, animation state          | Smallest `island.tsx` or route-local client component                  | `sites/arolariu.ro/src/app/about/island.tsx`, `sites/arolariu.ro/src/app/domains/invoices/view-invoices/island.tsx` | Moving server fetching, secrets, or raw provider payloads into the island |
| Pure presentational child with serializable props                              | Keep server-compatible unless its consumer boundary requires otherwise | `packages/components/src/components/ui/card.tsx`                                                                    | A client directive with no client-only reason                             |
| Shared application providers                                                   | One explicit client boundary beneath the root layout                   | `sites/arolariu.ro/src/app/providers.tsx`                                                                           | Recreating providers in each route                                        |

The island threshold is a concrete client requirement, not page complexity. Split below the page whenever only one subtree needs
interaction.

A missing `"use client"` proves nothing by itself, so trace imports in both directions. The
[React server catalog](../../../instructions/references/react-server.md) defines server-only, server-compatible, and client-bundled code.

## Data and mutation ownership

| Need                                                                                          | Choose                                                                                | Live pointer / check                                                                                                        |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Request-time data, cookies, locale, feature flags, secrets, or initial authenticated snapshot | Server Component calling a private `server-only` helper                               | `sites/arolariu.ro/src/app/layout.tsx`; `sites/arolariu.ro/src/lib/actions/storage/fetchConfig.ts`                          |
| Mutation or authenticated API call initiated by the client                                    | Existing/new `"use server"` action through `react-server-action`                      | `sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.ts`; `sites/arolariu.ro/src/lib/utils.server.ts` |
| Browser-only stream, worker, clipboard, observer, or device API                               | `react-client-component` for markup; `react-client-hook` for reusable lifecycle logic | `sites/arolariu.ro/src/app/playground/workers/island.tsx`; `sites/arolariu.ro/src/hooks/useScrollToTop.tsx`                 |
| Bookmarkable/shareable filters, sort, view mode, or pagination contract                       | URL search params                                                                     | `sites/arolariu.ro/src/app/domains/invoices/view-invoices/_hooks/useInvoiceFilters.tsx`                                     |
| Ephemeral interaction owned by one component                                                  | Local state                                                                           | `sites/arolariu.ro/src/app/domains/invoices/_dialogs/DeleteInvoiceDialog.tsx`                                               |
| State shared by one mounted subtree                                                           | Context                                                                               | `sites/arolariu.ro/src/app/domains/invoices/create-invoice/_context/CreateInvoiceContext.tsx`                               |
| Existing cross-route client cache/preferences                                                 | Existing Zustand store, after inspecting its hydration contract                       | `sites/arolariu.ro/src/stores/`; use the `react-client-store` skill                                                         |

The [state placement table](../../react-client-store/references/state-placement-decision-table.md) owns the full order for client state.

Do not create a Server Action merely to share server-owned data with a Server Component: `"use server"` makes the export RPC-callable.
Client fetch is appropriate only when the browser must own the lifecycle and live code already exposes a safe browser transport boundary.

## Trust and serialization boundary

- Treat `response.json()` as `unknown`. Route it through the established parser before rendering or passing it to an island. The invoice
  boundary is `sites/arolariu.ro/src/types/invoices/transport.ts`.
- Pass only the smallest React-serializable contract across the RSC boundary. Never pass functions, class instances with behavior,
  request/response objects, secrets, or caught `Error` objects.
- Preserve intentional data normalization such as parsed dates; confirm that the same type crosses a current page/island boundary before
  copying it.
- Server Action failures remain typed results owned by `react-server-action`. Map them to not-found, forbidden, retryable error, or inline
  state at the consuming route boundary.

## Suspense and segment boundaries

| Condition                                                                    | Boundary                                              |
| ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| The whole segment waits on asynchronous work and needs a navigation fallback | Segment `loading.tsx`                                 |
| One slower subtree can stream independently                                  | Local `<Suspense>` with a shape-matched fallback      |
| A render/data failure should offer segment recovery                          | Client `error.tsx` receiving `error` and `reset`      |
| A known absent dynamic resource                                              | `notFound()` plus route `not-found.tsx`               |
| Successful empty collection                                                  | Normal page/island empty state, not an error boundary |

Inspect `sites/arolariu.ro/src/app/loading.tsx`, `sites/arolariu.ro/src/app/error.tsx`,
`sites/arolariu.ro/src/app/domains/invoices/view-invoices/page.tsx`, and
`sites/arolariu.ro/src/app/domains/invoices/view-invoice/[id]/not-found.tsx`. Do not add every boundary mechanically.

## Authentication ownership

`sites/arolariu.ro/src/proxy.ts` is the live middleware boundary and protects only paths that start with `/admin`, through its own path
check. Other established routes also model guest/public behavior in server code, for example
`sites/arolariu.ro/src/app/domains/invoices/view-invoice/[id]/page.tsx`, while `sites/arolariu.ro/src/app/auth/page.tsx` performs a server
redirect for an already authenticated user.

Therefore:

- inspect `sites/arolariu.ro/src/proxy.ts` before making any auth assumption;
- preserve existing guest/public behavior when the task does not change it;
- do not add ad hoc client-side authorization;
- invoke `react-auth` and stop for approval before changing the middleware or its matcher, access rules, redirect behavior, or data
  visibility.

## Observability boundary

Route rendering does not automatically justify a custom span. Reuse current instrumented action/transport boundaries such as
`sites/arolariu.ro/src/app/domains/invoices/_actions/invoices/fetchInvoice.ts`. If new telemetry is requested, inspect RFC 1001 and live
instrumentation helpers, keep sensitive values out of attributes, and do not duplicate a span already owned below.

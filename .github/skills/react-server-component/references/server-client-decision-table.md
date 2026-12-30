# Server/Client and Data Ownership Decisions

[RFC 1007](../../../../docs/rfc/1007-advanced-frontend-patterns.md) owns the server-first rule. This file owns how to apply it: which side
renders, who reads the data, and what may cross. Paths are relative to `sites/arolariu.ro/src/`.

## Rendering Boundary

| Signal                                                           | Owner                                        | Live example                                                            |
| ---------------------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------- |
| Layout, metadata, configuration, cookies, secrets, or first data | Server `page.tsx` or `layout.tsx`            | `app/layout.tsx`, `app/about/page.tsx`                                  |
| A Hook, handler, browser API, client Context, or animation state | The smallest `island.tsx` or route component | `app/about/island.tsx`, `app/domains/invoices/view-invoices/island.tsx` |
| Presentation with serializable props                             | Server-compatible, without a directive       | `packages/components/src/components/ui/card.tsx`                        |
| Application providers                                            | One client boundary under the root layout    | `app/providers.tsx`                                                     |

A client requirement decides the split, not the size of the page. When only one subtree needs the client, split below the page and keep the
page on the server.

A missing `"use client"` proves nothing by itself, so trace imports in both directions. The
[React server catalog](../../../instructions/references/react-server.md) defines server-only, server-compatible, and client-bundled code.
`app/domains/invoices/_components/homepage/FeatureItem.tsx` is an example of the last one: it has no directive, but a client module imports
it.

## Data and Mutations

| Need                                                                     | Use                                                                                                |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| A read that a Server Component, metadata function, or Route Handler owns | A private helper that imports `server-only`, such as `lib/actions/storage/fetchConfig.ts`          |
| A mutation or authenticated call that the browser starts                 | A `"use server"` action through `react-server-action`                                              |
| A stream, worker, clipboard, observer, or device API                     | `react-client-component` for markup, `react-client-hook` for reusable lifecycle                    |
| State                                                                    | The [state placement table](../../react-client-store/references/state-placement-decision-table.md) |

`"use server"` makes an export callable from any browser, so do not add it to let server code share a function. Fetch from the browser only
when the browser must own the lifecycle and a safe transport already exists.

## What May Cross

The React server catalog lists what may never cross to the client. In this website, also:

- parse unknown data before you render it or pass it on; `types/invoices/transport.ts` owns the invoice parsers;
- check that a normalized type, such as a parsed date, already crosses a current boundary before you copy it;
- map a failed action result to not-found, forbidden, retry, or an inline state in the route that uses it.

## Suspense and Segment Boundaries

| Condition                                               | Boundary                                               |
| ------------------------------------------------------- | ------------------------------------------------------ |
| The whole segment waits and navigation needs a fallback | `loading.tsx`                                          |
| One slower subtree can stream alone                     | A local `<Suspense>` with a fallback of the same shape |
| A failure should offer recovery                         | A client `error.tsx` that receives `error` and `reset` |
| A known resource is absent                              | `notFound()` with the route's `not-found.tsx`          |
| A successful result is empty                            | A normal empty state                                   |

Add only the boundaries the behavior needs.

## Access and Telemetry

- Access rules, redirects, and the middleware belong to `react-auth`. Preserve them, and never add an authorization check in client code.
- Rendering a route does not need its own span. Reuse the spans of the action or transport below it, and follow RFC 1001 for new ones.

# Website Reference Catalog

Owner: `.github/instructions/frontend.instructions.md`. This catalog holds `sites/arolariu.ro` detail that no RFC or instruction covers. It
does not define a workflow, and it does not restate TypeScript or React language rules or root safety policy. State and stores belong to
[RFC 1005](../../../docs/rfc/1005-state-management-zustand.md), Server Action results, transport, and dialogs to
[RFC 1007](../../../docs/rfc/1007-advanced-frontend-patterns.md), messages to
[RFC 1003](../../../docs/rfc/1003-internationalization-system.md), and page metadata to
[RFC 1004](../../../docs/rfc/1004-metadata-seo-system.md). React server/client execution boundaries live in `react-server.md` and
`react-client.md`; App Router framework mechanics live in `nextjs.md`.

## Clerk boundary

`sites/arolariu.ro/src/proxy.ts` is the Clerk middleware entrypoint and owns matcher-based route protection. The current matcher snapshot is
owned by `.github/skills/react-auth/examples/live-auth-surfaces.md`; verify it against live `src/proxy.ts`. Other routes retain server-owned
access decisions: `src/app/auth/page.tsx` redirects an already authenticated user, while invoice pages distinguish guest/public/shared/owner
access and Server Actions enforce their own applicable RPC policy.

Do not move those checks into Client Components or remove them merely because a route is not middleware-matched. Changing the matcher,
redirect behavior, guest/public visibility, ownership policy, or Server Action authorization is a security behavior change and requires
explicit approval.

## State escalation

The live store inventory is in
[RFC 1005 — Current store inventory](../../../docs/rfc/1005-state-management-zustand.md#current-store-inventory).

Promoting route-scoped Context state to a new Zustand store, or extending an existing store's persisted shape, requires proving that the
state is shared across unrelated client branches or must persist globally. RFC 1005 lists the order of state owners and the approval that a
new store needs.

`DialogContext.tsx` (`sites/arolariu.ro/src/app/domains/invoices/_contexts/`) is the established Context pattern for state that a route
subtree shares but the rest of the site does not need.

## Message drift

The About hub (`src/app/about/page.tsx`) reads its metadata from `shared.legacy.about.metadata` because `pages.about.hub` has no `metadata`
object, and `src/presentation/ForbiddenScreen.tsx` reads `shared.legacy.common.states.forbidden`. Treat these `shared.legacy` reads as
drift, not as the location for new route copy.

## Observability

Server Actions of the invoice domain wrap their body in `withSpan("api.actions.<domain>.<action>", ...)` from
`src/instrumentation.server.ts` and report steps with `addSpanEvent` and `logWithTrace`; see `fetchInvoices.ts`. Cross-cutting actions are
not uniformly wrapped. For a newly instrumented boundary, follow RFC 1001 rather than assuming existing coverage or adding a parallel
logging mechanism.

## CSS Modules and shared component rules

Route and component styles use colocated CSS/SCSS Modules (`island.module.scss`, `Hero.module.scss`) imported as `styles` and applied
through bracket access (`styles["page"]`) because `noPropertyAccessFromIndexSignature` is enabled — `styles.page` does not compile. Shared,
domain-agnostic primitives are imported from `@arolariu/components` (for example `Separator` in `Hero.tsx`); do not recreate a primitive
that already exists there, and do not add inline style objects outside the React Email templates in `emails/`.

## Tests

`sites/arolariu.ro/tests/README.md` explains which Vitest project and setup a test needs. Reuse the builders in
`sites/arolariu.ro/tests/helpers/builders/` instead of inlining fixture objects.

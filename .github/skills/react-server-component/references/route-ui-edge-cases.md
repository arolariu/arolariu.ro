# Route, Hydration, and URL Edge Cases

Open this only for loading, error, empty, or not-found behavior, hydration, URL parameters, or route accessibility and layout. Paths are
relative to `sites/arolariu.ro/src/`.

## Loading, Error, Empty, and Not Found

- The root layout owns the single `main` landmark. A loading fallback must not add another one, and should match the final geometry.
- `Skeleton` is decorative. Hide it with `aria-hidden="true"` and give it no role or label. To announce loading, use a status region that is
  mounted before loading starts, and test it.
- Every `error.tsx` logs with its own file prefix and renders `app/_components/RouteErrorContent.tsx`, which owns the alert region, copy,
  digest, and retry. Pass `scope` for a segment; the root boundary leaves it out. Reuse that component.
- An empty result is a success with an explanation and a next step.
- Use not-found only for the established absence, with localized copy and a suitable way back.

## Hydration

- The server and the first client render must agree on locale, theme structure, and data. `app/layout.tsx` hands them to
  `app/providers.tsx`.
- Never read `window`, storage, media queries, or a persisted store while a Server Component renders.
- Show a stable loading shape until the store reports `hasHydrated`. Do not guess from an empty array.
- `suppressHydrationWarning` on the root is not a general fix. Find the value that differs and resolve it in the client.

## URL Parameters

- Treat every parameter as untrusted. Validate enum members, finite numbers, dates, repeated and empty values, and impossible ranges before
  use. The `cat` parameter in `app/domains/invoices/view-invoices/_hooks/useInvoiceFilters.tsx` shows the pattern: it checks membership and
  has a test for invalid values.
- Keep unrelated parameters in a partial update, drop defaults on purpose, and choose `push` or `replace` for the history you want.

## Accessibility and Layout

- Keep a meaningful heading order and native links and buttons.
- After an action changes the route content, move focus deliberately or use a live region. Do not announce static content again.
- Check narrow and wide layouts, zoom, long translated text, both themes, visible focus, and reduced motion.
- Use the segment's SCSS or CSS Module. For a data-driven value, use an existing CSS variable, or ask when no compliant pattern exists.

## New Public Route

Besides the page, update the navigation that links to it, its messages and metadata, and the static `app/sitemap.xml`. Do not change
`robots.txt`, the manifest, or `next.config.ts` as a side effect.

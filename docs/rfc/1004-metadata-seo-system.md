# RFC 1004: Metadata and SEO System

- **Status**: Implemented
- **Date**: 2025-12-25
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `sites/arolariu.ro/src/metadata.ts`, `sites/arolariu.ro/src/app/`
- **Related RFCs**: [RFC 1003](./1003-internationalization-system.md)

## Summary

`src/metadata.ts` holds the metadata of the whole site. A page calls `createMetadata` with a localized title and description, and the helper
merges them into the site-wide object. The page, Open Graph, and Twitter then use the same text.

## Context

Search engines and social networks read several copies of the same facts: a page title, an Open Graph title, a Twitter title, and more.
Copies written by hand drift apart, and every page would have to repeat the icons, the robots rules, and the social defaults.

## Decision

1. The `metadata` object in `src/metadata.ts` is the only base: title template, description, application identity, icons, manifest, robots,
   canonical URL, and social defaults. Change it only when the change is meant for the whole site.
2. Pages and layouts build their metadata with `createMetadata` and pass only what differs.
3. Titles and descriptions are typed, localized messages. RFC 1003 owns their schema.
4. Metadata is generated on the server.
5. `robots.txt` and `sitemap.xml` are static files that we edit by hand.

## Consequences

- A page writes its title and description once. The helper's type rejects a separate title or description for Open Graph and Twitter.
- Every page keeps the site root as its canonical and Open Graph URL until it overrides `alternates` and `openGraph.url`. No page does so
  today.
- The home page exports no metadata, so it shows the English base object in every locale.
- A new public route needs a manual entry in `sitemap.xml`.

## Working with it

### Localized page metadata

```tsx
import type {Metadata} from "next";
import {getLocale} from "next-intl/server";
import {getTranslations} from "next-intl-selector/server";
import {createMetadata} from "@/metadata";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  const locale = await getLocale();

  return createMetadata({
    locale,
    title: t((messages) => messages.pages.invoices.landing.metadata.title),
    description: t((messages) => messages.pages.invoices.landing.metadata.description),
  });
}
```

The site-wide title template adds `| arolariu.ro` to every page title, so leave the site name out of the message.

### What the helper merges

`createMetadata` starts from the base object and applies the fields you pass. The title and description go to the page, Open Graph, and
Twitter. `openGraph` and `twitter` are merged field by field, so a partial override keeps the other defaults:

```tsx
return createMetadata({
  locale,
  title,
  description,
  openGraph: {
    images: [{url: "/images/example.png"}],
  },
});
```

Every other field replaces the base value as a whole. If you pass `robots` or `alternates`, pass the complete object.

### Locale fields

| `locale` argument | `openGraph.locale` | `openGraph.alternateLocale` |
| ----------------- | ------------------ | --------------------------- |
| none              | `en_US`            | `["ro_RO"]`                 |
| `en`              | `en`               | `en_US`                     |
| `ro`              | `ro`               | `ro_RO`                     |
| `fr`              | `fr`               | `en_US`                     |

French has no regional code yet. To add one, extend the map inside `createMetadata` and its tests.

### Metadata that depends on a route parameter

The invoice pages use fixed, localized text, so no page reads a parameter in `generateMetadata` today. A page that needs one awaits it
first:

```tsx
export async function generateMetadata(props: Readonly<PageProps<"/domains/invoices/view-invoice/[id]">>): Promise<Metadata> {
  const {id} = await props.params;
  // Load the resource through the same access check and parser as the page.
  return createMetadata({title: id});
}
```

- Apply the page's own access, validation, and not-found rules before a resource name reaches the title. A visitor without access must not
  learn that name.
- Never put raw error text or private invoice data into metadata.
- Use public, stable URLs for images.

### Static metadata

Export a static object only when a route depends on neither the locale nor the request. `app/global-not-found.tsx` is the only case: Next.js
renders it outside the root layout, so it carries its own small object instead of calling the helper.

```tsx
export const metadata: Metadata = {
  title: "arolariu.ro | 404",
  description: "Page not found.",
};
```

### Robots and sitemap

Both files live in `src/app/`. `robots.txt` allows everything except `/private/` and points to the sitemap. `sitemap.xml` lists each URL.
The `robots` field of the base object is separate: it sets the robots `<meta>` tag of each page.

### Tests

`src/metadata.test.ts` covers the base object, the merge rules, and the locale fields. Extend it when you change the helper.

## References

- `sites/arolariu.ro/src/metadata.ts`
- `sites/arolariu.ro/src/app/robots.txt` and `sites/arolariu.ro/src/app/sitemap.xml`
- [Next.js: metadata and OG images](https://nextjs.org/docs/app/getting-started/metadata-and-og-images)

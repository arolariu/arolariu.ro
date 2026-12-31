# Internationalization Guide

The website uses `next-intl` for request/provider behavior and `next-intl-selector` for typed message access. RFC 1003 owns the
architecture; live messages, generated declarations, and consumers own current behavior.

## Message files

```text
sites/arolariu.ro/messages/
├── en.json
├── ro.json
├── fr.json
└── en.d.json.ts   # generated locally by next-intl; gitignored
```

- `en.json` is the source schema.
- `ro.json` and `fr.json` must contain the same key structure.
- `en.d.json.ts` is generated from `en.json` by next-intl's `createMessagesDeclaration` (configured in `next.config.ts`) when `next dev`,
  `next build`, or `next typegen` loads the config. It is gitignored and must not be edited by hand.
- User-visible text belongs in messages, including accessibility labels, errors, empty/loading states, metadata, and email copy.

## Server usage

```tsx
import {getTranslations} from "next-intl-selector/server";

export default async function Page(): Promise<React.JSX.Element> {
  const t = await getTranslations();
  return <h1>{t((messages) => messages.pages.home.title)}</h1>;
}
```

Use the server import in Server Components, layouts, Route Handlers, private server helpers, and metadata generation.

## Client usage

```tsx
"use client";

import {useTranslations} from "next-intl-selector";

export function ButtonLabel(): React.JSX.Element {
  const t = useTranslations();
  return <span>{t((messages) => messages.shared.invoices.invoiceHeader.buttons.save)}</span>;
}
```

Do not use the retired string-namespace shape such as `useTranslations("Footer")` for new code.

## Metadata messages

Current locale files use nested `metadata` objects:

```json
{
  "pages": {
    "invoices": {
      "landing": {
        "metadata": {
          "title": "...",
          "description": "..."
        }
      }
    }
  }
}
```

Use the same path in all locales, select it with `next-intl-selector/server`, and pass values to `createMetadata`. `__metadata__` is not a
supported alternate schema.

## ICU messages

Use ICU for variables and language-dependent branches:

```json
{
  "selected": "{count, plural, =0 {No items selected} one {# item selected} other {# items selected}}"
}
```

Keep variable names identical in each locale. Prefer plural/select/date/time formatting to concatenating translated fragments.

## Dates, numbers, and relative time

Most Client Components format dates and amounts with the helpers in `src/lib/utils.generic.ts` (`formatDate`, `formatCurrency`,
`formatAmount`) and the locale from `useLocale`; a few use `useFormatter`. No current code calls `getFormatter`; use it when a Server
Component needs formatting. Do not call or await a client Hook from server code.

The request configuration in `src/i18n/request.ts` owns locale validation, dictionary loading, and the configured time zone. It reads the
locale from the `locale` cookie (default `en`; only `en`, `ro`, and `fr` are supported, and any other value throws). The
`PreferencesSubscriptions` client component sets that cookie through the `setCookie` Server Action when the stored locale changes, and then
calls `router.refresh()` so the server renders the page in the new language. The time zone is `Europe/Bucharest`.

## Adding or changing messages

1. Find the nearest existing domain/shared namespace.
2. Add the same key and ICU variables to `en`, `ro`, and `fr`.
3. Use a typed selector callback at the consumer, so that `npm run typecheck` fails on a wrong key. Paths built at runtime with
   `selectorFromPath` and the string paths in email templates escape that check.
4. Run `npm run generate:i18n`. It compares the `ro` and `fr` keys with `en`, adds missing keys as empty strings, and then exits with code
   1, so translate the new values and rerun. It does not flag values left empty. It also fails when `ro` or `fr` has a key that `en` lacks.
   `npm run doctor` reports the same differences without changing a file. The `en.d.json.ts` declaration is separate: a running `next dev`
   rewrites it on save, and `npm run typecheck` from `sites/arolariu.ro` regenerates it without a server.
5. Test every changed ICU branch and user-visible state.
6. Inspect metadata/email/accessibility consumers when their schema changes.

Do not copy a message into a second namespace solely to shorten a selector. Move/rename keys only as an explicit schema migration with all
consumers and locales updated together.

To delete a key, remove it from all three files in the same change. No check reports a key that nothing reads, so search for its path first,
including `selectorFromPath` calls and the email templates.

A new language needs more than a dictionary, because the code repeats the list of locales. Extend all of these under `sites/arolariu.ro/`:

- `src/app/globals.ts`, `src/i18n/request.ts`, and `src/app/global-error.tsx`;
- `src/app/providers.tsx` for the Clerk texts, `src/metadata.ts` for the Open Graph region, and `src/lib/calendarLocale.ts` for the
  calendars;
- `src/stores/preferencesStore.ts` and the pickers in `EULA.tsx`, `SettingsAppearance.tsx`, and `Commander.tsx`;
- `src/types/emails.ts` and `emails/_lib/i18n.tsx`;
- `.storybook/preview.tsx` and `.storybook/decorators.tsx`.

At the repository root, extend the generator (`scripts/commands/generate/i18n.ts`) and the check behind `npm run doctor`
(`scripts/inspection/frontend.ts`).

## Client bundle behavior

The root layout currently loads one complete selected locale dictionary and passes it to the client provider. Do not claim that unused keys
are tree-shaken or quote static locale sizes without a current measured build.

`app/global-error.tsx` is the exception. It replaces the root layout, so no request locale reaches it: it takes the language from
`navigator.language`, falls back to English, and loads that dictionary in the browser.

Reducing that handoff would require a new loading/provider contract and bundle evidence.

## Server Actions

`"use server"` exports are browser-callable RPC even though their implementation runs on the server. Validate browser input, derive identity
server-side, authorize independently, and translate only the user-visible result. Never accept a caller-provided JWT as proof of identity.

## Testing checklist

- selector path compiles against generated declarations;
- all locale files have identical key/leaf structure;
- ICU variables and branches match across locales;
- visible copy and accessible names render correctly;
- metadata selectors feed `createMetadata`;
- no machine identifier, metric label, route, or provider code is translated;
- a deleted key has no reader left, runtime-built paths and email templates included;
- the generated declaration is regenerated locally and never hand-edited or committed.

## References

- [RFC 1003](../rfc/1003-internationalization-system.md)
- [RFC 1004](../rfc/1004-metadata-seo-system.md)
- `sites/arolariu.ro/src/i18n/request.ts`
- `sites/arolariu.ro/src/app/layout.tsx`
- `sites/arolariu.ro/src/app/providers.tsx`
- `sites/arolariu.ro/src/app/_components/PreferencesSubscriptions.tsx`
- [Email templates](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/emails/readme.md)
- `sites/arolariu.ro/messages/`

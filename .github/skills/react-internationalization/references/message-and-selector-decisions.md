# Message and Selector Decisions

Use before editing message artifacts. [RFC 1003](../../../../docs/rfc/1003-internationalization-system.md) owns the message system, and
[RFC 1004](../../../../docs/rfc/1004-metadata-seo-system.md) owns page metadata.

## Artifact ownership

| Artifact                           | Owner / rule                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| English message schema             | `sites/arolariu.ro/messages/en.json`                                                                                  |
| Romanian and French values         | `ro.json` and `fr.json`, identical key shape                                                                          |
| Generated message declaration      | next-intl declaration generation configured from `en.json`; gitignored, absent in a fresh checkout, never hand-edited |
| Server component/metadata selector | `getTranslations` from `next-intl-selector/server`                                                                    |
| Client component selector          | `useTranslations` from `next-intl-selector`                                                                           |
| Email translation                  | `emails/_lib/i18n.tsx` and `defineEmailTemplate`; use full message paths                                              |

## Key design

- Name keys for durable meaning (`title`, `emptyState`, `retry`) rather than position (`leftText`, `thirdLabel`).
- Keep route-only copy under the route namespace and cross-route copy under the existing shared namespace.
- A rename/move updates every locale and consumer atomically. The type check does not cover email templates or keys that `selectorFromPath`
  builds at runtime, so search for the full path.
- An object in one locale cannot be a string in another.
- Live dictionaries and selectors use nested `metadata` keys.

## ICU contract

For each locale, preserve:

- the same argument names;
- compatible plural/select branches;
- the same rich-text tag names;
- values of the type expected by the typed selector/translator.

Translate sentence structure around variables; do not concatenate localized fragments. Test zero/one/other and select branches that affect
meaning.

## Fallback and failure behavior

The live request configuration defaults a missing locale cookie to English and throws for unsupported locale values. Email translation also
defaults to English. Missing message keys are not an approved content fallback.

Changing default locale, unsupported-locale handling, or missing-message fallback is public behavior and requires explicit approval plus
server/client/email tests.

## Generation behavior

The repository i18n generator treats English as the source key set and writes missing Romanian/French paths with empty-string leaves. A run
that adds keys exits with code 1 and skips the generators after it. It never removes keys: a Romanian/French key absent from English (for
example after a rename or removal) makes the current or a later run fail with `TranslationSyncFailed` ("extra keys"), so delete renamed or
removed keys manually in every locale. Therefore:

1. update all locales before generation when possible;
2. run the canonical command from root guidance;
3. inspect all locale mutations;
4. replace every empty placeholder with a real translation;
5. rerun until no missing keys remain, then verify that the change adds no `""` leaf to `ro.json`/`fr.json`, which already contain some
   (neither the generator nor `npm run doctor` flags empty values);
6. refresh/compile the generated declaration through the configured next-intl mechanism.

Do not copy command spellings from an RFC; root guidance owns current commands.

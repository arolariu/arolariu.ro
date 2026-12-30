# Message and Selector Decisions

[RFC 1003](../../../../docs/rfc/1003-internationalization-system.md) owns the files, the locale choice, the selector imports, the steps to
change a message or add a language, and the formatting rules. [RFC 1004](../../../../docs/rfc/1004-metadata-seo-system.md) owns page
metadata. This file covers what goes wrong in practice. Paths are relative to `sites/arolariu.ro/`.

## Design the Key

- Name the meaning (`title`, `emptyState`, `retry`), not the position (`leftText`).
- Keep route copy in the route's namespace and cross-route copy in the existing shared one.
- A key is an object in every locale or a string in every locale.
- Translate the whole sentence around its variables. Do not join fragments. Keep the same argument names, value types, plural and select
  branches, and rich-text tags in every locale.

## Generator Behavior

`scripts/commands/generate/i18n.ts` compares Romanian and French with English.

- It writes a missing key as an empty string, and it then counts that empty string as present. A clean second run does not prove that
  anything was translated, and `npm run doctor` does not report empty values either. Check your own diff for `""`.
- It never removes a key. A Romanian or French key that English no longer has makes every run fail with `TranslationSyncFailed`, so delete
  renamed and removed keys by hand in all three files.
- `messages/en.d.json.ts` is not its output. Next.js writes that ignored file, and it does not exist in a fresh checkout.

## Emails

Templates render outside the React providers. They use `emails/_lib/i18n.tsx`, `defineEmailTemplate`, and full message paths. Never import
`next-intl-selector` there. The type check does not cover email keys, so search for the full path when you rename one.

## Fallback Is Public Behavior

A missing cookie means English, and an unsupported locale throws. Emails also default to English. A missing key is not an approved fallback.
Changing any of these needs approval, plus server, client, and email tests.

## Prove the Change

Select what applies:

- identical paths in all three files, and a current declaration: the `react.i18n` check of `npm run doctor`;
- real values in Romanian and French, with matching variables and tags;
- every plural or select branch you changed, including zero and one;
- the client selector through its provider, and the server selector and metadata through a type check;
- an email's subject, body, default locale, and interpolation: `emails/_lib/i18n.test.ts` and `emails/_registry.test.ts`;
- no leftover selector or key after a rename or removal.

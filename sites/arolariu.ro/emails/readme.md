# Email templates

React Email templates for the messages this site sends. Preview them with `npm run email` in `sites/arolariu.ro`.

## Write a template

[`accounts/WelcomeEmail.tsx`](accounts/WelcomeEmail.tsx) is a complete example.

1. Add the copy, including a `subject`, under one `emails.<name>` namespace in all three locale files.
   [RFC 1003](../../../docs/rfc/1003-internationalization-system.md) describes the steps.
2. Create the template with `defineEmailTemplate({namespace, render})` from `_lib/defineEmailTemplate.ts`. It picks the locale, loads the
   messages, and passes `{locale, t, props}` to `render`.
3. Give `t` complete message paths, such as `t(selectorFromPath("emails.welcome.greeting"), {name})`. The `namespace` only finds the
   `subject`. These paths are plain strings, so the type check does not catch a typo.
4. Set `PreviewProps` on the template for the preview.
5. Add the template to [`_registry.ts`](_registry.ts). Only registered templates can be sent.

## Layout and style

- Wrap the content in `EmailLayout` and build it from `EmailCard`, `BulletList`, `DonutChart`, `KeyValueTable`, and `MetricsGrid`. Import
  all of them from `_components`.
- Style with inline `style` objects. Take colors, fonts, and brand values from `_components/brand.ts`, and shared text styles from
  `EmailParagraphStyles`, `EmailLinkStyles`, and `EmailHrStyles`.
- Use pixels. Most email clients do not support `rem` and `em` reliably.
- The logo is a remote image (`BRAND.logoUrl`), shown 140 pixels wide.

## Variants

When emails differ only in a few props, register one template several times with `variantProps` instead of writing a wrapper for each. The
reminders for 3, 7, 14, and 30 days without an upload share one template and differ in `daysWithoutUpload`.

- `variantProps` win over the props of the caller.
- The subject can use them too: `"It's been {daysWithoutUpload} days since your last invoice"`.

## Send an email

The `sendEmail` Server Action in `src/lib/actions/email/sendEmail.ts` sends a registered template for a signed-in user. It renders the
template and its subject in the locale given in the props, or in English.

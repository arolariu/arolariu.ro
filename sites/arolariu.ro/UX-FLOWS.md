# arolariu.ro - UX Flows

How people move through `sites/arolariu.ro`: which routes exist, who may open them, what the shared chrome does, how each journey unfolds,
and where the experience still has rough edges. It is the behavioral companion to the visual guide in
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).

| Read this alongside                    | For                                                          |
| -------------------------------------- | ------------------------------------------------------------ |
| [`PRODUCT.md`](PRODUCT.md)             | Who the site serves, its purpose, and the product principles |
| [`DESIGN.md`](DESIGN.md)               | Normative tokens, named rules, and Do's and Don'ts           |
| [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) | SCSS architecture, theming runtime, component patterns       |
| [`../../AGENTS.md`](../../AGENTS.md)   | Versions, commands, testing and security rules               |

## How this document was produced

- **Visual truth** is the live dev site (`https://dev.arolariu.ro`), build `1fce0ee1b` (footer: "Built on 2026-11-16"). Screenshots live in
  [`docs/screenshots/`](docs/screenshots/) and were captured with reduced motion enabled, so entrance animations are not shown.
- **Behavioral truth** is the source under `src/`, last checked on 2026-12-31 against commit `d8dd6f94` and the removal of unused components
  that followed it. That is well ahead of the screenshot build, so a capture can lag behind the code.
- **Authenticated screens** (scan upload, scan library, create, detail, edit, My Profile) cannot be captured on the live site without
  credentials. Their flows below are **source-grounded only**: they cite code and tests and carry no screenshots. Capturing them against a
  local Aspire environment with the seeded scenarios is a sensible follow-up.
- Everything here is descriptive. Where the code does not enforce a behavior, the document says so instead of promising it.

## Routes and access

Access is decided on the server, not by the edge matcher. The Clerk middleware in `src/proxy.ts` calls `auth.protect()` only for paths that
start with `/admin`; the app currently has no `/admin` pages. Every other gate is a server-page check or a per-action check.

| Route                                                       | Guest                                                                                                       | Signed in                                                                   |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `/`                                                         | Open                                                                                                        | Open                                                                        |
| `/about`, `/about/the-author`, `/about/the-platform`        | Open                                                                                                        | Open                                                                        |
| `/domains`                                                  | Open                                                                                                        | Open                                                                        |
| `/domains/invoices` (hub)                                   | Open; hero and feature calls to action adapt to sign-in state                                               | Open                                                                        |
| `/domains/invoices/view-invoices`                           | Open; an empty state and a guest greeting once the fetch resolves (see [Persistence](#persistence))         | Own invoices, statistics, live analysis once the fetch resolves             |
| `/domains/invoices/upload-scans`                            | Redirect to sign-in                                                                                         | Open                                                                        |
| `/domains/invoices/view-scans`                              | Redirect to sign-in                                                                                         | Open                                                                        |
| `/domains/invoices/create-invoice`                          | Redirect to sign-in                                                                                         | Open; sends you to upload scans if you have no ready scan                   |
| `/domains/invoices/view-invoice/[id]`                       | Only publicly shared invoices; otherwise the forbidden screen, or not-found when the invoice does not exist | Own invoices; any other one shows not-found (see [Known gaps](#known-gaps)) |
| `/domains/invoices/edit-invoice/[id]`                       | The forbidden screen (no redirect, no return path)                                                          | Own invoices; any other one shows not-found (see below)                     |
| `/my-profile`                                               | Redirect to sign-in                                                                                         | Open                                                                        |
| `/auth`                                                     | Sign-up and sign-in chooser                                                                                 | Redirect to `/`                                                             |
| `/auth/sign-in`, `/auth/sign-up`                            | Clerk sign-in and sign-up                                                                                   | Clerk handles the signed-in state                                           |
| `/acknowledgements`, `/privacy-policy`, `/terms-of-service` | Open                                                                                                        | Open                                                                        |
| `/playground/workers`                                       | 404 on every deployed build, staging included; renders only under a local `next dev` server                 | Same                                                                        |

Details that matter:

- **Redirect shape.** Protected pages redirect to `/auth/sign-in?redirect_url=<the page>`. The return hop after sign-in is owned by Clerk
  and is not verified here.
- **Public means publicly shared.** An invoice is public when its `sharedWith` list contains the reserved `LAST_GUID`. A missing invoice
  (API `404`) goes to `notFound()`: `fetchInvoice` keeps the HTTP status, and both pages branch on `error.status === 404`. Any other failed
  fetch, such as a `403` or a timeout, shows the forbidden screen. So does a soft-deleted invoice: both pages check `isSoftDeleted`, but the
  API answers `423` first.
- **Edit is owner-only through the API.** `edit-invoice/[id]` checks that the user is signed in and that `fetchInvoice` succeeds, and does
  not compare the owner identifier. The API read handler is written to admit public invoices and invoices shared with the caller too, but
  its owner lookup answers `404` first, so only the owner reaches the edit screen (see [Known gaps](#known-gaps)). Writes are scoped as
  well: the invoice (`PATCH`) and product (`PUT`) handlers read the invoice in the caller's own partition, and the merchant (`PUT`) handler
  accepts only a merchant the caller created, so only the owner's save succeeds.
- **The playground is not part of the product.** `/playground/workers` is `noindex`, is not linked from any navigation, and answers `404`
  unless `NODE_ENV` is `development` or `SITE_ENV` is `DEV` or `STAGING`. Deployed builds set `SITE_ENV` to `DEVELOPMENT` or `PRODUCTION`
  (the only values runtime configuration accepts), so the page answers `404` on dev.arolariu.ro as well as production and renders only under
  a local `next dev` server.
- **API routes** (`/api/health`, `/api/user`, `/api/auth/clerk`) are machine-facing: an aggregated health report, the current user (with a
  guest fallback), and a Clerk webhook.

## Global chrome

Every page is wrapped by the same shell. The root layout renders `ContextProviders`, the header, the page (or the EULA), the footer, and the
tracker (only after the EULA is accepted).

| Piece              | Behavior                                                                                                                                                                                                                     | Source                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Header             | Brand link, desktop navigation, authentication controls and the theme toggle; on mobile a hamburger menu replaces the desktop navigation.                                                                                    | `src/components/Header.tsx`             |
| Desktop navigation | Domains (Invoices: Upload Scans, View Scans, My Invoices) and About (The Platform, The Author). My Profile appears only when signed in.                                                                                      | `src/components/Navigation.tsx`         |
| Mobile navigation  | A toggle with `aria-expanded` and `aria-controls="mobile-navigation"`, an overlay, and a backdrop button that closes it.                                                                                                     | `src/components/Navigation.tsx`         |
| Footer             | Sibling sites (`cv`, `api`, `docs`, and a cross-link between `arolariu.ro` and `dev.arolariu.ro`), About and legal links, social links, build date and commit link.                                                          | `src/components/Footer.tsx`             |
| Commander          | Command palette, opened with Ctrl or Cmd plus K. Feature-flagged; the code default is on.                                                                                                                                    | `src/components/Commander.tsx`          |
| Toaster            | Global toast region with a localized close label; success, info and neutral toasts auto-dismiss after 5 s (`DEFAULT_CONFIRMATION_TIMEOUT_MS` in `src/lib/notify.ts`); errors, warnings and loading toasts stay until closed. | `src/app/_components/GlobalToaster.tsx` |
| Theme and font     | `next-themes` (light, dark, system) and an opt-in dyslexia-friendly font, remembered in `localStorage["selectedFont"]`.                                                                                                      | `src/contexts/FontContext.tsx`          |

![Mobile navigation drawer open on the home page](docs/screenshots/07-mobile-nav-open-light.webp)

### Keyboard and Commander

| Where          | Keys            | Result                                       |
| -------------- | --------------- | -------------------------------------------- |
| Anywhere       | Ctrl or Cmd + K | Open or close Commander (when enabled)       |
| Invoice domain | Ctrl or Cmd + N | Go to create invoice                         |
| Invoice domain | Ctrl or Cmd + U | Go to upload scans                           |
| Invoice domain | `?`             | Open the shortcut help                       |
| Invoice domain | Esc             | Close the open surface                       |
| Inline edits   | Esc             | Cancel an invoice item edit or a scan rename |

Invoice shortcuts are ignored while the user types in an input. Commander groups its commands as **Navigation**, **Theme** (light, dark,
system), **Language**, **Accessibility** (normal or dyslexic font), **Fun**, and **Links**. The Fun effects (Rainbow, Disco, Matrix) are
timed DOM effects and are not persisted.

![Commander palette open over the home page](docs/screenshots/16-commander-palette-desktop-light.webp)

## First visit and the EULA gate

The first thing a new visitor sees on **any** page is not the page. Until the `eula-accepted` cookie exists, the root layout renders the
EULA screen in place of the route's children. Header and footer stay visible; the analytics tracker does not mount yet.

```mermaid
flowchart TD
  A["Visitor opens any page"] --> B{"eula-accepted cookie present?"}
  B -- "no" --> C["EULA gate replaces the page"]
  C --> D["Pick a language: EN, RO or FR"]
  C --> E["Review terms, privacy and cookie sections"]
  E --> F["Toggle analytics cookies (recorded only; essential stays on)"]
  D --> G["Accept"]
  F --> G
  G --> H["Cookies written: eula-accepted and accepted-cookies"]
  H --> I["Tracker mounts, requested page renders"]
  B -- "yes" --> I
```

- The gate offers two cookie categories. **Essential** is always on. **Analytics** is optional and starts enabled; accepting stores the
  choice in the `accepted-cookies` cookie.
- The language select applies immediately: it updates the preferences store, which writes the `locale` cookie and refreshes the route (see
  [Internationalization](#internationalization)).
- While the cookie check resolves, the gate shows a shimmer placeholder instead of flashing the page.

![The EULA gate on first visit](docs/screenshots/01-eula-gate-desktop-light.webp)

## Home, About and Domains

These are the Persuade surfaces: first impression, credibility, and routing into the product.

```mermaid
flowchart LR
  Home["Home"] --> About["About"]
  Home --> Domains["Domains"]
  About --> Platform["The Platform"]
  About --> Author["The Author"]
  Domains --> Hub["Invoices hub"]
  Hub --> Up["Upload scans"]
  Hub --> View["View invoices"]
```

- **Home** is a thin server page whose client island (`src/app/island.tsx`) composes a hero, a technologies section (with the architecture
  card) and a features section over decorative background beams. The hero animates on load and the Technologies section reveals once on
  entering the viewport; About and The Platform sections reveal once when 100px inside the viewport. See [Known gaps](#known-gaps) for stale
  technology-card copy.
- **About** composes, in order, Hero, Mission, Values, Stats, Navigation, FAQ and CTA. The Author and The Platform are deeper dives; most
  Author sections re-trigger their reveal each time they scroll into view.
- **Domains** lists the product areas as service cards. Today there is one: the Invoice Management System.

![Home on desktop](docs/screenshots/02-home-desktop-light.webp)

![About page on desktop](docs/screenshots/08-about-desktop-light.webp)

![Domains overview](docs/screenshots/11-domains-desktop-light.webp)

## Signing in and returning

```mermaid
sequenceDiagram
  actor G as Guest
  participant P as Protected page
  participant S as Sign-in page
  G->>P: Open /domains/invoices/upload-scans
  P-->>G: Redirect to /auth/sign-in?redirect_url=/domains/invoices/upload-scans
  G->>S: Complete the Clerk sign-in
  S-->>G: Return to the requested page
```

- Sign-in and sign-up render Clerk's UI, localized through the app locale, behind a skeleton while it loads.
- `/auth` is a friendly chooser with sign-up and sign-in cards and short trust points; a signed-in user who opens it is redirected to `/`.
- The final "Return to the requested page" hop is Clerk behavior driven by `redirect_url`. It is not asserted by any test in this
  repository.

![Sign-in reached by a protected-route redirect](docs/screenshots/14-sign-in-redirect-desktop-light.webp)

## The invoice journey

This is the Operate surface: guests can look, signed-in users finish tasks. Atmosphere recedes; scanability and predictable next steps lead.

```mermaid
flowchart LR
  Hub["Invoices hub"] --> Up["Upload scans"]
  Up --> Scans["View scans"]
  Up --> Create["Create invoice wizard: select scans, details, review"]
  Scans -- "selection toolbar" --> Quick["Create-from-scans dialog: one invoice per scan, or one from all"]
  Quick --> List
  Create --> Detail["View invoice"]
  Hub --> List["View invoices"]
  List --> Detail
  Detail --> Edit["Edit invoice"]
  Edit --> Detail
  Detail --> Share["Share, export, analyze"]
```

Below `md`, every invoice route shows a four-item bottom bar: **Home** (`/domains/invoices`), **Scan** (upload scans), **Invoices** (view
invoices) and **Profile** (`/my-profile`). The active item follows the pathname.

![Invoices hub on desktop](docs/screenshots/12-invoices-hub-desktop-light.webp)

### Upload scans

| Aspect         | Behavior                                                                                                                                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inputs         | File picker, drag and drop, and paste share one validation path.                                                                                                                                                  |
| Accepted types | `jpg`, `jpeg`, `png`, `bmp`, `tif`, `tiff`, `heif`, `pdf`.                                                                                                                                                        |
| Limits         | 10 MB per file; up to 3 upload attempts per file.                                                                                                                                                                 |
| Rejections     | `unsupported-extension`, `unsupported-type`, `file-too-large`, each with a localized message.                                                                                                                     |
| Progress       | A workflow progress bar, per-file preview, and a loading skeleton route segment.                                                                                                                                  |
| After success  | A prompt asks whether the scans are one purchase: **Yes, start the analysis** opens the create wizard and **No, analyze separately** opens View scans. A next-steps card linking to View scans joins the sidebar. |
| Sidebar        | Always visible next to the workspace: Formats, Tips and Security cards (plus the next-steps card after success).                                                                                                  |
| First run      | An onboarding overlay (Upload, Analyze, Track). Completion and permanent dismissal are stored in `localStorage` (`invoice-onboarding-complete`, `invoice-onboarding-dismissed`).                                  |

### View scans

A grid of scans with selection, rename (Esc cancels), rotation and delete. An empty library offers an upload action. One path leads from
scans to invoices:

- **Selection toolbar.** Selecting scans reveals a toolbar whose **Create invoice** action (**Create invoices** for several scans) opens a
  dialog, not the wizard. With more than one scan selected, the dialog asks for a mode: one invoice per scan, or one invoice from all the
  selected scans. It creates the invoices in place, shows progress and any partial failures, and ends with a link to **View invoices**.

View scans has no group banner. The unused `ScanGroupBanner` component, which would have suggested scans uploaded within five minutes of
each other, was removed, so the selection toolbar is the only path.

### Create invoice

Three steps in order: `select-scans`, `details`, `review`. Back is hidden on the first step and Next is hidden on review. Before the wizard
opens, the page fetches the scans once; if that fails it uses the stored ones, and without a ready scan it sends the visitor to upload
scans. The wizard keeps its own scan selection and always starts empty; **Select All** is disabled while more than five scans are ready. The
details step includes an optional receipt category from the flat catalog. Only a picked category is kept: an untouched or cleared picker
leaves the choice to the analysis. Creating the invoice queues its analysis and navigates to `view-invoice/<id>`; if saving the details or
attaching a scan fails, a retry reuses the created invoice, sends the details again and attaches only the missing scans. The flow has its
own notes in [`src/app/domains/invoices/create-invoice/README.md`](src/app/domains/invoices/create-invoice/README.md).

### View invoices

Tabs for **Invoices**, **Statistics** and **Live analysis**. The invoices tab switches between grid and table views, filters and sorts, and
offers bulk actions. **Import** is a placeholder: it accepts `csv`, `pdf` and `xlsx` (or `xls`) files up to 10 MB, then only simulates
success; no file is processed. **Export** offers `csv`, `json` and `pdf`, but only JSON produces a file (or copies to the clipboard); CSV
and PDF throw a not-implemented error. Single-invoice export on the detail page works in every format. Guests see an empty state that points
to upload once the fetch resolves. Until then the list shows whatever the shared local cache holds, which can be another account's invoices
on the same browser profile (see [Persistence](#persistence)). A failed fetch replaces the list with a retry alert.

![View invoices as a guest](docs/screenshots/13-view-invoices-guest-desktop-light.webp)

### Invoice detail and edit

- **Detail** shows every viewer the invoice details, a health-score bar with its report dialog, item analytics, category insights, the
  **Possible Recipes** and **Additional Info** tabs, a receipt scan card, a merchant card, the current-invoice analytics charts (when the
  invoice has items), and **Print** and **Export** in the header. Export offers PDF, CSV or JSON, or copies a summary. The Print button has
  no click handler; the browser's own print still uses the print header. Only the owner gets **Edit** and **Delete** in the header, the
  analysis panel, the share, shopping-calendar, budget and seasonal cards, the analytics **Compare** tab and related invoices; everyone else
  sees a guest banner instead. An uncategorized invoice shows example categories in place of the insights, with a link to Edit for the
  owner. The share-analytics, receipt-image and feedback dialogs are registered in `DialogContainer`, but nothing opens them.
- **Edit** shows a guided-edit banner while some products are incomplete, the receipt fields, an items table with inline edit (Esc cancels),
  scan, merchant and sharing cards, and recipes and metadata tabs. Destructive actions (for example delete) go through confirmation dialogs.
- **What Edit saves.** The header **Save** button sends the name, description, date, payment type, important flag and receipt category.
  Product categories, allergens, the merchant category, recipes, scans and sharing save from their own controls. Item names, quantities and
  prices, items added, deleted or restored, and metadata changes are **not** saved, although the item actions show a success message (see
  [Known gaps](#known-gaps)).

## My Profile

Guests are redirected to sign-in. Signed-in users get a profile header and a two-column settings layout: a sidebar of seven sections on
desktop, replaced by a select menu on mobile. One panel shows at a time and swaps with a short fade.

| Section       | Panel                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Profile       | Quick stats                                                                                                               |
| Appearance    | Theme, font, the six named theme presets plus the default and Custom, custom colors (only for "custom"), locale, advanced |
| AI            | AI settings                                                                                                               |
| Analytics     | Analytics settings                                                                                                        |
| Notifications | Notification settings                                                                                                     |
| Security      | Security settings                                                                                                         |
| Data          | Retention, backup and privacy options, export, and a danger zone (**Delete All Data**, **Delete Account**)                |

- **Appearance** also holds the **compact mode** and **animations** toggles. See [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#4-theming) for the
  preset runtime.
- While the user record loads, a profile skeleton stands in for the page.
- The animations toggle is stored but not yet wired to the UI (see [Known gaps](#known-gaps)).

## Cross-cutting mechanics

### Loading

Route segments ship `loading.tsx` skeletons at the root, About (and The Author and The Platform), Domains, Acknowledgements, Auth, My
Profile, and the invoice hub, upload, create, view-invoices and view-scans routes. Invoice detail and edit have no segment skeleton of their
own and rely on the invoices layout `Suspense` fallback. Clerk forms use their own `ClerkSkeleton` fallback.

### Errors, not found and forbidden

| Situation                                     | What the visitor gets                                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unknown URL                                   | `global-not-found.tsx`, which sits outside the root layout (no EULA gate): header and footer, a 404 hero, a diagnostics QR code, and two links home (one is labelled as submitting an error, but sends nothing). The root `not-found.tsx` covers `notFound()` raised inside a route without its own `not-found.tsx`. |
| Missing invoice                               | The segment's `not-found.tsx` (view and edit), with a link back to the invoice list. Reached when the API answers `404`.                                                                                                                                                                                             |
| Deleted invoice, no access, or a failed fetch | The forbidden screen, with a call to action that links to `/auth`. It carries no return path. A soft-deleted invoice lands here because the API answers `423`.                                                                                                                                                       |
| Runtime error in a segment                    | The segment `error.tsx` (root, domains, about, auth, my-profile) renders a shared alert with **Try again** and **Return home**, plus the error digest when present.                                                                                                                                                  |
| Error in the root layout                      | `global-error.tsx`, which also sets a localized document title. It mounts the analytics tracker without checking `eula-accepted` (see [Known gaps](#known-gaps)).                                                                                                                                                    |

There is no `forbidden.tsx` or `unauthorized.tsx`; forbidden is a rendered component, not a framework status page.

![The 404 page](docs/screenshots/15-not-found-desktop-light.webp)

### Empty states

Empty states are first-class: an invoice `EmptyState` with a primary and an optional secondary action is used by the scan grid, invoice grid
and table (each points to upload), and guests on **View invoices** get an empty state instead of a redirect (observed on staging; it depends
on the API returning an empty list and appears only after that fetch replaces the shared local cache).

### Dialogs and toasts

Invoice dialogs go through a shared `DialogContainer` and context. Non-blocking feedback uses the global toaster through `@/lib/notify`.
Errors, warnings and loading toasts stay until closed; success, info and neutral toasts auto-dismiss after 5 s.

### Motion and reveal

Reveals use `motion/react`, mostly `useInView` with `once`. See [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#8-motion-vocabulary) for durations and
the reduced-motion coverage; note that motion driven by `motion/react` is not covered by the CSS reduced-motion clamp.

## Persistence

| What                                                                                                               | Where                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| EULA and cookie choice                                                                                             | Cookies `eula-accepted` and `accepted-cookies`                                                         |
| Locale                                                                                                             | Cookie `locale`, written from the preferences store                                                    |
| Preferences (locale, compact mode, animations, theme preset, custom colors, and copies of the color mode and font) | IndexedDB: Dexie database `zustand-store`, `shared` table, key `account-preferences`                   |
| Invoices, merchants, scans                                                                                         | IndexedDB tables in the same database                                                                  |
| Font choice                                                                                                        | `localStorage["selectedFont"]`                                                                         |
| Invoice onboarding state                                                                                           | `localStorage` keys `invoice-onboarding-complete` and `invoice-onboarding-dismissed`                   |
| Guided-edit banner dismissal                                                                                       | `localStorage["guidedEditBannerDismissed"]`                                                            |
| Color mode                                                                                                         | `localStorage["arolariu-theme"]` (`next-themes`), default `system`                                     |
| Custom color inputs                                                                                                | Cookies `theme-primary-color`, `theme-secondary-color` and `theme-tertiary-color`, which nothing reads |

`PreferencesSubscriptions` keeps tabs in step: a `BroadcastChannel("zustand-preferences-sync")` pushes changes across tabs, a
`visibilitychange` handler rehydrates from IndexedDB, a locale change writes the cookie through the `setCookie` server action and then calls
`router.refresh()`, and a theme-preset change writes `dataset.themePreset` plus the CSS variables.

The storage keys are **not** per-user, and no reset on sign-out was found. Signing out and signing in as someone else on the same browser
profile reuses the same local database. That is a display risk, not only a storage detail: `useInvoices` returns the cached invoices as soon
as the store hydrates and replaces them only when the current account's fetch succeeds (a failed fetch keeps them in the store, although
View invoices then shows a retry alert). A guest or a different account can therefore see the previous account's invoices until that fetch
resolves (see [Known gaps](#known-gaps)).

## Internationalization

- Supported locales: English, Romanian, French. The default is `en`.
- The `locale` cookie is the single source for the server: `src/i18n/request.ts` reads it, validates it, loads `messages/<locale>.json` and
  fixes the time zone to `Europe/Bucharest`.
- Changing language anywhere (EULA select, My Profile, Commander) calls `setLocale` on the preferences store, which writes the cookie and
  refreshes the route. Clerk's UI is localized through the same locale.
- User-facing strings are meant to come from translations, but hard-coded English remains. Known exceptions, not an exhaustive list: the
  theme presets' names and descriptions; the EULA Required/Optional badges; two edit-invoice tab labels ("Possible Recipes", "Additional
  Info"); the View scans mobile **Tips** button; the scan-sync toasts (`view-scans/_hooks/useScans.tsx`); the scan card's accessible names
  ("Open scan actions", "Rename scan", "Save rename", "Cancel rename" in `_cards/ScanCard.tsx`); and My Profile's report-frequency and
  data-retention options (`my-profile/_utils/constants.ts`). See [Known gaps](#known-gaps).
- A `locale` cookie with an unsupported value makes the request config throw instead of falling back to English.

## Accessibility and reduced motion

- Landmarks, heading structure, document title and `lang` are asserted in the Playwright accessibility specs for the critical public pages.
- The mobile menu toggle exposes `aria-expanded` and `aria-controls`; the error alert uses `role="alert"`.
- The dyslexia-friendly font and light, dark and system color modes are available from Commander and the appearance settings.
- Reduced motion is honored by the CSS layer. Motion driven by `motion/react` is not covered by that clamp, and the `animationsEnabled`
  preference is not wired (see [Known gaps](#known-gaps)).
- Contrast figures and the full accessibility table live in [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#9-accessibility).

## Known gaps

Recorded, not fixed: none of these has been changed in source, messages or configuration yet.

| Area                | Gap                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analytics consent   | The analytics toggle is stored in `accepted-cookies` but nothing reads it. Clarity, Google Analytics and Hotjar mount whenever `eula-accepted` is set. `global-error.tsx` also mounts `Tracking` without checking `eula-accepted`, so a root-layout error loads analytics even before the EULA is accepted.                                                                                                               |
| Content accuracy    | Home technology cards (`messages/en.json`) say "Next.JS 15" and ".NET 8 LTS". The architecture card (`src/app/_components/Technologies.tsx`) names Next.js 16, Relay GraphQL and .NET 10, and Relay is not a dependency of this site. The My Profile font hint says "OpenDyslexic", but the font is Atkinson Hyperlegible.                                                                                                |
| Console noise       | On first load of dev, the Hotjar websocket (`wss://ws.hotjar.com`) is blocked by the Content Security Policy, and Clerk logs its development-keys warning.                                                                                                                                                                                                                                                                |
| Headings            | View invoices renders two `h1` elements on the default tab and three on Statistics.                                                                                                                                                                                                                                                                                                                                       |
| Overlap             | The decorative orb overlaps body copy on `/about/the-platform`, and the hero beams cross body text on Home. The Orb Contrast rule in `DESIGN.md` exists for this.                                                                                                                                                                                                                                                         |
| Contrast            | `muted-foreground` on the Slate Wash surface measures about 4.3:1, below AA for body text. In light mode the intent pairs also fall short for normal text: white on success 3.70:1, on warning 3.29:1 and on info 4.36:1, and the destructive pair 3.59:1 (used by the delete button in `DeleteScanDialog.module.scss`).                                                                                                  |
| Mobile navigation   | No Escape handler and no focus trap or restore; the drawer has no slide animation.                                                                                                                                                                                                                                                                                                                                        |
| Access flow         | Edit-invoice and the invoice forbidden screen do not carry a return path to sign-in; `/auth` is reached without `redirect_url`. Edit relies on the API for the owner check. A soft-deleted invoice shows the forbidden screen instead of `not-found.tsx`, because the API answers `423` and the pages branch on `404`.                                                                                                    |
| Shared invoices     | A signed-in visitor gets the not-found page for an invoice that is public or shared with them, because the API returns `404` after the owner lookup and never tries the shared one. Signed-out visitors can open public invoices.                                                                                                                                                                                         |
| Scan grouping       | There is no grouped-scan shortcut; the unused `ScanGroupBanner.tsx` was removed. A new one would have to hand its group to the create-invoice wizard, which keeps its own selection and ignores the one in the scans store.                                                                                                                                                                                               |
| Playground gate     | `playground/workers/page.tsx` allows `SITE_ENV` values `DEV` and `STAGING`, but deployments set `DEVELOPMENT` or `PRODUCTION`, so the page 404s on staging too and renders only under `next dev`.                                                                                                                                                                                                                         |
| Import and export   | On View invoices, the import dialog only simulates success (`ImportDialog.tsx`), and the collection exporter throws for CSV and PDF (`view-invoices/_utils/export.ts`); only JSON export works.                                                                                                                                                                                                                           |
| Account isolation   | Invoices, merchants and scans share one IndexedDB database with no per-user key and no sign-out reset. `useInvoices` (`_hooks/invoice/useInvoices.tsx`) returns the cached invoices after hydration while the current account's fetch is pending, so a guest or another account can see the previous account's invoices on the same browser profile.                                                                      |
| Preferences         | `animationsEnabled` and `compactMode` are stored and toggled but not read anywhere. Only Appearance preferences persist; the other profile panels hold in-memory state, the Quick stats storage meter is a placeholder (its counts come from the local cache), the Data panel's export and delete buttons are inert and Delete Account links out to Clerk. Storage keys are not per-user and no sign-out reset was found. |
| Theme presets       | `THEME_PRESETS.default.preview` shows cyan, purple and pink, but the real default is blue, violet and magenta. Preset names and descriptions are English-only strings. The custom preset writes `--gradient-from`, `--gradient-via` and `--gradient-to`, but no stylesheet reads them, so custom gradient colors only reach the first stop through `--primary`.                                                           |
| i18n                | An unsupported `locale` cookie throws instead of falling back. Hard-coded English strings remain on several surfaces; [Internationalization](#internationalization) lists the known ones, not exhaustively.                                                                                                                                                                                                               |
| Test coverage       | Playwright specs cover Home, About, Auth, Domains landmarks, the legal pages, routing, header, footer, and the global error and not-found pages. No Playwright spec exercises an invoice journey; invoice flows are covered by colocated Vitest suites only.                                                                                                                                                              |
| Documentation drift | Comments in `main.scss`, `_presets.scss`, `themes/_index.scss` and `theme-presets.ts` still mention a `useThemePreset` hook that does not exist. See [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#4-theming).                                                                                                                                                                                                                    |
| Unused styles       | Global `.btn-*`, `.card--featured`, `.card-grid`, `.badge--*`, the `glass` mixin, most utility classes and the global keyframes have no live consumers.                                                                                                                                                                                                                                                                   |
| Edit invoice        | Line-item and metadata changes are lost. `patchInvoice` drops `items` from its request, so removing or restoring an item reports success without saving. The items table keeps name, quantity, price, add and delete changes in local state only, and the **Edit items** and metadata dialogs have no save call (`ItemsDialog.tsx`, `MetadataDialog.tsx`).                                                                |
| Desktop navigation  | Dropdowns open on hover only. With no `:focus-within` rule, their links cannot be reached from the keyboard.                                                                                                                                                                                                                                                                                                              |
| Dark mode           | Dark overrides written with `@include dark` (34 CSS Modules) and the dark half of `@include shadow` never apply. See [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#12-known-design-system-gaps).                                                                                                                                                                                                                                  |

## Tests and related documentation

| Evidence                                                                                | Covers                                                                                |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/app/page.spec.tsx`                                                                 | Home load, hero, navigation, auth link, accessibility, headings, responsive viewports |
| `src/app/aria-snapshots.spec.tsx`                                                       | Landmark structure for home, about, auth, domains and legal pages                     |
| `src/accessibility/full-site.spec.tsx`                                                  | WCAG 2.1 AA scans of Home, About, Auth, Privacy, Terms and Acknowledgements           |
| `src/app/routing.spec.tsx`, `src/app/about/page.spec.tsx`, `src/app/auth/page.spec.tsx` | Routing and page-level journeys                                                       |
| `src/components/Header.spec.tsx`, `Footer.spec.tsx`                                     | Global chrome                                                                         |
| `src/app/global-error.spec.tsx`, `global-not-found.spec.tsx`                            | Error and not-found surfaces                                                          |
| `src/app/(privacy-and-terms)/legal.spec.tsx`                                            | Legal pages: load, structure, accessibility, navigation, responsive                   |
| Colocated Vitest suites under `src/app/domains/invoices/**`                             | Upload, create, scans, list, detail, edit, dialogs and hooks                          |
| [`tests/README.md`](tests/README.md), [`DEBUGGING.md`](DEBUGGING.md)                    | Playwright setup, fixtures and debugging                                              |
| [RFC 1003](../../docs/rfc/1003-internationalization-system.md)                          | Internationalization system                                                           |
| [RFC 1005](../../docs/rfc/1005-state-management-zustand.md)                             | Zustand state and persistence                                                         |
| [RFC 1007](../../docs/rfc/1007-advanced-frontend-patterns.md)                           | Advanced frontend patterns                                                            |
| [RFC 1008](../../docs/rfc/1008-scss-system-architecture.md)                             | SCSS architecture                                                                     |

## Screenshot index

Captured from `https://dev.arolariu.ro` (build `1fce0ee1b`) with reduced motion. Sizes are 1440x900 unless noted.

| File                                   | Shows                                         |
| -------------------------------------- | --------------------------------------------- |
| `01-eula-gate-desktop-light`           | First-visit EULA gate                         |
| `02-home-desktop-light`                | Home, first viewport                          |
| `03-home-fullpage-desktop-light`       | Home, full page (1425x3230)                   |
| `04-home-architecture-desktop-light`   | Home, architecture section                    |
| `05-home-desktop-dark`                 | Home, dark mode                               |
| `06-home-mobile-light`                 | Home on a phone (390x844)                     |
| `07-mobile-nav-open-light`             | Mobile navigation open (390x844)              |
| `08-about-desktop-light`               | About                                         |
| `09-the-author-desktop-light`          | The Author                                    |
| `10-the-platform-desktop-light`        | The Platform                                  |
| `11-domains-desktop-light`             | Domains overview                              |
| `12-invoices-hub-desktop-light`        | Invoices hub                                  |
| `13-view-invoices-guest-desktop-light` | View invoices as a guest                      |
| `14-sign-in-redirect-desktop-light`    | Sign-in reached by a protected-route redirect |
| `15-not-found-desktop-light`           | 404 page                                      |
| `16-commander-palette-desktop-light`   | Commander palette                             |

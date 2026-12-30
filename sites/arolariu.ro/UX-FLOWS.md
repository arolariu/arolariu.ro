# arolariu.ro UX Flows

What people can do on `sites/arolariu.ro`: which routes exist, who may open them, how each journey unfolds, what the site remembers, and
where the behavior still falls short. When this document and the code disagree, the code wins; fix the document.

| Read this alongside                    | For                                                           |
| -------------------------------------- | ------------------------------------------------------------- |
| [`PRODUCT.md`](PRODUCT.md)             | Audience, purpose and product principles                      |
| [`DESIGN.md`](DESIGN.md)               | Colors, named rules and how components look                   |
| [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) | SCSS helpers, theming, motion, accessibility and styling gaps |
| [Root `AGENTS.md`](../../AGENTS.md)    | Versions, commands, testing and security rules                |

The behavior below was read from the source at commit `d8dd6f94` on 2026-12-30. The screenshots in [`docs/screenshots/`](docs/screenshots/)
are older: they show `https://dev.arolariu.ro` at build `1fce0ee1b` (2026-11-16), captured with reduced motion. Screens behind sign-in have
no screenshot.

## Routes and access

Access is decided on the server: by the page for a route, and by the server action or the API for data. The Clerk middleware in
`src/proxy.ts` also protects paths under `/admin`, but the app has no such page today.

| Route                                                            | Guest                                                      | Signed in                                                                     |
| ---------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `/`, `/domains`                                                  | Open                                                       | Open                                                                          |
| `/about`, `/about/the-author`, `/about/the-platform`             | Open                                                       | Open                                                                          |
| `/acknowledgements`, `/privacy-policy`, `/terms-of-service`      | Open                                                       | Open                                                                          |
| `/auth`                                                          | Chooser for sign-up and sign-in                            | Redirect to `/`                                                               |
| `/auth/sign-in`, `/auth/sign-up`                                 | Clerk forms                                                | Handled by Clerk                                                              |
| `/my-profile`                                                    | Redirect to sign-in                                        | Open                                                                          |
| `/domains/invoices` (hub)                                        | Open; the calls to action adapt to the sign-in state       | Open                                                                          |
| `/domains/invoices/upload-scans`, `/domains/invoices/view-scans` | Redirect to sign-in                                        | Open                                                                          |
| `/domains/invoices/create-invoice`                               | Redirect to sign-in                                        | Open; redirects to upload when no scan is ready                               |
| `/domains/invoices/view-invoices`                                | Open; a guest greeting and an empty state                  | Own invoices, statistics and live analysis                                    |
| `/domains/invoices/view-invoice/[id]`                            | Publicly shared invoices; otherwise forbidden or not found | Own invoices; every other one shows not found (see [Known gaps](#known-gaps)) |
| `/domains/invoices/edit-invoice/[id]`                            | The forbidden screen, without a redirect                   | Invoices the visitor may read; only the owner's changes are saved             |
| `/playground/workers`                                            | 404 on every deployed build                                | Same                                                                          |

- **Redirects** go to `/auth/sign-in?redirect_url=<the page>`. Clerk performs the return after sign-in; no test in this repository asserts
  it.
- **Public** means that the invoice's `sharedWith` list contains the reserved `LAST_GUID`.
- **Not found or forbidden.** A missing invoice (API `404`) and a soft-deleted one show the not-found page. Any other failed fetch, such as
  a `403` or a timeout, shows the forbidden screen.
- **The playground** renders only under a local `next dev` server. It is `noindex` and linked from nowhere. Its check also accepts the
  `SITE_ENV` values `DEV` and `STAGING`, which no deployment sets.
- **API routes** serve machines: `/api/health` reports health, `/api/user` returns the current user or a guest, and `/api/auth/clerk`
  receives Clerk webhooks.

## Global chrome

The root layout wraps every page in the providers, the header and the footer.

| Piece              | Behavior                                                                                                                                       | Source                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Header             | Brand link, navigation, authentication controls and the theme toggle. On mobile a menu button replaces the navigation.                         | `src/components/Header.tsx`             |
| Desktop navigation | **Domains** (Invoices: Upload Scans, View Scans, My Invoices) and **About** (The Platform, The Author). **My Profile** appears when signed in. | `src/components/Navigation.tsx`         |
| Mobile navigation  | A toggle that announces its state, a panel with expandable groups, and a backdrop button that closes it.                                       | `src/components/Navigation.tsx`         |
| Footer             | Sibling sites (`cv`, `api`, `docs` and the other environment), About and legal links, social links, the build date and a link to the commit.   | `src/components/Footer.tsx`             |
| Commander          | The command palette. Behind a feature flag that is on by default in code.                                                                      | `src/components/Commander.tsx`          |
| Toaster            | One toast region for the whole site. See [Dialogs and toasts](#dialogs-and-toasts).                                                            | `src/app/_components/GlobalToaster.tsx` |
| Theme and font     | The header toggle switches light and dark. System mode and the dyslexia-friendly font are available in Commander and My Profile.               | `src/contexts/FontContext.tsx`          |

![Mobile navigation open on the home page](docs/screenshots/07-mobile-nav-open-light.webp)

### Keyboard and Commander

| Where          | Keys            | Result                                       |
| -------------- | --------------- | -------------------------------------------- |
| Anywhere       | Ctrl or Cmd + K | Open or close Commander, when enabled        |
| Invoice domain | Ctrl or Cmd + N | Go to create invoice                         |
| Invoice domain | Ctrl or Cmd + U | Go to upload scans                           |
| Invoice domain | `?`             | Open the shortcut help                       |
| Invoice domain | Esc             | Close the open surface                       |
| Inline edits   | Esc             | Cancel an invoice item edit or a scan rename |

Invoice shortcuts are ignored while the visitor types in an input. Commander groups its commands as **Navigation**, **Theme**, **Language**,
**Accessibility** (font), **Fun** and **Links**. The Fun effects (Rainbow, Disco, Matrix) are timed and are not saved.

![Commander open over the home page](docs/screenshots/16-commander-palette-desktop-light.webp)

## First visit and the EULA gate

A new visitor does not see the page first. Until the `eula-accepted` cookie exists, the root layout shows the EULA screen in place of any
page. The header and the footer stay visible. The global not-found screen is outside the gate.

```mermaid
flowchart TD
  A["Visitor opens any page"] --> B{"eula-accepted cookie present?"}
  B -- "no" --> C["EULA screen replaces the page"]
  C --> D["Pick a language: EN, RO or FR"]
  C --> E["Read the terms, privacy and cookie sections"]
  C --> F["Choose optional analytics cookies"]
  D --> G["Accept"]
  E --> G
  F --> G
  G --> H["Cookies written: eula-accepted and accepted-cookies"]
  H --> I["Analytics load and the page renders"]
  B -- "yes" --> I
```

- **Cookies.** Essential cookies are always on. Analytics cookies are optional and start enabled. The choice is stored, but not applied yet
  (see [Known gaps](#known-gaps)).
- **Language.** The select applies at once, as described in [Internationalization](#internationalization).
- **Loading.** A shimmer placeholder shows while the cookie is read, so the page never flashes.

![The EULA gate on a first visit](docs/screenshots/01-eula-gate-desktop-light.webp)

## Home, About and Domains

These pages make the first impression and lead visitors into the product.

- **Home** has a hero, a technologies section with the architecture card, and a features section. The hero animates on load, and the
  technologies section reveals once.
- **About** has, in order, a hero, mission, values, stats, navigation, FAQ and a call to action. **The Author** and **The Platform** go
  deeper. Sections reveal once; most sections of The Author reveal again each time they scroll into view.
- **Domains** lists the product areas as cards. Today there is one, the invoice management system, which leads to the invoices hub.

![Home on desktop](docs/screenshots/02-home-desktop-light.webp)

![About on desktop](docs/screenshots/08-about-desktop-light.webp)

![Domains overview](docs/screenshots/11-domains-desktop-light.webp)

## Signing in

- A protected page sends a guest to sign-in and carries the page address along, so the visitor can return to it.
- The sign-in and sign-up forms are Clerk's, in the visitor's language, with a skeleton while they load.
- `/auth` lets a visitor choose between sign-up and sign-in, with short reasons to trust the site.

![Sign-in reached from a protected page](docs/screenshots/14-sign-in-redirect-desktop-light.webp)

## The invoice journey

Guests can look around. Signed-in users go from a receipt to an analyzed invoice.

```mermaid
flowchart LR
  Hub["Invoices hub"] --> Up["Upload scans"]
  Up --> Scans["View scans"]
  Up --> Create["Create invoice wizard"]
  Scans -- "selection toolbar" --> Quick["Create-from-scans dialog"]
  Quick --> List["View invoices"]
  Create --> Detail["View invoice"]
  Hub --> List
  List --> Detail
  Detail --> Edit["Edit invoice"]
  Edit --> Detail
  Detail --> Share["Share, export, analyze"]
```

Below `md`, every invoice route shows a bottom bar with **Home** (the hub), **Scan** (upload), **Invoices** (the list) and **Profile**.

![Invoices hub on desktop](docs/screenshots/12-invoices-hub-desktop-light.webp)

### Upload scans

| Aspect         | Behavior                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Inputs         | File picker, drag and drop, and paste. All three share one validation.                                                                       |
| Accepted types | `jpg`, `jpeg`, `png`, `bmp`, `tif`, `tiff`, `heif`, `pdf`.                                                                                   |
| Limits         | 10 MB per file and up to three upload attempts per file.                                                                                     |
| Rejections     | `unsupported-extension`, `unsupported-type` and `file-too-large`, each with a translated message.                                            |
| Progress       | A workflow progress bar and a preview per file.                                                                                              |
| After success  | A prompt asks whether the scans are one purchase. **Yes, start the analysis** opens the wizard. **No, analyze separately** opens View scans. |
| Sidebar        | Cards for formats, tips and security, plus a next-steps card after a successful upload.                                                      |
| First run      | An onboarding overlay (Upload, Analyze, Track) that can be completed or dismissed for good.                                                  |

### View scans

A grid of scans with selection, rename, rotation and delete. An empty library offers an upload action.

Selecting scans reveals a toolbar. Its **Create invoice** action opens a dialog, not the wizard. With more than one scan selected, the
dialog asks for a mode: one invoice per scan, or one invoice from all of them. It creates the invoices in place, shows progress and partial
failures, and ends with a link to **View invoices**.

### Create invoice

The wizard has three steps: `select-scans`, `details` and `review`. Back is hidden on the first step and Next on the last. The wizard keeps
its own scan selection, which always starts empty.

**Entry check.** The page shows a skeleton until it knows whether the visitor has a scan to work with:

1. It waits for the scans store to load from IndexedDB, so stored data cannot overwrite fetched data.
2. It fetches the scans and saves them in the store. If the fetch fails, the stored scans are used.
3. It looks for a scan with the `READY` status. If there is none, it replaces the page with **Upload scans**, so Back does not return to an
   empty wizard.

The check runs once per visit. Creating an invoice uses up its scans, and a second check would redirect the visitor before the new invoice
opens.

**Scans.** At least one is required. A page holds 20 scans below 768px and 50 above. **Select all** is disabled when more than five scans
are ready.

**Details.** The name is required and is suggested from the first scan's file name. The date starts as today. The category comes from the
flat invoice catalog and is optional:

| The visitor         | What is sent                                                               |
| ------------------- | -------------------------------------------------------------------------- |
| ignores the picker  | No category. The analysis classifies the invoice.                          |
| clears the category | A `null` category, which clears the stored one.                            |
| picks a category    | The category. The analysis then skips classification and keeps the choice. |

**Creation** runs in this order:

1. Create the invoice from the first scan.
2. Save the details with a `PATCH` request.
3. Attach the remaining scans.
4. Mark the scans as used.
5. Queue the analysis without waiting for it. A failure here is logged, not shown.
6. Show a success toast and open the new invoice.

If saving the details or attaching a scan fails, an error toast appears and the wizard stays open. A retry reuses the invoice that already
exists, saves the details again and attaches only the missing scans, so it never creates a duplicate.

### View invoices

Tabs separate **Invoices**, **Statistics** and **Live analysis**. The invoices tab has grid and table views, filters, sorting and bulk
actions.

The list starts from the local cache and updates when the fetch completes. If the fetch fails, a retry alert replaces the list. Guests see
an empty state that points to upload. **Import** and **Export** are only partly built (see [Known gaps](#known-gaps)).

![View invoices as a guest](docs/screenshots/13-view-invoices-guest-desktop-light.webp)

### Invoice detail

| Viewer            | What they get                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everyone          | Invoice details, a health score with a report dialog, item analytics, category insights, recipe and additional-info tabs, the receipt scan, the merchant card, and analytics charts when the invoice has items. **Print** and **Export** in the header. |
| The owner         | Also **Edit** and **Delete**, the analysis panel, the share, shopping-calendar, budget and seasonal cards, the **Compare** tab and related invoices.                                                                                                    |
| Shared and public | A guest banner in place of the owner's tools.                                                                                                                                                                                                           |

Export on this page produces PDF, CSV or JSON, or copies a summary. An invoice without a category shows example categories instead of
insights, and the owner also gets a link to Edit.

### Invoice edit

The page has the receipt fields, an items table with inline editing, cards for scans, merchant and sharing, and tabs for recipes and
metadata. A guided banner stays visible while some products are incomplete. Destructive actions ask for confirmation.

- **Save** in the header sends the name, description, date, payment type, important flag and receipt category.
- Product categories, allergens, the merchant category, recipes, scans and sharing save from their own controls.
- Item and metadata changes are not saved yet (see [Known gaps](#known-gaps)).

## My Profile

A profile header sits above seven settings sections. A sidebar lists them on desktop, and a select menu replaces it on mobile. One panel
shows at a time. A skeleton stands in while the user record loads.

| Section       | Panel                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Profile       | Quick stats                                                                                                                  |
| Appearance    | Theme, font, theme preset, custom colors (only for the custom preset), language, and toggles for compact mode and animations |
| AI            | AI settings                                                                                                                  |
| Analytics     | Analytics settings                                                                                                           |
| Notifications | Notification settings                                                                                                        |
| Security      | Security settings                                                                                                            |
| Data          | Retention, backup and privacy options, export, and a danger zone (**Delete All Data**, **Delete Account**)                   |

[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#4-theming) explains how a preset is applied.

## Cross-cutting mechanics

### Loading

Most route segments have a `loading.tsx` skeleton. Invoice detail and edit do not; they use the `Suspense` fallback of the invoices layout.

### Errors, not found and forbidden

| Situation                    | What the visitor gets                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unknown URL                  | `global-not-found.tsx`: header and footer, a 404 hero, a QR code with diagnostics, and two links home. One is labelled as submitting an error, but it sends nothing.  |
| Missing or deleted invoice   | The `not-found.tsx` of the view or edit segment, with a link back to the list. A `notFound()` call in a route without its own file shows the root `not-found.tsx`.    |
| No access, or a failed fetch | The forbidden screen, which links to `/auth`. It is a component; there is no `forbidden.tsx` or `unauthorized.tsx`.                                                   |
| Runtime error in a segment   | The nearest `error.tsx` (root, domains, about, auth, my-profile): an announced alert with **Try again** and **Return home**, plus the error digest when there is one. |
| Error in the root layout     | `global-error.tsx`, which also sets a translated document title.                                                                                                      |

![The 404 page](docs/screenshots/15-not-found-desktop-light.webp)

### Empty states

An empty state says what is missing and offers the next action. The scan grid, the invoice grid and the invoice table share one `EmptyState`
component, and each points to upload.

### Dialogs and toasts

Invoice dialogs open through one shared `DialogContainer` and its context. Short feedback goes through `@/lib/notify`. Success, info and
neutral toasts close after five seconds (`DEFAULT_CONFIRMATION_TIMEOUT_MS`), unless the caller sets another timeout. Errors, warnings and
loading toasts stay until they are closed.

## Persistence

Everything here is stored per browser profile.

| What                                                                                     | Where                                                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| EULA and cookie choice                                                                   | Cookies `eula-accepted` and `accepted-cookies`                                                         |
| Language                                                                                 | Cookie `locale`, written from the preferences store                                                    |
| Preferences: language, compact mode, animations, preset, custom colors, color mode, font | IndexedDB database `zustand-store`, table `shared`, key `account-preferences`                          |
| Invoices, merchants and scans                                                            | Tables in the same IndexedDB database                                                                  |
| Color mode                                                                               | `localStorage["arolariu-theme"]`, default `system`                                                     |
| Font                                                                                     | `localStorage["selectedFont"]`                                                                         |
| Invoice onboarding                                                                       | `localStorage` keys `invoice-onboarding-complete` and `invoice-onboarding-dismissed`                   |
| Guided-edit banner dismissal                                                             | `localStorage["guidedEditBannerDismissed"]`                                                            |
| Custom color inputs                                                                      | Cookies `theme-primary-color`, `theme-secondary-color` and `theme-tertiary-color`, which nothing reads |

Color mode and font are applied from `localStorage`; the preferences store only keeps a copy.

`PreferencesSubscriptions` keeps preferences in step. It broadcasts changes to other tabs, reloads from IndexedDB when a tab becomes
visible, writes the `locale` cookie and refreshes the route when the language changes, and applies the theme preset.

## Internationalization

- The site supports English, Romanian and French. English is the default.
- The server reads only the `locale` cookie. `src/i18n/request.ts` checks it, loads `messages/<locale>.json` and sets the time zone to
  `Europe/Bucharest`.
- The EULA screen, My Profile and Commander all change the language through the preferences store. Clerk's forms follow it.
- Text should come from the message files. Known hard-coded English, not an exhaustive list:
  - theme preset names and descriptions;
  - the Required and Optional badges on the EULA screen;
  - the "Possible Recipes" and "Additional Info" tab labels on invoice edit;
  - the mobile **Tips** button and the sync toasts on View scans;
  - the accessible names of the scan card actions, such as "Rename scan";
  - the report-frequency and data-retention options in My Profile.

## Known gaps

Behavior that is missing or incomplete today. [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md#12-known-design-system-gaps) lists the styling gaps.

| Area              | Gap                                                                                                                                                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analytics choice  | The choice in `accepted-cookies` is stored but not read yet. Analytics load with the `eula-accepted` cookie, and the root error screen loads them on its own.                                                                                              |
| Content accuracy  | The home technology cards say "Next.JS 15" and ".NET 8 LTS". The architecture card says Next.js 16, .NET 10 and Relay GraphQL, and the site does not use Relay. The font hint in My Profile says "OpenDyslexic", but the font is Atkinson Hyperlegible.    |
| Headings          | View invoices renders two `h1` elements, and three on the Statistics tab.                                                                                                                                                                                  |
| Navigation        | The mobile panel does not close on Esc and does not trap or restore focus. The desktop dropdowns open on hover only, so the keyboard cannot reach their links.                                                                                             |
| Return path       | The forbidden screen links to `/auth` without a way back to the invoice.                                                                                                                                                                                   |
| Import and export | On View invoices, **Import** accepts files but only simulates success. **Export** works for JSON; CSV and PDF end in an error.                                                                                                                             |
| Shared invoices   | A signed-in visitor gets the not-found page for an invoice that is public or shared with them, because the API returns `404` after the owner lookup and never tries the shared one. Signed-out visitors can open public invoices.                          |
| Invoice detail    | **Print** has no click handler, though the browser's own print command uses the print header. The share-analytics, receipt-image and feedback dialogs are registered, but nothing opens them.                                                              |
| Invoice edit      | Item names, quantities and prices, added, deleted or restored items, and metadata changes are lost, although the item actions report success. `patchInvoice` drops `items`, and the items and metadata dialogs have no save call.                          |
| Preferences       | `animationsEnabled` and `compactMode` are stored, but nothing reads them. Only the Appearance section persists. In the other sections the storage meter is a placeholder, the export and delete buttons do nothing, and **Delete Account** links to Clerk. |
| Translations      | An unsupported `locale` cookie ends in an error instead of falling back to English. Some English text is hard-coded (see [Internationalization](#internationalization)).                                                                                   |
| Test coverage     | No Playwright spec exercises an invoice journey. Only the colocated Vitest suites cover those flows.                                                                                                                                                       |

## Tests and related documentation

| Evidence                                                                                | Covers                                                       |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/app/page.spec.tsx`                                                                 | Home: load, hero, navigation, accessibility and viewports    |
| `src/app/aria-snapshots.spec.tsx`                                                       | Landmarks on home, about, auth, domains and the legal pages  |
| `src/accessibility/full-site.spec.tsx`                                                  | WCAG 2.1 AA scans of home, about, auth and the legal pages   |
| `src/app/routing.spec.tsx`, `src/app/about/page.spec.tsx`, `src/app/auth/page.spec.tsx` | Routing and page-level journeys                              |
| `src/components/Header.spec.tsx`, `src/components/Footer.spec.tsx`                      | Global chrome                                                |
| `src/app/global-error.spec.tsx`, `src/app/global-not-found.spec.tsx`                    | Error and not-found screens                                  |
| `src/app/(privacy-and-terms)/legal.spec.tsx`                                            | Legal pages                                                  |
| Vitest suites under `src/app/domains/invoices/**`                                       | Upload, scans, create, list, detail, edit, dialogs and hooks |

- [`tests/README.md`](tests/README.md) covers Playwright setup and fixtures. The website [`README.md`](README.md#debugging) covers
  debugging.
- [RFC 1003](../../docs/rfc/1003-internationalization-system.md) covers internationalization,
  [RFC 1005](../../docs/rfc/1005-state-management-zustand.md) state and persistence, and
  [RFC 1007](../../docs/rfc/1007-advanced-frontend-patterns.md) frontend patterns.

## Screenshot index

Sizes are 1440x900 unless noted.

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

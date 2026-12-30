# arolariu.ro Design System Guide

How to build interface for `sites/arolariu.ro`: token layers, SCSS helpers, theming, component patterns, motion and accessibility. When this
guide and the code disagree, the code wins; fix the guide.

## Document map

| Document                                                    | Owns                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`PRODUCT.md`](PRODUCT.md)                                  | Audience, purpose and product principles                                          |
| [`DESIGN.md`](DESIGN.md)                                    | Token values, named rules and how components look                                 |
| `DESIGN_SYSTEM.md` (this file)                              | How to build: helpers, theming runtime, patterns, motifs, motion and styling gaps |
| [`UX-FLOWS.md`](UX-FLOWS.md)                                | Routes, access, journeys, persistence and behavior gaps                           |
| [RFC 1008](../../docs/rfc/1008-scss-system-architecture.md) | Why the styling architecture is built this way                                    |
| [Root `AGENTS.md`](../../AGENTS.md)                         | Versions, commands, coding, testing and risk rules                                |

Look up colors, spacing, breakpoints, radii, shadows and layers in `DESIGN.md`. The type, blur, motion and preset scales are listed here, in
sections 3.2, 3.5, 3.7 and 4.2.

## 1. Identity in brief

The identity is "The Jewel Atelier": one bold serif, a blue, magenta and violet gradient used once per view, and soft light behind quiet
surfaces. [`DESIGN.md`](DESIGN.md) defines it. Three facts matter most while building:

- **Color comes from tokens.** Presets and dark mode re-tint the whole site, so a literal color breaks both.
- **Weight does nothing.** Only the bold Caudex face loads. Build hierarchy with size, color and spacing.
- **Expression belongs to the page.** Home, About and the auth screens are expressive. The invoice domain stays calm, because people work
  there.

![Home, desktop, light](docs/screenshots/02-home-desktop-light.webp)

![Home, desktop, dark](docs/screenshots/05-home-desktop-dark.webp)

## 2. Token layers and the cascade

Every page carries two token sets. Which one a component reads explains most "why is this blue slightly different" questions.

| Set     | Source                              | Format                                                       | Read by                                |
| ------- | ----------------------------------- | ------------------------------------------------------------ | -------------------------------------- |
| Library | `packages/components/src/index.css` | `--ac-*`, OKLCH                                              | Components from `@arolariu/components` |
| Site    | `src/styles/base/_globals.scss`     | `--primary` and similar, HSL channels, mirrored as `--aro-*` | CSS Modules, site chrome and presets   |

- **Import order.** `src/app/layout.tsx` loads the library stylesheet first and `globals.scss` second. `globals.scss` only loads
  `main.scss`.
- **Layers.** Global partials sit in cascade layers, from lowest to highest: `base`, `themes`, `animations`, `utilities`, `components`.
- **Modules win.** CSS Modules and the library stylesheet are not layered, so their normal declarations beat every global partial. A module
  never needs `!important` to override one.
- **Restyling a library component.** Pass a module class through `className`, or style a wrapper. Do not edit the library to fix one page.
- **Two blues, two radius scales.** The sets are close but not equal. `DESIGN.md` has a rule for each.

[RFC 1008](../../docs/rfc/1008-scss-system-architecture.md) explains these choices and the configuration flags.

### 2.1 Provider stack and the EULA gate

`src/app/providers.tsx` nests, from the outside in: `TranslationProvider`, `AuthProvider` (Clerk), `FontProvider`, `ThemeProvider`. Inside
sit `PreferencesSubscriptions`, the page, `GlobalToaster`, and the feature-flagged `Commander` and `WebVitals`.

Until a visitor accepts the EULA, the root layout shows the EULA screen instead of the page. It is the first surface most visitors see, so
it has to carry the identity on its own. [`UX-FLOWS.md`](UX-FLOWS.md#first-visit-and-the-eula-gate) describes the flow.

![EULA gate](docs/screenshots/01-eula-gate-desktop-light.webp)

## 3. SCSS accessors

The helpers live in `src/styles/abstracts/` and output no CSS on their own. Each accessor takes a key and stops the build when the key does
not exist.

| File               | Provides                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `_config.scss`     | Compile-time flags and the prefix of the mirrored tokens                                          |
| `_colors.scss`     | `color()`, `color-alpha()`, `static-color()`                                                      |
| `_typography.scss` | `font-size()`, `font-weight()`, `line-height()`, `letter-spacing()` and the font family variables |
| `_variables.scss`  | `space()`, `breakpoint()`, `z()`, `radius()`, `shadow()`, `duration()`, `easing()`, `blur-size()` |
| `_mixins.scss`     | The mixins in [section 5.5](#55-mixins-that-exist)                                                |
| `_index.scss`      | Forwards everything above, so one `@use` is enough                                                |

### 3.1 Color

```scss
.card {
  color: color("foreground");
  background: color("card");
  border: 1px solid color("border");
}

.cardSelected {
  background: color-alpha("primary", 0.1); // the primary color at 10%
}

.alwaysWhite {
  background: static-color("white"); // only for surfaces that must never follow the theme
}
```

- The tokens hold HSL channels, so `color: var(--primary)` is invalid. Use `color("primary")`.
- `static-color()` knows `white`, `black`, `transparent` and `current`.
- Do not write hex, `rgb()` or `hsl()` literals. They ignore presets and dark mode.
- To add a token, follow the contract in [RFC 1008](../../docs/rfc/1008-scss-system-architecture.md#appendix-color-token-contract).

#### The signature gradient

`@include gradient-bg($direction: to right)` paints primary, then tertiary, then secondary. It takes a direction and nothing else. It sets
the `background` shorthand, so write it before other background properties.

| Use                | Pattern                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Gradient text      | The mixin, then `-webkit-background-clip: text`, `background-clip: text` and `color: transparent`                        |
| Call-to-action rim | A `position: relative` wrapper with a gradient sibling inset by `-1px` behind the pill (`ctaGlow` in `Hero.module.scss`) |
| Atmosphere         | On a large blurred orb                                                                                                   |

Do not fill sections, buttons or cards with it (the One Gradient Rule in [`DESIGN.md`](DESIGN.md)).

### 3.2 Typography

| Variable                | Resolves to                             | Used for                                     |
| ----------------------- | --------------------------------------- | -------------------------------------------- |
| `$font-family-default`  | Caudex, Georgia, Times New Roman, serif | The whole interface; one 700 face, preloaded |
| `$font-family-mono`     | The system monospace stack              | `code`, `pre` and technical content          |
| `$font-family-dyslexic` | Atkinson Hyperlegible, system-ui        | Nothing; no stylesheet reads it              |

**Font switching works through inheritance.** `FontContext` puts the class of the chosen font on `<html>`, but not its `--font-default`
variable. The `body` rule that reads that variable is therefore invalid, and `body` inherits the font from `<html>`. The Georgia and Times
New Roman fallbacks in that rule never apply.

Visitors switch fonts in My Profile or in Commander. Test tight layouts with Atkinson Hyperlegible, because its metrics differ.

**Sizes.** `xs` 0.75rem, `sm` 0.875rem, `base` 1rem and `lg` 1.125rem are static. From `xl` up, `font-size()` returns a `clamp()` that grows
with the viewport:

| Viewport         | `xl`     | `2xl`   | `3xl`    | `4xl`    | `5xl`   | `6xl`   | `7xl`   | `8xl` | `9xl` |
| ---------------- | -------- | ------- | -------- | -------- | ------- | ------- | ------- | ----- | ----- |
| 320px and below  | 1.125rem | 1.25rem | 1.5rem   | 1.875rem | 2.25rem | 2.75rem | 3.25rem | 4rem  | 5rem  |
| 1280px and above | 1.25rem  | 1.5rem  | 1.875rem | 2.25rem  | 3rem    | 3.75rem | 4.5rem  | 6rem  | 8rem  |

- **Line heights:** `none` 1, `tight` 1.25, `snug` 1.375, `normal` 1.5, `relaxed` 1.625, `loose` 2.
- **Letter spacing:** `tighter` -0.05em, `tight` -0.025em, `normal` 0, `wide` 0.025em, `wider` 0.05em, `widest` 0.1em.
- **Element defaults:** `h1` to `h6` use `5xl`, `4xl`, `3xl`, `2xl`, `lg` and `base`, with the `semibold` weight and the `tight` line
  height. Body text uses `base` and `normal`.

### 3.3 Spacing

`space(4)` is `1rem`; each whole key is worth 0.25rem. The scale has half steps up to `3.5` and gaps above `12`, so check the key list in
[`DESIGN.md`](DESIGN.md).

```scss
padding: space(6) space(8); // 1.5rem 2rem
padding-block: space(20); // 5rem, the marketing section rhythm
```

### 3.4 Breakpoints

Write the mobile style first and add upward with `respond-to`. Use `respond-below` for a rule that applies only under a width. Nest the two
for a range. Never write a raw width query.

```scss
.grid {
  grid-template-columns: 1fr;

  @include respond-to("lg") {
    grid-template-columns: repeat(2, 1fr); // 1024px and up
  }
}

.tabletHint {
  display: none;

  @include respond-to("md") {
    @include respond-below("lg") {
      display: block; // 768px to 1023px
    }
  }
}
```

### 3.5 Radius and blur

- **`radius()`** takes `none`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl` and `full`. Cards use `lg` or `xl`, and pills use `full`. Library
  components have their own radius, so do not restyle a control to match a card.
- **`blur-size()`** takes `sm` 2px, `md` 4px, `lg` 8px, `xl` 12px and `2xl` 16px. Orbs use larger raw values, from 24px to 72px.

### 3.6 Elevation

`shadow()` is both a function and a mixin. The function returns the light value. The mixin emits the light value and a dark override, but
the override works only in global partials. In a module, write the dark value yourself:

```scss
@use "sass:map";
@use "../../styles/abstracts" as *;

.panel {
  @include shadow("md");

  :global(.dark) & {
    box-shadow: map.get($shadows-dark, "md");
  }
}
```

| Level  | Use                                                                                 |
| ------ | ----------------------------------------------------------------------------------- |
| `none` | Flat elements                                                                       |
| `sm`   | Inputs and quiet surfaces at rest                                                   |
| `md`   | Cards at rest                                                                       |
| `lg`   | Cards on hover, the desktop dropdown, popovers                                      |
| `xl`   | The mobile navigation panel, dialogs                                                |
| `2xl`  | Maximum emphasis: home feature cards, the code block, the sign-in and sign-up cards |

### 3.7 Motion tokens

- **Durations:** `instant` 0ms, `fast` 100ms, `normal` 150ms, `moderate` 250ms, `slow` 350ms, `slower` 500ms, `slowest` 700ms.
- **Easings:** `linear`, `ease` `cubic-bezier(0.4, 0, 0.2, 1)`, `ease-in` `cubic-bezier(0.4, 0, 1, 1)`, `ease-out`
  `cubic-bezier(0, 0, 0.2, 1)`, `ease-in-out` (the same curve as `ease`) and `spring` `cubic-bezier(0.34, 1.56, 0.64, 1)`, a gentle
  overshoot.

```scss
@include transition((border-color, box-shadow)); // normal, ease
@include transition(transform, "moderate", "spring");
@include transition(opacity, 300ms); // a raw duration also works
```

Pass several properties as one list in parentheses. The timing must be an easing key: a raw `cubic-bezier()` stops the build.

### 3.8 Z-index

Use `z()` with a layer name, never a number. `DESIGN.md` lists the layers.

| Layer                       | Used by                                                       |
| --------------------------- | ------------------------------------------------------------- |
| `behind`                    | Page-wide beams and glows                                     |
| `dropdown`                  | The desktop navigation dropdown                               |
| `sticky`, `fixed`           | The header from `lg` up, and the header below `lg`            |
| `modal`                     | The mobile navigation overlay, and library dialogs and popups |
| `modal-backdrop`, `popover` | Library backdrops and positioners                             |

`base/_elements.scss` lifts the library elements onto this scale. Toasts keep the library's own layer, above it.

## 4. Theming

Two independent settings change the look:

- **Light or dark.** `next-themes` puts the class `dark` on `<html>` and follows the system by default. `.dark` redefines the tokens.
- **Preset.** `data-theme-preset` on `<html>` replaces the brand colors.

### 4.1 How a preset reaches the page

`PreferencesSubscriptions` (`src/app/_components/`) applies the preset once the preferences store has loaded, and again on every change:

- It writes the preset name to `data-theme-preset`. A named preset needs nothing else, because `themes/_presets.scss` generates a light and
  a dark rule for each name.
- For the `custom` preset it also writes inline values for `--primary`, `--primary-foreground`, `--accent-primary` and `--footer-bg`.
  `secondary` and `tertiary` keep their default values, so the signature gradient changes only its first stop.

Visitors choose a preset in My Profile, under Appearance. [`UX-FLOWS.md`](UX-FLOWS.md#persistence) describes where it is stored.

### 4.2 The six named presets

Each preset replaces `primary`, `primary-foreground`, `ring`, `secondary`, `tertiary` and `surface-elevated`. The ring equals the primary.
The primary foreground is white in light mode and black in dark mode. The first row shows the base tokens for comparison.

| Preset                         | Light: primary / secondary / tertiary               | Dark: primary / secondary / tertiary           |
| ------------------------------ | --------------------------------------------------- | ---------------------------------------------- |
| default: blue, violet, magenta | `221.2 83.2% 53.3%` / `262 94% 52%` / `330 92% 46%` | `214 100% 47%` / `268 96% 80%` / `336 94% 76%` |
| `midnight`: indigo to blue     | `243 84% 58%` / `276 90% 56%` / `208 88% 43%`       | `241 88% 68%` / `276 94% 82%` / `208 90% 74%`  |
| `ocean`: sky, teal, cool       | `199 96% 35%` / `168 94% 27%` / `220 95% 50%`       | `199 98% 62%` / `168 94% 76%` / `220 94% 70%`  |
| `sunset`: orange, red, pink    | `24 98% 39%` / `338 92% 46%` / `8 90% 44%`          | `24 98% 68%` / `338 92% 78%` / `8 90% 72%`     |
| `forest`: green, emerald, teal | `142 78% 30%` / `168 90% 27%` / `118 84% 29%`       | `142 88% 64%` / `168 90% 76%` / `118 84% 70%`  |
| `rose`: rose, violet, magenta  | `350 92% 46%` / `286 94% 48%` / `330 90% 44%`       | `336 92% 70%` / `286 94% 80%` / `356 92% 74%`  |
| `monochrome`: graphite         | `0 0% 26%` / `0 0% 40%` / `0 0% 34%`                | `0 0% 74%` / `0 0% 88%` / `0 0% 80%`           |

The footer, links, focus ring and gradient follow these tokens. Check every new screen with the default, `sunset` and `monochrome` presets
in both modes.

### 4.3 Adding a preset

1. Add an entry with a `light` and a `dark` map to `$theme-presets` in `src/styles/themes/_presets.scss`.
2. Add its `name`, `description` and `preview` colors to `THEME_PRESETS` in `src/lib/theme-presets.ts`. The `ThemePresetName` type follows
   from the keys.
3. Expect the settings card to show `name` and `description` as written. They are plain English strings, not translated messages.

### 4.4 Dark overrides in a module

Most styles need none, because the tokens change under `.dark`. When a property does not follow a token, use the global form:

```scss
.card {
  :global(.dark) & {
    border-color: color("border-strong");
  }
}
```

Do not use `@include dark` in a module. It emits `.dark &`, the module renames `.dark`, and the rule never matches `<html class="dark">`.
The dark half of `shadow`, `hover-lift` and `card-hover` has the same limit. `SharingCard.module.scss` shows the working form.

## 5. SCSS architecture

The folders under `src/styles/`:

```text
main.scss       declares the layer order and loads the folders below
abstracts/      _config, _colors, _typography, _variables, _mixins (no CSS output)
base/           _globals (custom properties), _reset, _elements
themes/         _presets
animations/     _keyframes, _transitions
utilities/      _layout, _display, _colors, _sizing, _effects
components/     _header, _navigation, _footer, _buttons, _cards, _badges
```

`_reset`, `_elements`, `_header` and `_footer` have style tests next to them (`*.styles.test.ts`).

### 5.1 Naming

| What                                      | Convention                           | Example                        |
| ----------------------------------------- | ------------------------------------ | ------------------------------ |
| CSS Module class                          | camelCase, read with brackets        | `styles["cardWrapper"]`        |
| Global component class                    | kebab-case BEM                       | `.footer__wave`                |
| Utility class, token key, function, mixin | kebab-case                           | `.items-center`, `flex-center` |
| Module file                               | Component name, next to the `.tsx`   | `Hero.module.scss`             |
| Partial shared by a few modules           | Leading underscore, `-shared` suffix | `_settings-shared.scss`        |

Combine classes with `cn` from `@arolariu/components`. For variants, map each value to a class name in a constant object, as
`about/_components/Stats.tsx` does.

```tsx
<div className={cn(styles["card"], isActive && styles["cardActive"])} />
```

### 5.2 Module template

```scss
// src/app/_components/MyComponent.module.scss
@use "../../styles/abstracts" as *;

.section {
  padding-block: space(20);
  background-color: color("background");

  @include respond-to("lg") {
    padding-block: space(24);
  }
}

.title {
  font-size: font-size("5xl");
  letter-spacing: letter-spacing("tight");
  text-wrap: balance;
}

.titleGradient {
  @include gradient-bg();
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
```

The path is relative, so its depth depends on the folder. `as abstracts` works too and keeps a namespace: `abstracts.space(4)`.

### 5.3 Reach for the library first

Compose pages from `@arolariu/components` and style the space between with a module. Write a custom primitive only when the library has no
equivalent. Both the package root and a subpath such as `@arolariu/components/accordion` work; `optimizePackageImports` in `next.config.ts`
covers the root.

### 5.4 Modules versus global BEM

- **A CSS Module** is the default for every page, route and component.
- **Global BEM** is for the site chrome only: `.header*`, `.footer*`, `.desktop-nav*` and `.mobile-nav*`.
- `_buttons.scss`, `_cards.scss` and `_badges.scss` define `.btn-*`, `.card--featured`, `.card-grid` and `.badge--*`, but nothing uses them.
  Prefer a library component plus a module.

### 5.5 Mixins that exist

| Mixin                               | Parameters and defaults                                                           | Result                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `respond-to`                        | `$breakpoint`                                                                     | Styles from the breakpoint up                                                      |
| `respond-below`                     | `$breakpoint`                                                                     | Styles up to one pixel below the breakpoint                                        |
| `flex`                              | `$direction: row`, `$justify: flex-start`, `$align: stretch`, `$wrap: nowrap`     | A flex container                                                                   |
| `flex-center`, `flex-between`       | None                                                                              | Items centered on both axes, or pushed apart and centered vertically               |
| `flex-column`, `flex-column-center` | None                                                                              | A column, or a column with items centered horizontally                             |
| `stack`                             | `$gap: space(4)`                                                                  | A column with a gap                                                                |
| `spaced-children`                   | `$spacing: space(4)`                                                              | A top margin on every direct child but the first                                   |
| `grid`                              | `$columns: 1`, `$gap: space(4)`                                                   | Equal columns                                                                      |
| `responsive-grid`                   | `$mobile: 1`, `$tablet: 2`, `$desktop: 3`, `$gap: space(6)`, `$desktop-gap: null` | Equal columns that change at `md` and `lg`                                         |
| `container`                         | `$max-width: 80rem`                                                               | A centered block with side padding that widens at `lg`                             |
| `shadow`                            | `$level: "md"`                                                                    | Elevation (see [section 3.6](#36-elevation))                                       |
| `transition`                        | `$properties: all`, `$dur: "normal"`, `$timing: "ease"`                           | A transition (see section 3.7)                                                     |
| `hover-lift`                        | `$distance: -2px`                                                                 | Lift and the `lg` shadow on hover, with the transition                             |
| `card-hover`                        | `$shadow-level: "lg"`, `$border-alpha: 0.3`, `$border-color: "primary"`           | Tinted border and shadow on hover, with the transition; the element needs a border |
| `gradient-bg`                       | `$direction: to right`                                                            | The signature gradient                                                             |
| `backdrop-blur`                     | `$blur: 8px`                                                                      | A backdrop blur, with the Safari prefix                                            |
| `orb`                               | `$size: 10rem`, `$blur: 48px`, `$color: hsl(var(--primary) / 0.2)`                | A blurred circle that is absolutely positioned and ignores the pointer             |
| `image-drop-shadow`                 | None                                                                              | A soft shadow that follows the shape of the image                                  |
| `icon-size`                         | `$size`                                                                           | Equal width and height                                                             |
| `text-muted`                        | `$size: "xs"`                                                                     | The muted text color; the font size does not resolve, so set it yourself           |
| `truncate`                          | None                                                                              | One line with an ellipsis                                                          |
| `line-clamp`                        | `$lines: 2`                                                                       | Several lines with an ellipsis                                                     |
| `visually-hidden`                   | None                                                                              | Hidden on screen, available to screen readers                                      |
| `focus-ring`                        | None                                                                              | A 2px `ring` outline with a 2px offset on `:focus-visible`                         |
| `reduced-motion`                    | Content block                                                                     | Styles for visitors who prefer reduced motion                                      |
| `dark`                              | Content block                                                                     | A dark override that works only in global partials (see section 4.4)               |

Document a new helper with a `///` comment block like its neighbors: `@param`, `@group` and `@example`. The blocks serve readers, because no
SassDoc generator is installed.

### 5.6 Keyframes belong to the module

A module renames its `@keyframes` and the animation names it uses. Define an animation in the module that plays it. The keyframes in
`animations/_keyframes.scss` are out of reach for a module.

## 6. Component patterns

[`DESIGN.md`](DESIGN.md#components) describes how components look. This section describes how to build them.

### 6.1 The island pattern

```text
page.tsx               Server Component: data and metadata
└─ island.tsx          Client Component: the interactive boundary
   ├─ _components/     route-local components, each next to its CSS Module
   └─ _effects/        decorative client visuals (app root only)
```

[`AGENTS.md`](../../AGENTS.md) owns the rules for what may run on the client.

### 6.2 The home hero

Reference: `src/app/_components/Hero.tsx` and `Hero.module.scss`.

- One `h1` with one gradient span, muted text below it, and one call to action.
- One column below `lg`, two from `lg` up: words on the left, ornament on the right.
- `TechSphere` appears from `lg`. Below `sm` a small pulsing orb takes its place.
- Two orbs sit in opposite corners and pulse over 8 and 6 seconds, so they never move in step.
- The text scales in, but it is visible from the first paint. Never hide primary content behind an entrance that starts at `opacity: 0`.
- The beams belong to the page, not to the hero. `src/app/island.tsx` renders them twice: at `z("behind")` for the page, and at
  `z("modal-backdrop")` for a strip across the header that fades out below it. Both ignore the pointer.

### 6.3 Section rhythm

The About page (`src/app/about/island.tsx`) is the model for an editorial page: hero, mission, values, stats, navigation, FAQ, call to
action. Each section is a route-local component with its own module. The FAQ uses the library `Accordion`. Treat the order as a template,
not as a rule.

![About](docs/screenshots/08-about-desktop-light.webp)

### 6.4 Cards

1. Use the library `Card` for a generic card.
2. Write a route-local module card for a one-off visual, such as `about/_components/Mission.module.scss`. `card-hover` adds the standard
   hover effect.

### 6.5 Buttons and links

- **Actions** use the library `Button`. Variants: `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`. Sizes: `default`, `xs`,
  `sm`, `lg`, `icon`, `icon-xs`, `icon-sm`, `icon-lg`.
- **Navigation** uses a real link. `Button` always has button semantics and has no `asChild`, so never render a link through it. Style the
  Next.js `Link` instead: `className={buttonVariants({variant, size})}`. `buttonVariants` works in a Server Component when it comes from the
  package root.
- Use one filled primary action per view. Make a second one an outline or a ghost.

### 6.6 Icons

Site icons are Tabler icons from `react-icons/tb`. Company logos in `Experience.tsx` come from `react-icons/si` and `react-icons/cg`. Site
code does not import `lucide-react`; library components use it internally. Use one icon per card header or action.

### 6.7 Header, navigation and footer

These use global BEM, not modules.

- **Header.** `header__start` holds the brand, `header__center` the desktop navigation, and `header__end` the account controls and the theme
  toggle. The bar is fixed below `lg` and joins the page flow from `lg`.
- **Desktop navigation.** Dropdowns appear on hover with an opacity transition. `useWindowSize` swaps the desktop and mobile navigation at
  768px, below the `lg` step where the bar stops being fixed.
- **Mobile navigation.** A 20rem panel opens on the left over a translucent backdrop. It has no slide animation; only the expand icon
  rotates.
- **Footer.** A `footer-bg` slab with an SVG wave on top and a grid of one, two or three columns.
- **Print.** The header and the footer are hidden.

![Mobile navigation open](docs/screenshots/07-mobile-nav-open-light.webp)

### 6.8 Feedback and overlays

- Show toasts through `@/lib/notify`. The provider stack mounts the only toaster, so do not add another.
  [`UX-FLOWS.md`](UX-FLOWS.md#dialogs-and-toasts) lists how long each kind stays.
- Give every library `Dialog` a translated `closeLabel`.

## 7. Decorative motifs

Reuse one of these before inventing something new.

| Motif              | Source                                                                                           | Use                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Orb                | `@include orb(…)`, tinted with `color-alpha(…, 0.2)` or `0.3`                                    | Behind heroes and calls to action                                        |
| Pulsing orb        | `motion.div` with `scale: [1, 1.2, 1]` and `opacity: [0.3, 0.5, 0.3]`, looping in 4 to 8 seconds | Hero accent                                                              |
| Beams              | `BackgroundBeams` from the library                                                               | Behind the home page; in the hero and the call to action of The Platform |
| Grid               | Two 1px `linear-gradient` layers tinted with `secondary` and `tertiary`                          | The hero and the call to action of About (50px) and The Platform (48px)  |
| Gradient text      | `gradient-bg` with `background-clip: text`                                                       | Wordmark, hero title or one key phrase                                   |
| Call-to-action rim | A gradient sibling inset by `-1px` behind the pill                                               | Home hero                                                                |
| Frosted surface    | `@include backdrop-blur(…)` on a translucent card                                                | Code block, auth and About cards, invoice overlays and toolbars          |
| `TechSphere`       | `src/app/_effects/`, a Three.js scene                                                            | Home hero                                                                |
| Footer wave        | `.footer__wave`                                                                                  | Top edge of the footer                                                   |

Avoid shadows on text, several gradients in one block, white panels on a white page without a border or shadow, and decorative emoji.

## 8. Motion vocabulary

### 8.1 Principles

- **Loop atmosphere, transition state.** Orbs loop forever. Hover and focus use one short transition.
- **Move a little.** Lift by 2 to 4 pixels and scale gently. Only loaders spin.
- **Break the lockstep.** Give loops different periods, so they do not pulse together.

### 8.2 Which tool

- **SCSS** (`@include transition`) for hover, focus and other changes of one state.
- **`motion/react`** for entrances, loops and scroll reveals. Reveals use `useInView` or `whileInView`, usually with `once: true` and a
  `-100px` margin.

### 8.3 Reduced motion

- **Covered:** the global rule in `animations/_transitions.scss` collapses every CSS animation and transition, and `TechSphere` stops.
- **Not covered:** `motion/react`. The app sets no `MotionConfig`, so its animations keep running. Gate a new one with `useReducedMotion()`.
- Never let content depend on an animation finishing.

## 9. Accessibility

- **Focus.** Library components ship a `:focus-visible` ring. In a module, use `@include focus-ring` or write the same outline. Never remove
  an outline without a replacement.
- **Names.** Icon-only controls need a translated `aria-label`.
- **Structure.** Use landmarks, headings in order and one `h1` per page.
- **Contrast.** Text needs 4.5:1 against what is really behind it, including orbs and beams. [`DESIGN.md`](DESIGN.md#colors) lists measured
  pairs and the ones that fail. On `muted`, set text in `foreground`, not `muted-foreground`. On white, `secondary` measures 7.0:1 and
  `muted-foreground` about 4.8:1.
- **Contrast preferences.** `_globals.scss` switches tokens for `prefers-contrast: more` and forced colors. Do not override them.
- **Font.** Every layout must survive the switch to Atkinson Hyperlegible.
- **Automated checks.** `src/accessibility/full-site.spec.tsx` and `src/app/aria-snapshots.spec.tsx` cover the main public pages. The
  library has its own guide, `packages/components/ACCESSIBILITY.md`.

## 10. Building a new surface

[`AGENTS.md`](../../AGENTS.md) owns the workflow, the commands and the test targets. This is the design checklist:

1. **Place it.** Start with a route-local component and a module. Share it once two unrelated routes use it.
2. **Split it.** Keep `page.tsx` on the server and put interactivity in `island.tsx`.
3. **Style it with accessors.** No literal colors, spacing, radii, layers or width queries.
4. **Reuse a motif** from section 7.
5. **Check the theme.** Light and dark, with the default, `sunset` and `monochrome` presets.
6. **Check the type.** Switch to the dyslexia-friendly font and use the longest translation.
7. **Check motion and contrast.** Reduced motion, focus rings, and text over translucent surfaces.
8. **Translate it** into English, Romanian and French, then run `npm run generate:i18n`.
9. **Test it.** Put `Foo.test.tsx` and `Foo.stories.tsx` next to `Foo.tsx`.

## 11. Cheat sheet

```scss
@use "../../styles/abstracts" as *; // the depth depends on the folder

// Accessors
color("primary")      color-alpha("primary", 0.1)   static-color("white")
font-size("5xl")      font-weight("semibold")       line-height("tight")   letter-spacing("tight")
space(8)              breakpoint("lg")              z("content")           radius("xl")
shadow("md")          duration("normal")            easing("ease")         blur-size("lg")

// Layout
@include respond-to("lg")         @include respond-below("md")
@include flex-center              @include flex-between
@include stack(space(6))          @include container
@include grid(3, space(6))        @include responsive-grid(1, 2, 3, space(8))

// Effects
@include shadow("md")             @include transition((border-color, box-shadow))
@include hover-lift(-4px)         @include card-hover("lg", 0.3, "primary")
@include gradient-bg()            @include backdrop-blur(8px)
@include orb(10rem, 48px, color-alpha("primary", 0.2))

// Text and accessibility
@include truncate                 @include line-clamp(3)
@include visually-hidden          @include focus-ring
@include reduced-motion { … }

// Dark override in a module
:global(.dark) & { … }
```

## 12. Known design-system gaps

Styling problems in the current code. [`UX-FLOWS.md`](UX-FLOWS.md#known-gaps) lists the behavior gaps.

| Gap                                                                                                                                                                                   | Where                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `@include dark` and the dark half of `shadow`, `hover-lift` and `card-hover` have no effect in a CSS Module, but many modules use them.                                               | Mostly the invoice modules                                                                |
| `text-muted` emits a `font-size()` call that never resolves.                                                                                                                          | `_mixins.scss`                                                                            |
| Channel tokens used as colors, such as `color: var(--muted-foreground)`, are invalid.                                                                                                 | The three allergen modules, `Technologies.module.scss`                                    |
| Some declarations read custom properties that nothing defines: `--primary-rgb`, `--color-primary`, `--color-primary-rgb`, `--color-destructive-rgb`, `--radius-md` and `--radius-lg`. | Create-invoice modules, `AllergenSummaryChart`, `InvoiceHealthScore`, The Platform `Hero` |
| `--gradient-from`, `--gradient-via` and `--gradient-to` are written for a custom preset, but no stylesheet reads them.                                                                | `PreferencesSubscriptions.tsx`                                                            |
| The preview of the default preset shows cyan, purple and pink. The real default is blue, violet and magenta.                                                                          | `src/lib/theme-presets.ts`                                                                |
| Comments describe a `useThemePreset` hook that does not exist.                                                                                                                        | `main.scss`, `_presets.scss`, `themes/_index.scss`, `theme-presets.ts`                    |
| Nothing uses `.btn-*`, `.card--featured`, `.card-grid`, `.badge--*`, most utility classes, the classes in `_transitions.scss` or the global keyframes.                                | `styles/components/`, `styles/utilities/`, `styles/animations/`                           |
| Nothing reads the `surface`, `surface-elevated`, `inverse-surface` and `inverse-foreground` tokens, the `instant`, `slower` and `slowest` durations, or any easing except `ease`.     | `_globals.scss`, `_variables.scss`                                                        |
| `muted-foreground` on `muted`, and the light-mode status colors with their foregrounds, fall below 4.5:1.                                                                             | `_globals.scss`                                                                           |
| Body text crosses an orb on The Platform and the beams on the home hero.                                                                                                              | The Orb Contrast Rule in `DESIGN.md`                                                      |
| `motion/react` animations ignore `prefers-reduced-motion`.                                                                                                                            | The home hero and the scroll reveals                                                      |

## 13. References

- **Theming:** `src/lib/theme-presets.ts`, `src/stores/preferencesStore.ts`, `src/app/_components/PreferencesSubscriptions.tsx`
- **Fonts:** `src/contexts/FontContext.tsx`
- **Library tokens:** `packages/components/src/index.css`
- **RFCs:** [1003 internationalization](../../docs/rfc/1003-internationalization-system.md),
  [1005 state management](../../docs/rfc/1005-state-management-zustand.md),
  [1006 component library](../../docs/rfc/1006-component-library-architecture.md),
  [1007 frontend patterns](../../docs/rfc/1007-advanced-frontend-patterns.md),
  [1008 SCSS architecture](../../docs/rfc/1008-scss-system-architecture.md)
- **Website rules:** [`AGENTS.md`](AGENTS.md)

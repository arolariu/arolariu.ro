# RFC 1008: SCSS System Architecture

- **Status**: Implemented
- **Date**: 2026-02-05
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `sites/arolariu.ro/src/styles/`, SCSS Modules across `sites/arolariu.ro/src/app/`

---

## Summary

The website is styled with SCSS. A small set of global partials holds the tokens, the element defaults and the site chrome. Every page and
component keeps its own styles in a CSS Module next to its code. Colors are CSS custom properties, so light mode, dark mode and theme
presets change at runtime without a rebuild.

This RFC records what was decided and why. Two other documents hold the rest:

- [`DESIGN_SYSTEM.md`](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN_SYSTEM.md) explains how to use the system:
  helpers, mixin signatures, examples and known styling gaps.
- [`DESIGN.md`](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN.md) holds the visual rules and token values.

---

## Context

The website needs a styling approach that:

- keeps class names from colliding as the number of components grows;
- shares one set of color, spacing, type and breakpoint tokens;
- stops the build on an unknown token instead of shipping a wrong value;
- switches theme at runtime;
- adds no client runtime, so Server Components can use it;
- works beside `@arolariu/components`, which ships its own stylesheet and its own tokens.

Three facts about the environment shape the solution:

- The component library's stylesheet does not use cascade layers, and a website change must not edit it.
- A CSS Module renames every class in its file, including a class that is meant to match an element outside the module.
- `next-themes` marks dark mode with a plain `dark` class on `<html>`.

---

## Decision

### Global partials and CSS Modules

The global styles follow an adapted 7-1 pattern.

```text
sites/arolariu.ro/src/styles/
├── abstracts/     # tokens, functions and mixins; no CSS output
├── base/          # custom properties, reset, element defaults
├── themes/        # preset overrides
├── animations/    # keyframes, transition classes, reduced-motion clamp
├── utilities/     # small global helper classes
├── components/    # header, navigation, footer and a few shared classes
└── main.scss      # entry point; declares the layer order
```

- There is no `pages` folder, because page styles live in CSS Modules. There is no `vendors` folder, because third-party CSS comes from npm
  packages.
- `src/app/globals.scss` is the only global entry, and it only loads `main.scss`. The root layout imports it after the library stylesheet.
  The global error and not-found screens import both again, because they render outside the root layout.
- Everything else is a CSS Module next to its component. New global classes are reserved for the site chrome.

### Cascade layers

`main.scss` declares one order and loads each folder into its layer:

```scss
@layer base, themes, animations, utilities, components;
```

A later layer wins, whatever the selector specificity. The library stylesheet and the CSS Modules stay outside the layers. Unlayered
declarations beat layered ones, so a module overrides a global style without `!important`.

The global partials use `!important` in two places only:

| Where                          | Why                                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `base/_elements.scss`          | Lifts library dialogs, backdrops and positioners, which set their own `z-index`, onto the site's scale |
| `animations/_transitions.scss` | Makes the reduced-motion clamp win over every CSS animation and transition, including those in modules |

For important declarations the order reverses, so both rules also beat an `!important` outside the layers.

### Color tokens as HSL channels

Each color token stores three HSL channels, for example `221.2 83.2% 53.3%`. `:root` holds the light value and `.dark` the dark one. One
token can then produce a solid color or any transparency of it.

- `color("primary")` returns `hsl(var(--aro-primary, var(--primary)))`. `color-alpha("primary", 0.2)` adds the alpha channel.
- Both accept only the names in `$color-vars`. An unknown name stops the build.
- Each token has a namespaced mirror, `--aro-<name>: var(--<name>)`. `$css-prefix` sets the prefix.
- A bare `var(--primary)` is not a color, so a declaration that uses it alone is invalid.

Library components read their own `--ac-*` tokens, which use OKLCH. The two sets stay separate, so the site's blue and the library's blue
are close but not equal.

### Presets as data

`$theme-presets` in `themes/_presets.scss` is a map of the named presets. A loop turns each entry into a `[data-theme-preset="name"]` rule
and a matching `.dark` rule. `PreferencesSubscriptions` writes the attribute on `<html>` once the preferences store has loaded.

The `custom` preset is the exception. Its colors come from the visitor, so the same component writes them as inline custom properties. It
replaces the primary color, not the whole triad, so the signature gradient changes only its first stop.

### Class names

| Where                         | Convention                    | Example               |
| ----------------------------- | ----------------------------- | --------------------- |
| CSS Modules                   | camelCase, read with brackets | `styles["cardTitle"]` |
| Global partials               | kebab-case BEM                | `.footer__wave`       |
| Token keys, functions, mixins | kebab-case                    | `respond-below`       |

A module already scopes its names, so BEM prefixes would add nothing there. Global classes have no scope, so BEM supplies it.

`noPropertyAccessFromIndexSignature` in the root `tsconfig.json` enforces bracket access. TypeScript does not know which classes exist:
Next.js types a module as an index signature, so a misspelled name compiles and renders no class.

### One compilation per module

Each CSS Module compiles on its own. A module that needs the helpers loads them by relative path:

```scss
@use "../../styles/abstracts" as *;
```

The abstracts output no CSS, so loading them in every module adds nothing to the bundle. Two consequences follow:

- A module renames its keyframes and the animation names it uses. It must define the animations it needs and cannot reach the global ones.
- A configuration override reaches only the file that makes it.

### Dark overrides inside a module

Most dark styling needs no rule, because the tokens change under `.dark`. When a property does not follow a token, a module writes the
global form:

```scss
.card {
  border-color: color("border");

  :global(.dark) & {
    border-color: color("border-strong");
  }
}
```

The `dark` mixin emits a plain `.dark &`, and so does the dark half of the `shadow` mixin. A module renames that class, so the rule never
matches `<html class="dark">`. Both work only in the global partials.

### Configuration flags

`abstracts/_config.scss` holds the compile-time settings.

| Setting                                      | Default           | Effect                                                                                                               |
| -------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `$enable-fluid-type`                         | `true`            | `font-size()` returns a `clamp()` from `xl` up                                                                       |
| `$fluid-min-viewport`, `$fluid-max-viewport` | `320px`, `1280px` | The viewport range in which fluid sizes grow                                                                         |
| `$base-font-size`                            | `16px`            | The root size assumed by the fluid size formula                                                                      |
| `$enable-logical-properties`                 | `true`            | Element defaults and the `container` mixin use properties such as `margin-inline`                                    |
| `$enable-reduced-motion`                     | `true`            | Emits the global clamp and wraps `reduced-motion` content in its media query; without it, the content always applies |
| `$enable-high-contrast`                      | `true`            | Emits the token overrides for `prefers-contrast: more` and forced colors                                             |
| `$enable-print-styles`                       | `true`            | Emits the global print rules, which hide the header and footer                                                       |
| `$enable-css-layers`                         | `true`            | Loads the global partials into cascade layers                                                                        |
| `$css-prefix`                                | `"aro"`           | The prefix of the mirrored tokens                                                                                    |

`$default-duration` and `$default-easing` are declared there too, but nothing reads them.

To change the whole site, edit `_config.scss`. `@use "…/abstracts" with (…)` also works, but it changes only the stylesheet that contains
it. No stylesheet does this today.

### Exception: the worker playground

`/playground/workers` has no CSS Module. It is a development-only page and uses utility-style class names, most of which have no rule. It is
not a pattern to copy.

---

## Consequences

What the decision gives:

- Styles need no client runtime, so Server Components can use all of them.
- An unknown token stops the build.
- Global styles cannot override a component by accident.
- A new named preset is one map entry plus its display metadata. No component changes.

What it costs:

- Class names are not type-checked.
- The relative path to the abstracts changes when a file moves.
- A dark override can be written in two ways, and the shorter one does nothing inside a module.
- The server does not know the chosen preset, so the default colors show until the preferences store has loaded.
- Two token sets coexist, so a library control and a site element never match exactly by default.
- Global classes have no import to follow, so unused ones are easy to leave behind.

[`DESIGN_SYSTEM.md`](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN_SYSTEM.md#12-known-design-system-gaps) lists
the places where the code does not follow this decision yet.

---

## Alternatives Considered

| Alternative                            | Why it was not chosen                                                 |
| -------------------------------------- | --------------------------------------------------------------------- |
| Tailwind only                          | No mixins or functions, and complex styles become hard to maintain    |
| CSS-in-JS (Emotion, styled-components) | Adds runtime cost and bundle size, and does not fit Server Components |
| vanilla-extract                        | More build complexity, a new syntax to learn and a smaller ecosystem  |
| CSS Modules with plain CSS             | No mixins, no functions and no compile-time check of token names      |
| SCSS without CSS Modules               | No automatic scoping, so class names can collide                      |
| BEM everywhere                         | Verbose, and redundant where a module already scopes the names        |

---

## References

- [RFC 1006: Component Library Architecture](./1006-component-library-architecture.md)
- [RFC 1007: Advanced Frontend Patterns](./1007-advanced-frontend-patterns.md)
- [`DESIGN_SYSTEM.md`](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN_SYSTEM.md): how to build with the system
- [`DESIGN.md`](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN.md): visual rules and token values
- [Root `AGENTS.md`](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md): repository rules, versions and commands

---

## Appendix: Color Token Contract

`base/_globals.scss` defines these tokens. A new token needs a value on `:root` and `.dark`, an entry in `$prefixed-color-vars` in the same
file, and an entry in `$color-vars` in `abstracts/_colors.scss`.

| Token                                                      | Purpose                                                          |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| `background`, `foreground`                                 | Page background and default text                                 |
| `surface`, `surface-elevated`                              | Plain surface and raised surface                                 |
| `inverse-surface`, `inverse-foreground`                    | Panel in the opposite mode and its text                          |
| `card`, `card-foreground`                                  | Card background and its text                                     |
| `popover`, `popover-foreground`                            | Popover background and its text                                  |
| `primary`, `primary-foreground`                            | Main brand color and the text on it                              |
| `secondary`, `secondary-foreground`                        | Secondary brand color and the text on it                         |
| `tertiary`, `tertiary-foreground`                          | Tertiary brand color and the text on it                          |
| `muted`, `muted-foreground`                                | Quiet fills and secondary text                                   |
| `accent`, `accent-foreground`                              | Highlighted fills and the text on them                           |
| `destructive`, `destructive-foreground`                    | Errors and destructive actions, and the text on them             |
| `success`, `warning`, `info` and their `-foreground` pairs | Status colors and the text on them                               |
| `border`, `border-strong`                                  | Borders, and a stronger border for tinted surfaces               |
| `input`, `ring`                                            | Field outlines and the focus ring                                |
| `link`, `link-foreground`, `accent-primary`                | Aliases of `tertiary` in light mode and `secondary` in dark mode |
| `footer-bg`                                                | Alias of `primary` for the footer                                |

The same block defines `--radius`, which is a length and not part of this contract.

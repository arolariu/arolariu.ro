# RFC 1008: SCSS System Architecture

- **Status**: Implemented
- **Date**: 2026-02-05 (updated 2026-12-31)
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `sites/arolariu.ro/src/styles/`, SCSS Modules across `src/app/`

---

## Abstract

This RFC documents the SCSS Module system architecture for the arolariu.ro frontend. Built on the 7-1 pattern with CSS Modules for scoping,
the system provides a scalable, maintainable approach to styling React components with full SCSS preprocessing capabilities.

Key features:

- **7-1 Pattern Architecture**: Organized SCSS partials for variables, mixins, base styles, themes, animations, and components
- **CSS Modules**: Scoped styles preventing class name collisions
- **Design Token Integration**: SCSS functions that reference CSS variables for theming
- **Mobile-First Responsive**: Comprehensive mixin library for responsive design
- **Consistent Spacing Scale**: Standardized design tokens for spacing and breakpoints
- **SassDoc Documentation**: Public APIs documented with `///` annotations (`@group`, `@param`, `@return`, `@example`); the `_colors.scss`
  members currently have only a file-level block
- **Feature Flags**: Configurable system via `_config.scss` (fluid type, logical properties, reduced motion, high contrast, print styles,
  CSS layers)

---

## 1. Motivation

### 1.1 Problem Statement

The arolariu.ro frontend requires a styling solution that:

1. **Scalable Organization**: Clear file structure for growing codebase
2. **Scope Isolation**: Prevent class name collisions without runtime overhead
3. **Design Consistency**: Shared design tokens across all components
4. **Full CSS Power**: Variables, mixins, nesting, functions
5. **Theme Support**: Light/dark mode with runtime switching
6. **Type Safety**: Predictable class name access in TypeScript
7. **Component Integration**: Work seamlessly with shared component library

### 1.2 Design Goals

- **SCSS Modules**: Combine SCSS power with automatic scoping
- **7-1 Pattern**: Industry-standard file organization
- **Consistent Design Tokens**: Standardized spacing and breakpoint scales
- **CSS Variable Integration**: Runtime theming via CSS custom properties
- **Mobile-First**: Consistent responsive design approach
- **DRY Code**: Comprehensive mixin/function library
- **Documentation**: Self-documenting with error messages

---

## 2. Technical Design

### 2.1 Architecture Overview (7-1 Pattern)

```text
sites/arolariu.ro/src/styles/
├── abstracts/                    # No CSS output - configuration only
│   ├── _index.scss              # Barrel export (@forward)
│   ├── _config.scss             # Feature flags, namespace prefix, defaults
│   ├── _variables.scss          # Spacing, breakpoints, z-index, radius, shadows, motion, blur, opacity
│   ├── _colors.scss             # CSS variable references, color functions
│   ├── _typography.scss         # Font families, sizes, weights, line-heights
│   └── _mixins.scss             # Responsive, flexbox, grid, effects, decorative
├── base/                         # Design tokens, reset, and element defaults
│   ├── _index.scss
│   ├── _globals.scss            # :root / .dark design-token custom properties
│   ├── _reset.scss
│   └── _elements.scss
├── themes/                       # Theme documentation and presets
│   ├── _index.scss
│   └── _presets.scss            # Preset-specific overrides
├── animations/                   # Keyframes and transitions
│   ├── _index.scss
│   ├── _keyframes.scss          # All @keyframes definitions
│   └── _transitions.scss        # Transition utilities
├── components/                   # Shared global component styles
│   ├── _index.scss
│   ├── _header.scss
│   ├── _navigation.scss
│   ├── _footer.scss
│   ├── _buttons.scss
│   ├── _cards.scss
│   └── _badges.scss
├── utilities/                    # Optional utility classes
│   ├── _index.scss
│   ├── _layout.scss
│   ├── _display.scss
│   ├── _colors.scss
│   ├── _sizing.scss
│   └── _effects.scss
└── main.scss                     # Entry point - loads all partials into cascade layers
```

### 2.2 Import Order (main.scss)

```scss
@use "sass:meta";

// 1. Abstracts - Variables, mixins, functions (no CSS output)
@use "abstracts" as *;

// Cascade-layer order (later layers win)
@if $enable-css-layers {
  @layer base, themes, animations, utilities, components;
}

@mixin load-system-layer($layer-name, $module-path) {
  @if $enable-css-layers {
    @layer #{$layer-name} {
      @include meta.load-css($module-path);
    }
  } @else {
    @include meta.load-css($module-path);
  }
}

// 2. Base - Design tokens, reset, element defaults
@include load-system-layer("base", "base");

// 3. Themes - Theme preset overrides
@include load-system-layer("themes", "themes");

// 4. Animations - Keyframes, transitions
@include load-system-layer("animations", "animations");

// 5. Utilities - Utility classes
@include load-system-layer("utilities", "utilities");

// 6. Components - Shared component styles
@include load-system-layer("components", "components");
```

Each system partial is loaded into its own cascade layer. CSS Module rules and the component-library stylesheet are unlayered, so their
normal declarations override every global layer. Only the global `!important` rules still win, even over an `!important` in a module,
because important declarations reverse the layer order: the dialog, backdrop and positioner `z-index` in `base/_elements.scss` and the
reduced-motion clamp in `animations/_transitions.scss`.

### 2.3 CSS Module Files

Component-scoped styles live alongside their React components:

```text
src/app/
├── _components/
│   ├── Hero.tsx
│   └── Hero.module.scss         # Scoped to Hero component
├── auth/
│   ├── island.tsx
│   └── island.module.scss       # Auth island styles
└── about/
    ├── page.module.scss         # Page-level styles
    └── _components/
        ├── Hero.tsx
        └── Hero.module.scss     # Component-scoped styles
```

### 2.4 Build Integration

SCSS is processed automatically by Next.js:

1. `app/globals.scss` is imported in `layout.tsx`, and again by the global error and not-found pages, which render outside it
2. `app/globals.scss` loads `src/styles/main.scss`
3. CSS Modules compiled with unique class names
4. Dart Sass used for SCSS compilation
5. CSS variables from `styles/base/_globals.scss` are available at runtime

---

## 3. Variables API

Unless a subsection names another file, these maps are defined in `src/styles/abstracts/_variables.scss`, each with a helper function that
fails compilation on an unknown key.

### 3.1 Spacing Scale

Standardized spacing scale for consistent design:

```scss
// Usage: space(4) returns 1rem (16px)
$spacing: (
  0: 0,
  0.5: 0.125rem,
  // 2px
  1: 0.25rem,
  // 4px
  2: 0.5rem,
  // 8px
  3: 0.75rem,
  // 12px
  4: 1rem,
  // 16px (base)
  5: 1.25rem,
  // 20px
  6: 1.5rem,
  // 24px
  8: 2rem,
  // 32px
  10: 2.5rem,
  // 40px
  12: 3rem,
  // 48px
  16: 4rem,
  // 64px
  20: 5rem,
  // 80px
  24: 6rem,
  // 96px
   // ... plus 1.5, 2.5, 3.5, 7, 9, 11, 14 and 28-96 (34 keys total)
);

// Helper function with error handling
@function space($key) {
  @if map.has-key($spacing, $key) {
    @return map.get($spacing, $key);
  }
  @error "Unknown spacing key: #{$key}. Available: #{map.keys($spacing)}";
}
```

### 3.2 Breakpoints

Responsive breakpoints for mobile-first design:

```scss
// Usage: breakpoint('md') returns 768px
$breakpoints: (
  "2xsm": 320px,
  // Mobile-first (custom)
  "xsm": 480px,
  // Small phones (custom)
  "sm": 640px,
  // Standard mobile
  "md": 768px,
  // Tablets
  "lg": 1024px,
  // Small desktop
  "xl": 1280px,
  // Desktop
  "2xl": 1440px,
  // Large desktop (custom)
  "3xl": 1976px, // Ultra-wide (custom)
);

@function breakpoint($key) {
  @if map.has-key($breakpoints, $key) {
    @return map.get($breakpoints, $key);
  }
  @error "Unknown breakpoint: #{$key}. Available: #{map.keys($breakpoints)}";
}
```

### 3.3 Z-Index Layers

Organized layering system:

```scss
// Usage: z('modal') returns 1050
$z-index: (
  "behind": -1,
  "base": 0,
  "raised": 1,
  "content": 10,
  "content-high": 20,
  "overlay-subtle": 50,
  "dropdown": 1000,
  "sticky": 1020,
  "fixed": 1030,
  "modal-backdrop": 1040,
  "modal": 1050,
  "popover": 1060,
  "tooltip": 1070,
  "toast": 1080,
);

@function z($key) {
  @if map.has-key($z-index, $key) {
    @return map.get($z-index, $key);
  }
  @error "Unknown z-index key: #{$key}. Available: #{map.keys($z-index)}";
}
```

### 3.4 Border Radius

```scss
// Usage: radius('xl') returns 0.75rem
$border-radius: (
  "none": 0,
  "sm": 0.125rem,
  // 2px
  "md": 0.375rem,
  // 6px
  "lg": 0.5rem,
  // 8px
  "xl": 0.75rem,
  // 12px
  "2xl": 1rem,
  // 16px
  "3xl": 1.5rem,
  // 24px
  "full": 9999px,
);
```

### 3.5 Typography (from _typography.scss)

```scss
// Font sizes - Usage: font-size('xl') returns clamp(1.125rem, 1.0833rem + 0.21vw, 1.25rem)
// (fluid by default; returns 1.25rem when $enable-fluid-type is false)
@function font-size($key);

// Font weights - Usage: font-weight('bold') returns 700
@function font-weight($key);

// Line heights - Usage: line-height('relaxed') returns 1.625
@function line-height($key);

// Letter spacing - Usage: letter-spacing('tight') returns -0.025em
@function letter-spacing($key);
```

### 3.6 Colors (from _colors.scss)

```scss
// Only names listed in $color-vars are accepted; unknown names fail compilation.
// Each value reads the --aro-* alias ($css-prefix) with the unprefixed variable as fallback.
// Usage: color('primary') returns hsl(var(--aro-primary, var(--primary)))
@function color($name) {
  @if map.has-key($color-vars, $name) {
    $var-name: map.get($color-vars, $name);
    $prefixed-var: _prefixed-css-var($var-name);
    @return hsl(var(#{$prefixed-var}, var(#{$var-name})));
  }
  @error "Unknown color: #{$name}. Available: #{map.keys($color-vars)}";
}

// With alpha - Usage: color-alpha('primary', 0.5) returns hsl(var(--aro-primary, var(--primary)) / 0.5)
@function color-alpha($name, $alpha) {
  @if map.has-key($color-vars, $name) {
    $var-name: map.get($color-vars, $name);
    $prefixed-var: _prefixed-css-var($var-name);
    @return hsl(var(#{$prefixed-var}, var(#{$var-name})) / #{$alpha});
  }
  @error "Unknown color: #{$name}. Available: #{map.keys($color-vars)}";
}

// Non-themed values - Usage: static-color('white'), 'black', 'transparent', or 'current'
@function static-color($name);
```

### 3.7 Shadows, Motion, Blur, and Opacity

`_variables.scss` also defines these token maps. Each accessor raises `@error` for an unknown key.

| Map                          | Keys                                                                                                         | Accessor          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------- |
| `$shadows` / `$shadows-dark` | `none`, `sm`, `md`, `lg`, `xl`, `2xl`                                                                        | `shadow($level)`  |
| `$durations`                 | `instant` 0ms, `fast` 100ms, `normal` 150ms, `moderate` 250ms, `slow` 350ms, `slower` 500ms, `slowest` 700ms | `duration($key)`  |
| `$easings`                   | `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `spring`                                             | `easing($key)`    |
| `$blurs`                     | `sm` 2px, `md` 4px, `lg` 8px, `xl` 12px, `2xl` 16px                                                          | `blur-size($key)` |
| `$opacities`                 | `subtle` 0.05, `light` 0.1, `medium` 0.2, `semi` 0.5, `heavy` 0.8, `near` 0.9, `full` 1                      | `opacity($key)`   |

`shadow($level)` returns the light value from `$shadows`; `$shadows-dark` holds the dark-mode values used by the `shadow` mixin (§7.3).

---

## 4. Mixins API

All mixins are defined in `src/styles/abstracts/_mixins.scss`.

### 4.1 Responsive Mixins

```scss
// Mobile-first (min-width) - PREFERRED. Both mixins raise @error for an unknown name (guards omitted here).
// Usage: @include respond-to('md') { ... }
@mixin respond-to($breakpoint) {
  @media (min-width: map.get($breakpoints, $breakpoint)) {
    @content;
  }
}

// Max-width (for mobile-only styles)
// Usage: @include respond-below('md') { ... }
@mixin respond-below($breakpoint) {
  @media (max-width: calc(map.get($breakpoints, $breakpoint) - 1px)) {
    @content;
  }
}

// Between breakpoints: nest respond-below inside respond-to
// Usage: @include respond-to('sm') { @include respond-below('lg') { ... } }
```

### 4.2 Flexbox Mixins

```scss
// Full flexbox control
// Usage: @include flex(row, center, center, wrap)
@mixin flex($direction: row, $justify: flex-start, $align: stretch, $wrap: nowrap);

// Common shortcuts
@mixin flex-center; // justify-content: center; align-items: center
@mixin flex-between; // justify-content: space-between; align-items: center
@mixin flex-column; // flex-direction: column
@mixin flex-column-center; // column + align-items: center

// Vertical stack (flex column with gap)
// Usage: @include stack(space(6))
@mixin stack($gap: space(4));
```

### 4.3 Grid Mixins

```scss
// Fixed columns grid
// Usage: @include grid(3, space(4))
@mixin grid($columns: 1, $gap: space(4));

// Responsive column counts: $mobile, then $tablet at 'md' and $desktop at 'lg'
// Usage: @include responsive-grid(1, 2, 4, space(4))
@mixin responsive-grid($mobile: 1, $tablet: 2, $desktop: 3, $gap: space(6), $desktop-gap: null);

// Auto-fit/auto-fill grids have no mixin; write them in the module, e.g.
// grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
```

### 4.4 Visual Effects

```scss
// Box shadows (with a `.dark &` override; see §7.3 for CSS Modules)
// Usage: @include shadow('lg')
// Levels: 'sm', 'md', 'lg', 'xl', '2xl', 'none'
@mixin shadow($level: "md");

// Transitions - $dur accepts a $durations key or a raw time; $timing accepts an $easings key.
// Pass several properties as one parenthesized list.
// Usage: @include transition((transform, box-shadow)) or @include transition(opacity, "fast")
@mixin transition($properties: all, $dur: "normal", $timing: "ease");

// Hover lift effect (translateY + shadow)
// Usage: @include hover-lift(-2px)
@mixin hover-lift($distance: -2px);

// Gradient background (primary -> tertiary -> secondary theme colors)
// Usage: @include gradient-bg(to bottom)
@mixin gradient-bg($direction: to right);

// Gradient text: clip gradient-bg to the glyphs
.titleGradient {
  @include gradient-bg;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

// Backdrop blur (frosted glass effect)
// Usage: @include backdrop-blur(4px)
@mixin backdrop-blur($blur: 8px);

// Glass surface: backdrop-blur + translucent token background + border.
// No live consumer: frosted surfaces call backdrop-blur directly.
// Usage: @include glass(12px, 0.8, 'background')
@mixin glass($blur: 8px, $opacity: 0.5, $bg: "card");

// Interactive card: border highlight + shadow elevation on hover
// Usage: @include card-hover('xl', 0.5)
@mixin card-hover($shadow-level: "lg", $border-alpha: 0.3, $border-color: "primary");
```

### 4.5 Utility Mixins

```scss
// Visually hidden (accessible)
// Usage: @include visually-hidden
@mixin visually-hidden;

// Text truncation with ellipsis
// Usage: @include truncate
@mixin truncate;

// Multi-line truncation
// Usage: @include line-clamp(3)
@mixin line-clamp($lines: 2);

// text-wrap helper. Pass an unquoted keyword: the quoted default emits `text-wrap: "balance"`, which is
// invalid CSS. It has no live consumer; modules write `text-wrap: balance` directly.
// Usage: @include text-balance(pretty)
@mixin text-balance($mode: "balance");

// Muted helper text: only the muted-foreground color applies. `_mixins.scss` does not load `_typography.scss`,
// so the size is emitted as a literal `font-size: font-size("xs")`, which is invalid; set the size yourself.
// Usage: @include text-muted('sm')
@mixin text-muted($size: "xs");

// Square sizing for icons and avatars
// Usage: @include icon-size(1.5rem)
@mixin icon-size($size);

// Owl-selector spacing between direct children
// Usage: @include spaced-children(space(2))
@mixin spaced-children($spacing: space(4));

// Centered container
// Usage: @include container(80rem)
@mixin container($max-width: 80rem);

// Focus ring (accessibility)
// Usage: @include focus-ring
@mixin focus-ring {
  &:focus-visible {
    outline: 2px solid hsl(var(--ring));
    outline-offset: 2px;
  }
}

// Dark mode helper - global partials only (CSS Modules hash `.dark`; see §7.3)
// Usage: @include dark { background: black; }
@mixin dark {
  .dark & {
    @content;
  }
}

// Reduced motion (accessibility)
// Usage: @include reduced-motion { animation: none; }
@mixin reduced-motion {
  @media (prefers-reduced-motion: reduce) {
    @content;
  }
}

// Reduced transparency (accessibility)
// Usage: @include reduced-transparency { backdrop-filter: none; }
@mixin reduced-transparency {
  @media (prefers-reduced-transparency: reduce) {
    @content;
  }
}
```

### 4.6 Decorative Element Mixins

```scss
// Animated orb/blob background element
// Usage: @include orb(10rem, 48px, hsl(var(--primary) / 0.2))
@mixin orb($size: 10rem, $blur: 48px, $color: hsl(var(--primary) / 0.2)) {
  position: absolute;
  width: $size;
  height: $size;
  border-radius: 9999px;
  background-color: $color;
  filter: blur($blur);
  pointer-events: none;
}

// Image drop shadow (for illustrations/photos)
// Usage: @include image-drop-shadow
@mixin image-drop-shadow {
  filter: drop-shadow(0 10px 8px colors.color-alpha("foreground", 0.04)) drop-shadow(0 4px 3px colors.color-alpha("foreground", 0.1));
}
```

### 4.7 Mixin Usage Examples

```scss
// Abridged from src/app/_components/Hero.module.scss
.title {
  font-size: font-size("4xl");
  font-weight: font-weight("normal");
  text-align: center;

  @include respond-to("sm") {
    font-size: font-size("5xl");
  }

  @include respond-to("md") {
    text-align: left;
  }

  @include respond-to("lg") {
    font-size: font-size("6xl");
  }
}

// Card with hover effect
.card {
  @include transition((border-color, box-shadow));

  &:hover {
    border-color: hsl(var(--primary) / 0.4);
    @include shadow("xl");
  }
}
```

---

## 5. Naming Conventions

### 5.1 Class Naming: Semantic camelCase

CSS Module classes use **semantic camelCase** naming (NOT BEM). This rule applies to CSS Modules only; the global component partials in
`src/styles/components/` use BEM kebab-case (for example `.card__header`, `.btn-gradient--sm`), as documented in `src/styles/main.scss`.

```scss
// CORRECT - Semantic camelCase
.section {
}
.heroSection {
}
.cardTitle {
}
.cardDescription {
}
.ctaButton {
}
.ctaButtonIcon {
}

// INCORRECT - BEM naming
.card__title {
} // No double underscores
.card--primary {
} // No double dashes
.hero-section {
} // No kebab-case
```

**Rationale:**

1. CSS Modules provide automatic scoping (BEM namespacing unnecessary)
2. Matches JavaScript object property access pattern
3. Cleaner JSX: `styles["cardTitle"]` vs `styles["card__title"]`
4. React/Next.js community convention

### 5.2 Naming Hierarchy

Use common prefixes to group related elements:

```scss
// Hero component example
.section {
} // Container
.article {
} // Content wrapper
.content {
} // Main content area
.title {
} // Primary heading
.titleGradient {
} // Title variant/modifier
.subtitle {
} // Secondary text
.ctaWrapper {
} // CTA container
.ctaGlow {
} // CTA decoration
.ctaButton {
} // CTA interactive element

// Card component example
.card {
} // Card container
.cardHeader {
} // Card header area
.cardHeaderTop {
} // Header top section
.cardIcon {
} // Icon in card
.cardIconWrapper {
} // Icon container
.cardTitle {
} // Card title
.cardDescription {
} // Card description
.cardContent {
} // Card body
.cardFooter {
} // Card footer
```

### 5.3 File Naming

| Type           | Convention                                  | Example                 |
| -------------- | ------------------------------------------- | ----------------------- |
| CSS Module     | `ComponentName.module.scss`                 | `Hero.module.scss`      |
| Shared Partial | `_feature-shared.scss` (loaded with `@use`) | `_settings-shared.scss` |
| Page Styles    | `page.module.scss`                          | `page.module.scss`      |
| SCSS Partial   | `_partialname.scss`                         | `_variables.scss`       |
| SCSS Index     | `_index.scss`                               | `_index.scss`           |

### 5.4 Component Import Pattern

```typescript
// In React component
import styles from "./Hero.module.scss";

export function Hero() {
  return (
    <section className={styles["section"]}>
      <h1 className={styles["title"]}>
        <span className={styles["titleGradient"]}>Hello</span>
      </h1>
    </section>
  );
}
```

**Important:** Use bracket notation `styles["className"]` for TypeScript safety, not dot notation `styles.className`.

### 5.5 SCSS Module Import Pattern

A CSS Module that needs the helpers starts with this header. Of the 231 modules, 187 load them `as *`, 29 keep the `abstracts.` namespace
and 15 need none; the banner comment is optional.

```scss
// ===========================================
// COMPONENT NAME - Brief Description
// ===========================================
@use "../../styles/abstracts" as *;

// ... component styles
```

The relative path to abstracts varies by file location:

- `src/app/_components/` → `../../styles/abstracts`
- `src/app/auth/` → `../../styles/abstracts`
- `src/app/about/_components/` → `../../../styles/abstracts`

---

## 6. Responsive Design

### 6.1 Mobile-First Approach

All responsive styles use **mobile-first** methodology:

```scss
// Base styles apply to mobile (< 640px)
.title {
  font-size: font-size("2xl"); // Mobile default
  text-align: center;

  @include respond-to("sm") {
    // >= 640px
    font-size: font-size("3xl");
  }

  @include respond-to("md") {
    // >= 768px
    text-align: left;
  }

  @include respond-to("lg") {
    // >= 1024px
    font-size: font-size("4xl");
  }

  @include respond-to("xl") {
    // >= 1280px
    font-size: font-size("5xl");
  }
}
```

### 6.2 Breakpoint Reference

| Breakpoint | Min Width | Common Use Case   |
| ---------- | --------- | ----------------- |
| `2xsm`     | 320px     | Mobile-first base |
| `xsm`      | 480px     | Small phones      |
| `sm`       | 640px     | Standard mobile   |
| `md`       | 768px     | Tablets           |
| `lg`       | 1024px    | Small desktop     |
| `xl`       | 1280px    | Desktop           |
| `2xl`      | 1440px    | Large desktop     |
| `3xl`      | 1976px    | Ultra-wide        |

### 6.3 Common Responsive Patterns

**Responsive Grid:**

```scss
.grid {
  display: grid;
  grid-template-columns: 1fr; // Mobile: single column
  gap: space(4);

  @include respond-to("md") {
    grid-template-columns: repeat(2, 1fr); // Tablet: 2 columns
  }

  @include respond-to("lg") {
    grid-template-columns: repeat(3, 1fr); // Desktop: 3 columns
    gap: space(8);
  }
}
```

**Responsive Spacing:**

```scss
.section {
  padding: space(8) space(4); // Mobile padding

  @include respond-to("md") {
    padding: space(16) space(8); // Tablet padding
  }

  @include respond-to("lg") {
    padding: space(20) space(12); // Desktop padding
  }
}
```

**Show/Hide by Breakpoint:**

```scss
// Mobile-only element
.mobileNav {
  display: block;

  @include respond-to("lg") {
    display: none;
  }
}

// Desktop-only element
.desktopNav {
  display: none;

  @include respond-to("lg") {
    display: flex;
  }
}
```

**Responsive Typography:**

```scss
.heading {
  font-size: font-size("3xl"); // fluid 1.5rem → 1.875rem

  @include respond-to("sm") {
    font-size: font-size("4xl"); // fluid 1.875rem → 2.25rem
  }

  @include respond-to("lg") {
    font-size: font-size("5xl"); // fluid 2.25rem → 3rem
  }

  @include respond-to("xl") {
    font-size: font-size("6xl"); // fluid 2.75rem → 3.75rem
  }
}
```

### 6.4 Using respond-below (Mobile-Only)

For styles that should ONLY apply on mobile:

```scss
.mobileWarning {
  @include respond-below("md") {
    display: block;
    background: hsl(var(--destructive));
    padding: space(4);
  }
}
```

---

## 7. Theming Patterns

### 7.1 CSS Variables Architecture

Theme values are CSS custom properties defined in `styles/base/_globals.scss`; `styles/themes/_presets.scss` overrides a subset per preset:

```css
/* Light mode (default) */
:root {
  --background: 0 0% 100%;
  --foreground: 222.2 84% 4.9%;
  --card: 0 0% 100%;
  --card-foreground: 222.2 84% 4.9%;
  --primary: 221.2 83.2% 53.3%;
  --primary-foreground: 210 40% 98%;
  --muted: 210 40% 96.1%;
  --muted-foreground: 215.4 16.3% 46.9%;
  --border: 214.3 31.8% 91.4%;
  --ring: 221.2 83.2% 53.3%;
  /* ... */
}

/* Dark mode */
.dark {
  --background: 0 0% 0%;
  --foreground: 0 0% 100%;
  --primary: 214 100% 47%;
  --primary-foreground: 0 0% 100%;
  /* ... */
}
```

### 7.2 Using CSS Variables in SCSS

The variables hold HSL channels, not colors, so a bare `var(--primary)` is not a valid color. Modules use the helper functions below, as the
header of `_globals.scss` requires (five modules still write `hsl(var(--…))` by hand); the global partials use the direct form.

**Direct HSL Usage:**

```scss
.element {
  background-color: hsl(var(--background));
  color: hsl(var(--foreground));
  border: 1px solid hsl(var(--border));
}
```

**With Opacity/Alpha:**

```scss
.overlay {
  background-color: hsl(var(--background) / 0.8); // 80% opacity
  border-color: hsl(var(--primary) / 0.4); // 40% opacity
}
```

**Using Helper Functions:**

```scss
.element {
  color: color("primary"); // hsl(var(--aro-primary, var(--primary)))
  background: color-alpha("background", 0.5); // hsl(var(--aro-background, var(--background)) / 0.5)
}
```

### 7.3 Dark Mode Styling

**Method 1: `:global(.dark) &` selector (REQUIRED in CSS Modules)**

```scss
.card {
  background: hsl(var(--card));
  border-color: rgb(229, 231, 235); // gray-200 (light mode)

  :global(.dark) & {
    border-color: rgb(55, 65, 81); // gray-700 (dark mode)
  }
}
```

**Method 2: `@include dark` mixin (global partials only)**

```scss
// Global partial under src/styles/ (not a .module.scss file)
.card {
  background: hsl(var(--card));
  border-color: rgb(229, 231, 235);

  @include dark {
    border-color: rgb(55, 65, 81);
  }
}
```

**Note:** next-themes sets the unhashed `dark` class on `<html>`. `@include dark` emits a plain `.dark &` selector; inside a `.module.scss`
file CSS Modules scope that `.dark` class locally, so the rule never matches `<html class="dark">`. The dark-mode override built into the
`shadow` mixin (also used by `hover-lift` and `card-hover`) has the same limitation. In CSS Modules, write dark-mode rules as
`:global(.dark) & { … }`, as live modules do (for example `src/app/domains/invoices/edit-invoice/[id]/_dialogs/AnalyzeDialog.module.scss`).
`@include dark` works only in global partials under `src/styles/`.

**Known defect:** 34 modules still call `@include dark` (72 calls) and 45 call `@include shadow` (71 calls), so those dark-mode overrides
never apply. Only four modules use the working `:global(.dark)` form. No global partial calls the mixin either;
`components/_navigation.scss` writes its `.dark …` selectors directly.

### 7.4 Gradient Theme Variables

`PreferencesSubscriptions` (subscribed to `usePreferencesStore`) sets the `data-theme-preset` attribute on `<html>` once the store has
loaded from IndexedDB, so the default colors show until then; built-in presets are `[data-theme-preset]` rules generated from
`$theme-presets` in `themes/_presets.scss`. Only while the `custom` preset is active does it also set `--gradient-from`, `--gradient-via`,
`--gradient-to`, `--primary`, `--primary-foreground`, `--accent-primary` and `--footer-bg` inline on `<html>`; for every other preset it
removes them. No SCSS defines `--gradient-*`, so use `@include gradient-bg` for the theme gradient.

```scss
// Gradient CSS variables (set inline on <html> only for the custom preset)
var(--gradient-from)     // Starting color
var(--gradient-via)      // Middle color
var(--gradient-to)       // Ending color
var(--accent-primary)    // Accent; otherwise an alias of --tertiary (light) or --secondary (dark)

// Usage - theme gradient from the design tokens
.badge {
  @include gradient-bg;
}
```

### 7.5 Theme-Aware Backgrounds

For backgrounds that differ significantly between themes:

```scss
.heroBackground {
  background: linear-gradient(
    to bottom,
    hsl(var(--background)),
    rgb(233, 213, 255),
    // purple-200 (light)
    hsl(var(--background))
  );

  :global(.dark) & {
    background: linear-gradient(
      to bottom,
      hsl(var(--background)),
      rgb(23, 37, 84),
      // blue-950 (dark)
      hsl(var(--background))
    );
  }
}
```

### 7.6 Available CSS Variables

All 36 color tokens are defined in `base/_globals.scss` (`:root` and `.dark`) and mirrored by the `$color-vars` allow-list used by `color()`
and `color-alpha()`. Each color is also exposed as `--aro-<name>` (`$css-prefix`), for example `--aro-primary`. A new color token needs a
value in `:root` and in `.dark`, an entry in `$prefixed-color-vars` in the same file, and an entry in `$color-vars` in
`abstracts/_colors.scss`.

| Variable                                     | Purpose                                               |
| -------------------------------------------- | ----------------------------------------------------- |
| `--background`                               | Page background                                       |
| `--foreground`                               | Default text color                                    |
| `--surface` / `--surface-elevated`           | Surface and raised-surface backgrounds                |
| `--inverse-surface` / `--inverse-foreground` | Inverted surface and its text                         |
| `--card`                                     | Card backgrounds                                      |
| `--card-foreground`                          | Card text                                             |
| `--popover` / `--popover-foreground`         | Popover background and text                           |
| `--primary`                                  | Primary brand color                                   |
| `--primary-foreground`                       | Text on primary                                       |
| `--secondary`                                | Secondary color                                       |
| `--secondary-foreground`                     | Text on secondary                                     |
| `--tertiary` / `--tertiary-foreground`       | Tertiary brand color and its text                     |
| `--muted`                                    | Muted backgrounds                                     |
| `--muted-foreground`                         | Muted text                                            |
| `--accent`                                   | Accent highlights                                     |
| `--accent-foreground`                        | Text on accent                                        |
| `--destructive`                              | Error/danger color                                    |
| `--destructive-foreground`                   | Text on destructive                                   |
| `--success` / `--success-foreground`         | Success status color and its text                     |
| `--warning` / `--warning-foreground`         | Warning status color and its text                     |
| `--info` / `--info-foreground`               | Informational status color and its text               |
| `--border`                                   | Border color                                          |
| `--border-strong`                            | Higher-contrast border                                |
| `--input`                                    | Form input border                                     |
| `--ring`                                     | Focus ring color                                      |
| `--link` / `--link-foreground`               | Link color (`--tertiary` light, `--secondary` dark)   |
| `--accent-primary`                           | Accent alias (`--tertiary` light, `--secondary` dark) |
| `--footer-bg`                                | Footer background (alias of `--primary`)              |
| `--radius`                                   | Base border radius (`0.5rem`; not a color)            |

---

## 8. Component Styling Patterns

### 8.1 Standard Component Structure

```scss
// ===========================================
// COMPONENT NAME - Brief Description
// ===========================================
@use "../../styles/abstracts" as *;

// Container/Section
.section {
  position: relative;
  // Container styles
}

// Layout wrapper
.article {
  @include container;
  // Layout styles
}

// Content areas
.content {
  // Content styles
}

// Typography
.title {
  font-size: font-size("3xl");
  font-weight: font-weight("bold");

  @include respond-to("lg") {
    font-size: font-size("4xl");
  }
}

.subtitle {
  color: hsl(var(--muted-foreground));
  font-size: font-size("lg");
}

// Interactive elements
.button {
  @include transition((background-color, box-shadow));
  @include focus-ring;

  &:hover {
    // Hover styles
  }
}
```

### 8.2 Card Pattern

```scss
.card {
  position: relative;
  overflow: hidden;
  background-color: hsl(var(--card) / 0.5);
  border: 1px solid hsl(var(--border) / 0.5);
  border-radius: radius("xl");
  backdrop-filter: blur(4px);
  @include transition((border-color, box-shadow));

  &:hover {
    border-color: hsl(var(--primary) / 0.4);
    @include shadow("xl");
  }
}

.cardHeader {
  padding: space(6);
  display: flex;
  flex-direction: column;
  gap: space(4);
}

.cardContent {
  padding: 0 space(6) space(6);
}

.cardFooter {
  padding: space(4) space(6);
  border-top: 1px solid hsl(var(--border));
}
```

### 8.3 Interactive Hover Effects

```scss
// Subtle lift on hover
.cardWrapper {
  @include transition(transform);

  &:hover {
    transform: translateY(-0.25rem);
  }
}

// Gradient reveal on hover
.cardGradient {
  position: absolute;
  inset: 0;
  opacity: 0;
  pointer-events: none;
  @include transition(opacity);

  .card:hover & {
    opacity: 1;
  }
}

// Glow effect on hover
.cardGlow {
  position: absolute;
  width: 8rem;
  height: 8rem;
  border-radius: 9999px;
  background-color: hsl(var(--primary) / 0.3);
  filter: blur(48px);
  opacity: 0;
  @include transition(opacity);

  .card:hover & {
    opacity: 1;
  }
}
```

### 8.4 Grid Layouts

```scss
// Responsive feature grid
.featuresGrid {
  display: grid;
  grid-template-columns: 1fr;
  gap: space(6);

  @include respond-to("md") {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @include respond-to("lg") {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: space(8);
  }
}

// Auto-fit grid (no mixin; write it directly)
.cardsGrid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: space(6);
}
```

### 8.5 Animated Background Orbs

Use the `@include orb()` mixin for decorative blur orbs:

```scss
// Using the orb mixin (PREFERRED)
.orbPrimary {
  @include orb(10rem, 48px, hsl(var(--primary) / 0.2));
  top: -5rem;
  left: -5rem;
}

.orbSecondary {
  @include orb(8rem, 48px, color-alpha("tertiary", 0.2));
  bottom: -5rem;
  right: -5rem;
}

// Manual implementation (if custom positioning needed)
.orbCustom {
  position: absolute;
  width: 10rem;
  height: 10rem;
  border-radius: 9999px;
  background-color: hsl(var(--primary) / 0.2);
  filter: blur(48px);
  pointer-events: none;
  // Position with top/left/right/bottom
}
```

### 8.6 Form Styling

```scss
.formGroup {
  display: flex;
  flex-direction: column;
  gap: space(2);
}

.label {
  font-size: font-size("sm");
  font-weight: font-weight("medium");
  color: hsl(var(--foreground));
}

.input {
  padding: space(2) space(3);
  border: 1px solid hsl(var(--border));
  border-radius: radius("md");
  background: hsl(var(--background));
  @include transition((border-color, box-shadow));

  &:focus {
    border-color: hsl(var(--ring));
    box-shadow: 0 0 0 2px hsl(var(--ring) / 0.2);
  }
}
```

### 8.7 Image and Illustration Styling

```scss
// Use the image-drop-shadow mixin for illustrations
.illustration {
  width: 100%;
  height: 100%;
  object-fit: contain;
  @include image-drop-shadow;
}

// Marketing card with illustration
.marketingImage {
  margin-left: auto;
  margin-right: auto;
  width: 12rem;
  height: 12rem;
  object-fit: contain;
  @include image-drop-shadow;

  @include respond-to("sm") {
    width: 14rem;
    height: 14rem;
  }
}
```

### 8.8 Accessibility Patterns

```scss
// Reduced motion support
// CSS Modules scope @keyframes names, so define the animation in the module
.animatedElement {
  @include transition(transform);
  animation: pulse 2s infinite;

  @include reduced-motion {
    animation: none;
    transition: none;
  }
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.5;
  }
}

// Keyboard focus styles
.interactiveElement {
  @include focus-ring;
}
```

---

## 9. Component Styling Guidelines

### 9.1 Creating New Component Styles

**Step 1: Create SCSS Module File**

```bash
# For component in src/app/about/_components/MyComponent.tsx
touch src/app/about/_components/MyComponent.module.scss
```

**Step 2: Add Standard Header and Import**

```scss
// ===========================================
// MY COMPONENT - Brief Description
// ===========================================
@use "../../../styles/abstracts" as *;
```

**Step 3: Define Component Styles**

Common pattern examples:

| Pattern            | SCSS Implementation                                            |
| ------------------ | -------------------------------------------------------------- |
| Flexbox layout     | `@include flex-between`                                        |
| Grid layout        | `@include grid(3, space(4))`                                   |
| Padding            | `padding: space(4)`                                            |
| Spacing            | `margin-top: space(8); margin-bottom: space(4)`                |
| Typography         | `font-size: font-size('xl'); font-weight: font-weight('bold')` |
| Muted text         | `color: hsl(var(--muted-foreground))`                          |
| Card background    | `background-color: hsl(var(--card))`                           |
| Border radius      | `border-radius: radius('xl')`                                  |
| `shadow-lg`        | `@include shadow('lg')`                                        |
| `hover:scale-105`  | `&:hover { transform: scale(1.05); }`                          |
| `transition-all`   | `@include transition(all)`                                     |
| `md:flex-row`      | `@include respond-to('md') { flex-direction: row; }`           |
| `dark:bg-gray-900` | `:global(.dark) & { background: ... }`                         |

**Step 4: Update React Component**

```typescript
// Before
export function MyComponent() {
  return (
    <div className='flex items-center justify-between p-4 bg-card rounded-xl'>
      <h2 className='text-xl font-bold'>Title</h2>
    </div>
  );
}

// After
import styles from "./MyComponent.module.scss";

export function MyComponent() {
  return (
    <div className={styles["container"]}>
      <h2 className={styles["title"]}>Title</h2>
    </div>
  );
}
```

### 9.2 Common Conversion Patterns

**Responsive Classes:**

```scss
// Previous utility-class pattern: className="flex flex-col md:flex-row lg:gap-8"
// SCSS:
.container {
  display: flex;
  flex-direction: column;

  @include respond-to("md") {
    flex-direction: row;
  }

  @include respond-to("lg") {
    gap: space(8);
  }
}
```

**Conditional Classes:**

```typescript
// Previous utility-class pattern: className={cn("base", isActive && "active")}
// SCSS:
const containerClass = `${styles["container"]} ${isActive ? styles["active"] : ""}`;
// or, with `cn` from @arolariu/components
<div className={cn(styles["container"], isActive && styles["active"])}>
```

**Dynamic Variant Classes:**

```typescript
// Map variant to class name
const variantMap = {
  primary: "variantPrimary",
  secondary: "variantSecondary",
} as const;

<div className={`${styles["button"]} ${styles[variantMap[variant]]}`}>
```

### 9.3 Using Shared Component Library

The `@arolariu/components` library provides pre-built components with CSS Modules. When using these components alongside custom SCSS
modules:

```typescript
import {Button, Card} from "@arolariu/components";
import styles from "./MyPage.module.scss";

export function MyPage() {
  return (
    <section className={styles["section"]}>
      {/* Shared component library components */}
      <Card>
        <h2 className={styles["title"]}>Title</h2>
        <Button variant='default'>Click</Button>
      </Card>
    </section>
  );
}
```

**Integration guidelines:**

- Shared components use their own CSS Modules internally
- Custom page/component styles use SCSS Modules
- Both systems coexist without conflicts due to scoping
- Override shared component styles by passing a module class through `className`, or with a wrapper class

### 9.4 Migration Checklist

- [ ] Create `.module.scss` file with standard header
- [ ] Import abstracts with correct relative path
- [ ] Use semantic camelCase class names
- [ ] Implement mobile-first responsive styles
- [ ] Add dark mode support where needed
- [ ] Update React component imports
- [ ] Use bracket notation for class access
- [ ] Test on all breakpoints
- [ ] Test dark/light mode toggle

---

## 10. Trade-offs and Alternatives

### 10.1 Considered Alternatives

| Alternative                    | Reason for Rejection                                                      |
| ------------------------------ | ------------------------------------------------------------------------- |
| **Tailwind Only**              | Limited CSS power, no variables/mixins, harder to maintain complex styles |
| **CSS-in-JS (Emotion/Styled)** | Runtime overhead, RSC compatibility issues, larger bundle                 |
| **vanilla-extract**            | Build complexity, learning curve, less ecosystem support                  |
| **CSS Modules (plain CSS)**    | No SCSS features (mixins, functions, compile-time token checks)           |
| **SCSS without Modules**       | No automatic scoping, class name collisions                               |
| **BEM Naming**                 | Unnecessary with CSS Modules scoping, verbose syntax                      |

### 10.2 Why SCSS Modules?

**Advantages:**

- Full SCSS power (variables, mixins, functions, nesting)
- Automatic scoping via CSS Modules
- No runtime overhead (compile-time only)
- Next.js native support
- Familiar CSS syntax
- Bracket class access enforced by `noPropertyAccessFromIndexSignature` (class names themselves are not type-checked)
- Component-level encapsulation

**Trade-offs:**

- Build-time compilation required
- Relative import paths for abstracts
- No TypeScript autocomplete for class names (minor)

### 10.3 Why 7-1 Pattern?

**Advantages:**

- Industry-standard organization
- Clear separation of concerns
- Scalable for large projects
- Easy to locate and modify styles
- Promotes DRY code with shared abstracts

**Adaptations:**

- Pages folder optional (CSS Modules are page-scoped)
- No separate vendors folder (npm dependencies)
- Utilities kept to a small set of global classes in `utilities/` (loaded into `@layer utilities`). Most have no consumer today: live uses
  are `.blue-underline` on The Author page, `.max-w-2xl` and `.overflow-y-auto` on the invoice health-score dialog, and a few on the worker
  playground

### 10.4 Architecture Consistency

The SCSS system maintains consistency through:

1. **Shared design tokens** - Centralized spacing and breakpoint scales
2. **Component library integration** - CSS Modules-based `@arolariu/components`
3. **Theme system** - CSS custom properties for runtime theme switching
4. **Mobile-first approach** - Consistent responsive design methodology
5. **Documentation standards** - SassDoc annotations for public APIs (`_colors.scss` members currently have only a file-level block)

---

## 11. File Locations

### 11.1 Core SCSS Infrastructure

| File                                                 | Purpose                                                                                            |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `src/app/globals.scss`                               | App entry imported by `layout.tsx` and the global error and not-found pages; `@use`s `styles/main` |
| `src/styles/main.scss`                               | 7-1 pattern entry point                                                                            |
| `src/styles/abstracts/_index.scss`                   | Barrel export for abstracts                                                                        |
| `src/styles/abstracts/_config.scss`                  | Feature flags, namespace prefix, defaults                                                          |
| `src/styles/abstracts/_variables.scss`               | Spacing, breakpoints, z-index, radius, shadows, motion, blur, opacity                              |
| `src/styles/abstracts/_colors.scss`                  | CSS variable helpers, static colors                                                                |
| `src/styles/abstracts/_typography.scss`              | Font families, sizes, weights, heights, spacing                                                    |
| `src/styles/abstracts/_mixins.scss`                  | 30+ mixins (responsive, layout, visual, a11y, decorative)                                          |
| `src/styles/base/_globals.scss`                      | `:root`/`.dark` theme tokens (CSS custom properties)                                               |
| `src/styles/base/_reset.scss`                        | CSS reset                                                                                          |
| `src/styles/base/_elements.scss`                     | Default HTML element styles; `z-index` overrides for library dialogs, backdrops and positioners    |
| `src/styles/themes/_presets.scss`                    | `$theme-presets` map and `[data-theme-preset]` overrides                                           |
| `src/styles/animations/_keyframes.scss`              | Animation definitions                                                                              |
| `src/styles/animations/_transitions.scss`            | Transition and animation utility classes; the global reduced-motion clamp                          |
| `src/styles/components/_header.scss`                 | Header styles                                                                                      |
| `src/styles/components/_navigation.scss`             | Navigation styles                                                                                  |
| `src/styles/components/_footer.scss`                 | Footer styles                                                                                      |
| `src/styles/components/_{buttons,cards,badges}.scss` | Shared BEM button, card, and badge styles                                                          |
| `src/styles/utilities/_*.scss`                       | Global utility classes (layout, display, colors, sizing, effects)                                  |

### 11.2 Migrated CSS Modules

| Route              | Files                                                                                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home               | `src/app/_components/{Hero,Features,Technologies}.module.scss`                                                                                                    |
| Auth               | `src/app/auth/{page,island,loading}.module.scss`, `_components/Auth*.module.scss`, `sign-in/[[...sign-in]]/*.module.scss`, `sign-up/[[...sign-up]]/*.module.scss` |
| About              | `src/app/about/{page,loading}.module.scss`, `_components/*.module.scss`                                                                                           |
| About/Author       | `src/app/about/the-author/{page,loading}.module.scss`, `_components/*.module.scss`                                                                                |
| About/Platform     | `src/app/about/the-platform/{page,loading}.module.scss`, `_components/*.module.scss`                                                                              |
| Privacy            | `src/app/(privacy-and-terms)/privacy-policy/page.module.scss`, `../_components/EnhancedLegalArticles.module.scss` (shared with Terms)                             |
| Terms              | `src/app/(privacy-and-terms)/terms-of-service/page.module.scss`                                                                                                   |
| Acknowledgements   | `src/app/(privacy-and-terms)/acknowledgements/{island,loading}.module.scss`, `_components/*.module.scss`                                                          |
| Domains/Invoices   | `src/app/domains/**/*.module.scss` (155 files)                                                                                                                    |
| My Profile         | `src/app/my-profile/**/*.module.scss` (11 files) + `_components/_settings-shared.scss`                                                                            |
| App shell & shared | `src/app/*.module.scss`, `src/app/_components/RouteErrorContent.module.scss`, `src/app/_effects/`, `src/components/**`, `src/hooks/`, `src/presentation/**`       |

### 11.3 Routes Pending Migration

One: `/playground/workers` (`src/app/playground/workers/island.tsx`, development only) has no CSS Module. It still uses utility-style class
names, most of which have no rule in `styles/utilities/`. Every other route uses CSS Modules.

### 11.4 Related Documentation

- [RFC 1006: Component Library Architecture](./1006-component-library-architecture.md)
- [RFC 1007: Advanced Frontend Patterns](./1007-advanced-frontend-patterns.md)
- [CLAUDE.md](https://github.com/arolariu/arolariu.ro/blob/main/CLAUDE.md) - Project development guide, a symlink to
  [AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md)

---

## 12. Documentation Standards

### 12.1 SassDoc Annotations

Public SCSS APIs (variables, functions, mixins) are documented using [SassDoc](http://sassdoc.com/) triple-slash (`///`) comment syntax; the
`_colors.scss` members currently have only a file-level block. The comments serve readers and editors; no `sassdoc` package or generation
script is installed.

**Required annotations for functions:**

```scss
/// Get a spacing value by its scale key.
/// @param {Number} $key - Scale key (e.g. 4, 8, 12)
/// @return {Length} The rem-based spacing value
/// @throws Unknown spacing key: #{$key}
/// @group tokens-spacing
/// @example scss
///   padding: space(4);     // → 1rem
@function space($key) { ... }
```

**Required annotations for mixins:**

```scss
/// Mobile-first responsive breakpoint mixin.
/// @param {String} $breakpoint - Breakpoint name (e.g. 'sm', 'md', 'lg')
/// @content Styles to apply at and above this breakpoint
/// @throws Unknown breakpoint: #{$breakpoint}
/// @group mixins-responsive
/// @example scss
///   .sidebar {
///     @include respond-to('lg') { display: block; }
///   }
@mixin respond-to($breakpoint) { ... }
```

**Required annotations for variables/maps:**

```scss
/// Spacing scale map for consistent layout tokens.
/// @type Map
/// @group tokens-spacing
/// @prop {Length} 0 [0] - No spacing
/// @prop {Length} 4 [1rem] - 16px (base)
$spacing: (...);
```

### 12.2 SassDoc Groups

| Group                | File               | Description                                                          |
| -------------------- | ------------------ | -------------------------------------------------------------------- |
| `config`             | `_config.scss`     | Feature flags and global settings                                    |
| `tokens`             | `_variables.scss`  | File-level overview                                                  |
| `tokens-spacing`     | `_variables.scss`  | Spacing scale tokens                                                 |
| `tokens-breakpoints` | `_variables.scss`  | Responsive breakpoints                                               |
| `tokens-z-index`     | `_variables.scss`  | Z-index layering system                                              |
| `tokens-radius`      | `_variables.scss`  | Border radius tokens                                                 |
| `tokens-shadows`     | `_variables.scss`  | Shadow elevation tokens                                              |
| `tokens-motion`      | `_variables.scss`  | Duration and easing tokens                                           |
| `tokens-colors`      | `_colors.scss`     | Color system (CSS var refs + static)                                 |
| `tokens-typography`  | `_typography.scss` | Font sizes, weights, heights, spacing                                |
| `mixins-responsive`  | `_mixins.scss`     | Breakpoint media query mixins                                        |
| `mixins-layout`      | `_mixins.scss`     | Flex, grid, container, stack, spacing mixins                         |
| `mixins-visual`      | `_mixins.scss`     | Shadow, transition, gradient, glass, hover mixins                    |
| `mixins-utility`     | `_mixins.scss`     | Text-balance, truncate, line-clamp, icon-size, text-muted, dark mode |
| `mixins-a11y`        | `_mixins.scss`     | Visually-hidden, focus-ring, reduced-motion, reduced-transparency    |
| `mixins-decorative`  | `_mixins.scss`     | Orb, image-drop-shadow                                               |
| `tokens-visual`      | `_variables.scss`  | Blur and opacity tokens                                              |
| `mixins`             | `_mixins.scss`     | File-level overview                                                  |
| `entry`              | `main.scss`        | Entry point and cascade layers                                       |
| `base`               | `base/`            | Theme tokens, reset, element defaults                                |
| `themes`             | `themes/`          | Theme presets                                                        |
| `animations`         | `animations/`      | Keyframes and transition utilities                                   |
| `components`         | `components/`      | Shared BEM component styles                                          |
| `utilities`          | `utilities/`       | Global utility classes                                               |

### 12.3 Shadow Elevation Guide

The shadow system uses a 6-level elevation scale inspired by Material Design 3:

| Level  | Elevation | Use Case                   | Example Component           |
| ------ | --------- | -------------------------- | --------------------------- |
| `none` | 0dp       | Flat elements, no depth    | Inline text, flat buttons   |
| `sm`   | 1dp       | Subtle resting depth       | Cards at rest, input fields |
| `md`   | 3dp       | Standard raised surface    | Raised cards, dropdowns     |
| `lg`   | 6dp       | Elevated interactive state | Hovered cards, popovers     |
| `xl`   | 12dp      | High-emphasis surface      | Modals, dialogs             |
| `2xl`  | 24dp      | Maximum emphasis           | Full-screen overlays        |

**Usage pattern:**

```scss
// At rest: use 'sm' or 'md'
.card {
  @include shadow("sm");
}

// On hover: elevate to 'lg' or 'xl'
.card:hover {
  @include shadow("lg");
}

// Modal/dialog: use 'xl'
.modal {
  @include shadow("xl");
}
```

Dark mode shadows use stronger opacity (0.3-0.6 vs 0.05-0.25) for visibility against dark backgrounds. The `shadow()` mixin applies this
automatically in global partials; in CSS Modules add the dark value under `:global(.dark) &` (see §7.3).

---

## 13. Configuration System

### 13.1 Feature Flags (`_config.scss`)

The design system supports compile-time feature flags and settings:

| Flag                         | Default                        | Purpose                                                                                                                               |
| ---------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `$enable-fluid-type`         | `true`                         | Enable `clamp()`-based fluid typography                                                                                               |
| `$fluid-min-viewport`        | `320px`                        | Viewport where fluid font sizes reach their minimum                                                                                   |
| `$fluid-max-viewport`        | `1280px`                       | Viewport where fluid font sizes reach their maximum                                                                                   |
| `$enable-logical-properties` | `true`                         | Enable `margin-inline` / `padding-block`                                                                                              |
| `$enable-reduced-motion`     | `true`                         | Enable the global clamp and the `prefers-reduced-motion` wrappers; when `false`, content of the `reduced-motion` mixin always applies |
| `$enable-high-contrast`      | `true`                         | Enable high-contrast mode adjustments                                                                                                 |
| `$enable-print-styles`       | `true`                         | Enable print stylesheet generation                                                                                                    |
| `$enable-css-layers`         | `true`                         | Enable CSS `@layer` for cascade control                                                                                               |
| `$css-prefix`                | `"aro"`                        | Namespace for prefixed custom properties (`--aro-*`)                                                                                  |
| `$base-font-size`            | `16px`                         | Base for the fluid `clamp()` maths                                                                                                    |
| `$default-duration`          | `150ms`                        | Declared but never read; `transition` defaults to the `normal` token                                                                  |
| `$default-easing`            | `cubic-bezier(0.4, 0, 0.2, 1)` | Declared but never read; `transition` defaults to the `ease` token                                                                    |

### 13.2 Overriding Defaults

A stylesheet can override the defaults for its own compilation. Each CSS Module compiles separately, so an override in one file does not
reach the others; edit `_config.scss` to change the whole site. No live stylesheet overrides a default.

```scss
@use "abstracts" with (
  $enable-fluid-type: false,
  $css-prefix: "custom"
);
```

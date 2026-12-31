# ✨ @arolariu/components

<div align="center">

![npm version](https://img.shields.io/npm/v/@arolariu/components?style=for-the-badge&color=blue)
![npm downloads](https://img.shields.io/npm/dm/@arolariu/components?style=for-the-badge&color=green)
![bundle size](https://img.shields.io/bundlephobia/minzip/@arolariu/components?style=for-the-badge&color=orange)
![license](https://img.shields.io/npm/l/@arolariu/components?style=for-the-badge&color=purple)

![TypeScript](https://img.shields.io/badge/TypeScript-100%25-blue?style=for-the-badge&logo=typescript)
![Tree Shakeable](https://img.shields.io/badge/Tree%20Shakeable-✅-brightgreen?style=for-the-badge)
![React 19 Ready](https://img.shields.io/badge/React%2019-Ready-61dafb?style=for-the-badge&logo=react)
![GitHub Stars](https://img.shields.io/github/stars/arolariu/arolariu.ro?style=for-the-badge&logo=github)

**Modern • Accessible • Production Ready**

_A comprehensive collection of React components built on [Base UI](https://base-ui.com/) primitives, styled with CSS Modules, and designed
for modern applications that demand both beauty and performance._

[🚀 Get Started](#-quick-start) • [📖 Documentation](#-component-catalog) • 🎨 Storybook demos (run locally) •
[💡 Examples](#-usage-examples) • [🤝 Contributing](#-contributing)

</div>

---

## 🎯 Why Choose @arolariu/components?

**For Developers Who Care About Quality**

- **🎨 Beautiful by Default** - Carefully designed components that look great out of the box
- **♿ Accessibility First** - Built on Base UI primitives and native semantics, targeting WCAG 2.2 A/AA
- **🧩 CSS Modules Architecture** - Scoped `.module.css` styling inside the library
- **🌈 OKLCH Design Tokens** - Theme every component with `--ac-*` CSS custom properties such as `--ac-primary` and `--ac-radius-md`
- **⚡ Performance Optimized** - Tree-shakeable: one subpath export per component, side effects limited to CSS files, and source maps
  included
- **🔧 Developer Experience** - Full TypeScript support, documented public APIs, the original source in the package, and a
  [debugging guide](./DEBUGGING.md)
- **🌙 Flexible Theming** - Light and dark mode via `.dark` or `[data-theme="dark"]`
- **🚀 Modern Stack** - React 19 only, ESM, SSR compatible, built with RSLib

The current package version is owned by [`package.json`](./package.json). [CHANGELOG.md](./CHANGELOG.md) lists the changes of every release.

### Version 3

**3.0.0** is a breaking release. Read [MIGRATION.md](./MIGRATION.md) for the **2.4 → 3** defaults/ref/value/render/error changes, exact
Toast and Command examples, retained extensions and historical v0 → v1 guide.

The Base UI peer minimum becomes **`^1.9`** (2.4 accepted `^1`). React and ReactDOM peers are now **`^19`**. Package-owned components
receive DOM refs as ordinary React 19 props. React 18, `asChild`, deprecated aliases and the callable toast facade are no longer supported.
Existing consumers must migrate rather than select a compatibility entrypoint.

The accessibility target is applicable **WCAG 2.2 A/AA**, with the component/application ownership and manual verification requirements
documented in [ACCESSIBILITY.md](./ACCESSIBILITY.md). An emulated test pass is not full-page conformance.

### Required package verification

From this package directory, run:

```powershell
npm test
```

The default command builds the package, creates and extracts a real local npm archive, and runs the complete Vitest suite with
`AROLARIU_COMPONENTS_PACKED_ROOT` set to that extraction. Packed ESM/declaration/style and private-import contracts therefore run in the
release workflow instead of silently skipping: it runs `npm run test:packed`, the same gate, and publishes the exact tarball that passed.
Set `AROLARIU_COMPONENTS_PACK_OUTPUT` to a directory to keep the tested tarball. The command uses the already-installed real peers, performs
no dependency installation or publication, and removes only its own temporary extraction when the run finishes or is interrupted
(Ctrl+C/`SIGINT` or `SIGTERM` is forwarded to the running step and the command exits `130`/`143`). A forced kill cannot clean up, so the
root `.gitignore` ignores `packages/components/.packed-contract-*/`. Public declarations and story-only payload exclusion are checked
against actual archive files, not source aliases.

The source public-type check, strict packed-declaration check, and complete source compiler check each have a 120-second subprocess budget,
separate from runtime test deadlines. The source public-type test allows another five seconds for Vitest to report a subprocess failure.

For source-only iteration, use `npm run test:unit -- <selectors> --coverage.enabled=false`. To run the real archive gate with Vitest
options, use `npm run test:packed -- <arguments>`; `--maxWorkers=4` overrides its two-worker default when benchmarking. Source-only runs
skip the archive contracts when no extraction is supplied; they are not a substitute for the default package/release gate. The ordinary
suite also checks the complete source/test/story TypeScript graph, including negative API assertions. Vitest runs the heavy compiler
contracts in bounded Node subprocesses so V8 instruments runtime tests but not the compiler work. The JSDoc subprocess checks all seven
documentation contracts and reports its diagnostics on failure. DOM tests use Happy DOM's separate `localStorage` and `sessionStorage`
instances; setup clears both between tests.

The complete source unit run requires 99% lines and functions, 98% statements, and 95% branches across authored runtime code in `src/`,
including unimported modules and interactive canvas components. Nonbehavioral declarations, mocks, tests, stories, configuration, generated
files, re-export-only modules, and static motion tokens are excluded. The packed run retains its separate import-discovered coverage policy
(80% branches and 95% for the other three metrics) and verifies the actual archive. PR hygiene runs assertions without coverage; use the
complete workspace unit command to check the source gate.

### Caller attribute escape hatch

Remaining native, `data-*`, and ARIA props are applied after component presets, including native `useRender` prop bags. For example,
`<Alert role="status" aria-live="polite">Saved</Alert>` can replace the default announcement semantics. An explicitly supplied `undefined`
can clear an optional preset attribute.

Props consumed for composition still retain that contract: `className` is merged, refs keep their shared ownership and cleanup, and
caller-first cancellable event handlers preserve primitive behavior unless cancelled. Use the documented `render` API for deeper element
composition. Applications own the resulting accessibility and behavior when overriding native semantics or component state markers.

### Canonical APIs only

Storybook-only layout and demo styling is owned and mounted by the corresponding `.stories.tsx` file. Production CSS Modules contain only
component styling; demo styles are not part of the built or packed library. Story mounting preserves scoped class names without adding
application style objects or a styling dependency.

- Canonical `toast` is a Base UI manager: `toast.add({title, timeout, type})`, `update`, `close`, `promise`. Mount `Toaster` first.
  `ToastData<T>` / `ToastObject<T>` are notification data; `Toast` is the component.
- The callable toast facade is removed. No Sonner export/dependency is introduced.
- `CommandDialog` is a modal shell containing exactly one explicit `Command`. Command is native substring/custom-score matching, not cmdk.
- `AlertDialogAction` does not close automatically. Close explicitly after success and retain pending/rejection behavior.
- Button's icon sizes require `aria-label` or `aria-labelledby`, and `ButtonProps` is a union: extend it with `type X = ButtonProps & {…}`,
  not an interface. Links stay native `<a>` elements styled with `buttonVariants()` rather than Button render targets.
- Toasts persist until closed unless `timeout` is set (it defaults to `0`; v2.4 dismissed after 5000 ms), and visual effects settle five
  seconds after first scrolling into view unless `loop`. See MIGRATION for changed defaults, removed toast options and generated controls.
- Root collision names are intentional: component `FieldError` versus `RHFFieldError`; native `Label` versus `RechartsLabel`; canonical
  `Toast` versus `ToastData`; original `DirectionProvider`/`useDirection` with `TextDirection`.

All supported runtime values, public named types and defined component namespaces are explicitly exposed at the root, with short
component/hook/utility subpaths; only the translated DayPicker locales are subpath-only (`@arolariu/components/calendar-locales`). Supported
non-deprecated chart aliases and existing RHF pass-throughs are retained. Private underscore modules may be packed transitively but are
blocked as public entrypoints, including through the retained nested dist wildcard.

## 🚀 Quick Start

Get up and running with @arolariu/components: install the package and its peers, load the stylesheet once, then import components.

### Installation

```bash
npm install @arolariu/components

# Peer dependencies (install if not already in your project)
npm install react@^19 react-dom@^19 @base-ui/react@^1.9 "motion@^13 || ^14" react-hook-form@^7 recharts@^3.8
```

All peers are required: the form components use React Hook Form, the charts use Recharts, and the visual effects use Motion.

### Basic Setup

```tsx
import {Button} from "@arolariu/components/button";
import {Card, CardContent, CardHeader, CardTitle} from "@arolariu/components/card";
import styles from "./app-shell.module.css";

export default function MyApp() {
  return (
    <Card className={styles.card}>
      <CardHeader>
        <CardTitle>Welcome to @arolariu/components</CardTitle>
      </CardHeader>
      <CardContent className={styles.content}>
        <Button>Get Started</Button>
      </CardContent>
    </Card>
  );
}
```

```css
/* app-shell.module.css */
.card {
  width: min(24rem, 100%);
}

.content {
  display: flex;
  justify-content: flex-start;
}
```

### Add Styles (Required)

```tsx
// Import design tokens only (colors, spacing, radii)
import "@arolariu/components/styles";

// Components auto-load their CSS when imported
import {Button, Card} from "@arolariu/components";
```

`@arolariu/components/styles` provides design tokens only. Component CSS is loaded automatically when you import components. The token
stylesheet contains no reset, so your own elements keep their styles.

### Optional Theme Overrides

```css
/* app-theme.css */
:root {
  --ac-primary: oklch(0.5 0.21 262);
  --ac-primary-foreground: oklch(0.99 0.004 260);
  /* Primary text/indicator hue: at least 4.5:1 on --ac-background and 3:1 on --ac-secondary. */
  --ac-primary-emphasis: oklch(0.5 0.21 262);
  --ac-radius-md: 0.75rem;
}

.dark,
[data-theme="dark"] {
  --ac-background: oklch(0.18 0.01 286);
  --ac-foreground: oklch(0.98 0 0);
  --ac-primary-emphasis: oklch(0.72 0.14 262);
}
```

Load this stylesheet after `@arolariu/components/styles`. With the dark selector on `<html>`, your `:root` values then also replace the
package's dark values. Repeat a token in the dark rule when it needs another value there, as `--ac-primary-emphasis` does above.

**That's it.** 🎉 You bring your app layout styles with CSS Modules, and the library provides component styling and tokens.

---

## 📖 Component Catalog

Explore representative components below. The line under each table names the other components of its group; import them the same way, from
`@arolariu/components/<name>`. The live public inventory is owned by `src/index.ts`, package exports, and `src/components/ui/`.

### 🎨 Layout & Structure

| Component       | Description                             | Import                              |
| --------------- | --------------------------------------- | ----------------------------------- |
| **Card**        | Flexible container for grouping content | `@arolariu/components/card`         |
| **AspectRatio** | Maintain consistent aspect ratios       | `@arolariu/components/aspect-ratio` |
| **Separator**   | Visual dividers for content sections    | `@arolariu/components/separator`    |
| **Resizable**   | Split panes with resizable dividers     | `@arolariu/components/resizable`    |

Also in this group: `accordion`, `collapsible` and `scroll-area`.

### 🎭 Interactive Elements

| Component    | Description                               | Import                          |
| ------------ | ----------------------------------------- | ------------------------------- |
| **Button**   | Primary action triggers with variants     | `@arolariu/components/button`   |
| **Input**    | Text input fields with validation support | `@arolariu/components/input`    |
| **Checkbox** | Binary choice selections                  | `@arolariu/components/checkbox` |
| **Select**   | Dropdown selection menus                  | `@arolariu/components/select`   |
| **Slider**   | Range input controls                      | `@arolariu/components/slider`   |

Also in this group: `button-group`, `copy-button`, `flip-button`, `ripple-button` and `toggle`.

### 🧭 Navigation

| Component          | Description                    | Import                                 |
| ------------------ | ------------------------------ | -------------------------------------- |
| **Tabs**           | Tabbed content navigation      | `@arolariu/components/tabs`            |
| **Breadcrumb**     | Hierarchical navigation trails | `@arolariu/components/breadcrumb`      |
| **NavigationMenu** | Complex dropdown navigation    | `@arolariu/components/navigation-menu` |
| **Sidebar**        | Collapsible side navigation    | `@arolariu/components/sidebar`         |
| **Menubar**        | Application and editor menus   | `@arolariu/components/menubar`         |

Also in this group: `command`, `context-menu`, `dropdown-menu`, `pagination` and `toolbar`.

### 📦 Overlays & Dialogs

| Component      | Description                                                                             | Import                            |
| -------------- | --------------------------------------------------------------------------------------- | --------------------------------- |
| **Dialog**     | Modal dialogs and confirmations                                                         | `@arolariu/components/dialog`     |
| **Sheet**      | Slide-out panels from screen edges                                                      | `@arolariu/components/sheet`      |
| **Popover**    | Floating content containers                                                             | `@arolariu/components/popover`    |
| **Tooltip**    | Contextual information on hover                                                         | `@arolariu/components/tooltip`    |
| **DropDrawer** | Responsive menu that becomes a drawer on narrow viewports (`presentation` overrides it) | `@arolariu/components/dropdrawer` |

Also in this group: `alert-dialog`, `drawer` and `hover-card`.

### 📊 Data Display

| Component    | Description                                            | Import                          |
| ------------ | ------------------------------------------------------ | ------------------------------- |
| **Table**    | Semantic table parts in a keyboard-scrollable viewport | `@arolariu/components/table`    |
| **Calendar** | Date selection and navigation                          | `@arolariu/components/calendar` |
| **Avatar**   | User profile pictures and placeholders                 | `@arolariu/components/avatar`   |
| **Badge**    | Status indicators and labels                           | `@arolariu/components/badge`    |
| **Chart**    | Data visualization components                          | `@arolariu/components/chart`    |

Also in this group: `carousel`, `item`, `kbd`, `meter`, `stepper` and `timeline`.

Version 3 also adds the `NativeSelect`, `Attachment`, `Bubble`, `Marker` and `Message` families and exposes Base UI's direction context.
These are domain-independent native/composed display APIs, not upload controls or an AI/chat SDK. Callers supply text, data and policy.

### 🎛️ Form Controls

| Component       | Description                        | Import                              |
| --------------- | ---------------------------------- | ----------------------------------- |
| **Form**        | Form validation and management     | `@arolariu/components/form`         |
| **Field**       | Form field layout primitives       | `@arolariu/components/field`        |
| **InputOTP**    | One-time password input fields     | `@arolariu/components/input-otp`    |
| **InputGroup**  | Grouped text inputs and actions    | `@arolariu/components/input-group`  |
| **RadioGroup**  | Single-choice option groups        | `@arolariu/components/radio-group`  |
| **Switch**      | Toggle switches for binary options | `@arolariu/components/switch`       |
| **Textarea**    | Multi-line text input areas        | `@arolariu/components/textarea`     |
| **ToggleGroup** | Coordinated toggle button groups   | `@arolariu/components/toggle-group` |

Also in this group: `checkbox-group`, `combobox`, `label`, `native-select` and `number-field`.

### 💬 Feedback & Status

| Component    | Description                     | Import                          |
| ------------ | ------------------------------- | ------------------------------- |
| **Alert**    | Important message notifications | `@arolariu/components/alert`    |
| **Progress** | Task completion indicators      | `@arolariu/components/progress` |
| **Skeleton** | Loading state placeholders      | `@arolariu/components/skeleton` |
| **Toast**    | Base UI-backed toast system     | `@arolariu/components/toast`    |
| **Spinner**  | Loading indicators              | `@arolariu/components/spinner`  |

Also in this group: `async-boundary`, `card-skeleton`, `empty`, `error-boundary`, `form-skeleton`, `list-skeleton`, `loading-overlay` and
`table-skeleton`.

Card/Form/List/Table skeleton layouts keep their native div refs and defaults. Every count is a finite nonnegative integer ≤ 10,000; table
total cells **including its optional default-visible header** are also capped at 10,000. Invalid/over-limit inputs throw RangeError before
allocation, without coercion/clamping. Skeletons pulse twice and then stay static; `animated={false}` is explicit static presentation.
Skeletons announce nothing: callers own one loading announcement through a status region mounted before loading starts (not `aria-busy` on
that region).

### 🎪 Animated Backgrounds

| Component               | Description                     | Import                                      |
| ----------------------- | ------------------------------- | ------------------------------------------- |
| **DotBackground**       | Animated dot matrix backgrounds | `@arolariu/components/dot-background`       |
| **BubbleBackground**    | Floating bubble animations      | `@arolariu/components/bubble-background`    |
| **FireworksBackground** | Particle explosion effects      | `@arolariu/components/fireworks-background` |
| **GradientBackground**  | Dynamic gradient animations     | `@arolariu/components/gradient-background`  |

Also in this group: `background-beams` and `hole-background`, the text effects `counting-number`, `gradient-text`, `highlight-text` and
`typewriter`, and the `scratcher` reveal card.

**Storybook demos:** There is no hosted build. To browse the stories locally, run `npm run storybook` in `packages/components` (Storybook
serves on port 6006).

### 🪝 Hooks & Utilities

Hooks and utilities have their own subpaths too, such as `@arolariu/components/useMediaQuery`.

| Group                    | Imports                                                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **State & timing**       | `useControllableState`, `useDebounce`, `useEventCallback`, `useInterval`, `useLocalStorage`, `usePrevious`, `useThrottle`, `useTimeout`       |
| **Screen & preferences** | `useBreakpoint`, `useColorScheme`, `useIsMobile`, `useMediaQuery`, `usePrefersContrast`, `useReducedMotion`, `useWindowSize`                  |
| **DOM & accessibility**  | `useAnnounce`, `useClipboard`, `useFocusManager`, `useFocusVisible`, `useId`, `useIntersectionObserver`, `useMergedRefs`, `useOnClickOutside` |
| **Building blocks**      | `direction`, `focus-scope`, `visually-hidden`                                                                                                 |
| **Utilities**            | `utilities` (`cn()` joins class names), `color-conversion-utilities` (hex and HSL helpers), `calendar-locales`                                |

---

## 🔄 Migrating from v0.x

- `@radix-ui/*` was replaced by `@base-ui/react`, which is a peer dependency (`^1.9`); install it alongside the package (see
  [Installation](#installation)).
- `tailwindcss` is no longer a peer dependency.
- `asChild` is removed. Compose with `render` and preserve the primitive's DOM props/ref.
- The former `sonner` wrapper is removed; use the current `@arolariu/components/toast` surface.
- Use component props such as `variant` and `size` to style package components. `buttonVariants()` remains the way to give a native link the
  button appearance (`<a href='/docs' className={buttonVariants({variant: "outline"})}>`); import it from the package root to call it in a
  Server Component (`import {buttonVariants} from "@arolariu/components"`); the `@arolariu/components/button` subpath is a client module, so
  its re-export is callable only from Client Components. `badgeVariants()` and the other class helpers (`buttonGroupVariants`,
  `markerVariants`, `navigationMenuTriggerStyle`, `tabsListVariants`, `toggleVariants`) follow the same rule.
- CSS custom properties now use the `--ac-*` prefix.

MIGRATION has the [step-by-step guide from v0.x to 1.0](./MIGRATION.md#-historical-migration-guide-v0x--v10). Apply its
[2.4 → 3 section](./MIGRATION.md#v24-to-v3) as well.

---

## 🏗️ Architecture

### Primitives

- **Base layer**: [`@base-ui/react`](https://base-ui.com/) provides the primitive building blocks
- **Composition**: Base UI's `render` prop is the only composition API. Most Base UI-backed parts accept it; charts, visual effects and
  layout parts such as Card, Table and Alert render their own elements
- **React 19 contract**: refs are props; deprecated compatibility adapters are not shipped

### Styling

- Components that own visual presentation use a colocated **CSS Module** such as `button.module.css`; style-free composition primitives may
  omit one
- `className` remains the public extension point for consumer overrides
- Base UI state attributes such as `[data-popup-open]`, `[data-panel-open]`, `[data-starting-style]`/`[data-ending-style]`,
  `[data-disabled]`, `[data-checked]`, and `[data-selected]` drive stateful styling
- `cn()` now uses **`clsx` only** for predictable class composition

### Theming

- Design tokens live in `src/index.css`
- Theme tokens use the `--ac-` prefix, for example:
  - `--ac-primary`
  - `--ac-primary-emphasis` — the primary hue for text, icons and value indicators drawn directly on neutral surfaces (Badge `link` text,
    the active Stepper number, Accordion hover text, Progress/Meter/Slider fills, NumberField scrubbing text), kept at 4.5:1 on
    `--ac-background` and 3:1 on `--ac-secondary`; `--ac-primary` stays the fill behind `--ac-primary-foreground`. Themes that override
    `--ac-primary` must override this token too, in every theme they support, keeping both ratios.
  - `--ac-background`
  - `--ac-radius-md`
  - `--ac-chart-1`
- Dark mode is activated with either:
  - a `.dark` class
  - or a `[data-theme="dark"]` attribute (a `ChartConfig` entry's `theme.dark` color is the exception: it applies only under `.dark`)
- The package does not follow the system setting by itself; the `useColorScheme` hook reads it

### Build & Distribution

- Built with **RSLib** using ESM output
- Tree-shakeable direct imports for components
- TypeScript declarations and source maps included

### Common Import Paths

```tsx
import {Button} from "@arolariu/components/button";
import {useIsMobile} from "@arolariu/components/useIsMobile";
import {cn} from "@arolariu/components/utilities";
import {convertHexToHslString} from "@arolariu/components/color-conversion-utilities";
import {enUS, fr, ro} from "@arolariu/components/calendar-locales"; // Translated DayPicker locales for <Calendar locale>
```

---

## 💡 Usage Examples

[EXAMPLES.md](./EXAMPLES.md) has more recipes, such as validated forms, a data table, a sidebar and error handling.

### Building a Login Form

```tsx
import {useState} from "react";

import {Alert, AlertDescription} from "@arolariu/components/alert";
import {Button} from "@arolariu/components/button";
import {Card, CardContent, CardFooter, CardHeader, CardTitle} from "@arolariu/components/card";
import {Checkbox} from "@arolariu/components/checkbox";
import {Input} from "@arolariu/components/input";
import {Label} from "@arolariu/components/label";
import styles from "./login-form.module.css";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");

  return (
    <div className={styles.wrapper}>
      <Card className={styles.card}>
        <CardHeader>
          <CardTitle>Welcome Back</CardTitle>
        </CardHeader>
        <CardContent className={styles.content}>
          {error ? (
            <Alert variant='destructive'>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className={styles.field}>
            <Label htmlFor='email'>Email</Label>
            <Input
              id='email'
              type='email'
              placeholder='you@example.com'
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <div className={styles.field}>
            <Label htmlFor='password'>Password</Label>
            <Input
              id='password'
              type='password'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          <div className={styles.checkboxRow}>
            <Checkbox
              id='remember'
              checked={rememberMe}
              onCheckedChange={setRememberMe}
            />
            <Label htmlFor='remember'>Remember me</Label>
          </div>
        </CardContent>
        <CardFooter>
          <Button className={styles.submitButton}>Sign In</Button>
        </CardFooter>
      </Card>
    </div>
  );
}
```

### Data Dashboard

```tsx
import {Badge} from "@arolariu/components/badge";
import {Card, CardContent, CardHeader, CardTitle} from "@arolariu/components/card";
import {Progress} from "@arolariu/components/progress";
import styles from "./dashboard.module.css";

export function Dashboard() {
  return (
    <div className={styles.grid}>
      <Card>
        <CardHeader>
          <CardTitle className={styles.titleRow}>
            Sales <Badge variant='secondary'>+12%</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className={styles.stack}>
          <Progress
            value={75}
            aria-label='Monthly sales goal'
          />
          <p className={styles.mutedText}>75% of monthly goal</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Team Health</CardTitle>
        </CardHeader>
        <CardContent className={styles.stack}>
          <p className={styles.metric}>24 active contributors</p>
          <p className={styles.mutedText}>Using `--ac-*` tokens and Base UI primitives across the app</p>
        </CardContent>
      </Card>
    </div>
  );
}
```

### Interactive Navigation

```tsx
import {NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList} from "@arolariu/components/navigation-menu";
import {Sheet, SheetContent, SheetTitle, SheetTrigger} from "@arolariu/components/sheet";
import {MenuIcon} from "lucide-react";
import styles from "./app-header.module.css";

export function AppHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.container}>
        <h1 className={styles.brand}>My App</h1>

        <NavigationMenu className={styles.desktopNav}>
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuLink href='/'>Home</NavigationMenuLink>
            </NavigationMenuItem>
            <NavigationMenuItem>
              <NavigationMenuLink href='/about'>About</NavigationMenuLink>
            </NavigationMenuItem>
          </NavigationMenuList>
        </NavigationMenu>

        <Sheet>
          <SheetTrigger
            aria-label='Open navigation'
            render={
              <button
                type='button'
                className={styles.mobileTrigger}
              />
            }>
            <MenuIcon />
          </SheetTrigger>
          <SheetContent>
            <SheetTitle>Navigation</SheetTitle>
            <nav className={styles.mobileNav}>
              <a href='/'>Home</a>
              <a href='/about'>About</a>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
```

---

## 🛠️ Advanced Features

### Tree Shaking & Bundle Optimization

**@arolariu/components** is built with bundle optimization in mind.

```tsx
// ✅ Optimal: import only what you need
import {Button} from "@arolariu/components/button";
import {Card} from "@arolariu/components/card";

// ❌ Avoid when bundle size matters
import {Button, Card} from "@arolariu/components";
```

Exception: Server Components import the pure class helpers such as `buttonVariants` from the root, their only server-callable path; bundlers
that honour the package's `sideEffects` field (only CSS files have side effects), and Next.js `optimizePackageImports`, still load only the
modules you use.

**Bundle Impact**

- Sizes are not tracked in this repository: measure your own build with your bundler's analyzer
- Full library: importable as ESM
- With tree shaking: only pay for what you use

### TypeScript Integration

Full TypeScript support with intelligent autocomplete.

```tsx
import {Button, type ButtonProps} from "@arolariu/components/button";
import {cn} from "@arolariu/components/utilities";
import styles from "./custom-button.module.css";

// ButtonProps is a union (icon sizes require aria-label or aria-labelledby), so extend it with an intersection type, not an interface.
type CustomButtonProps = ButtonProps & {
  icon?: React.ReactNode;
};

export function CustomButton({icon, children, className, ...props}: CustomButtonProps) {
  return (
    <Button
      className={cn(styles.customButton, className)}
      {...props}>
      {icon ? <span className={styles.icon}>{icon}</span> : null}
      <span>{children}</span>
    </Button>
  );
}
```

### Server-Side Rendering (SSR)

Works with the **Next.js** App Router, which the repository website uses. Other SSR frameworks are not tested here; they need a bundler that
processes CSS imported from npm packages. Server Components can render the components directly, because the modules that need the browser
carry `"use client"`.

```tsx
// app/page.tsx
import {Button} from "@arolariu/components/button";
import {Card, CardContent} from "@arolariu/components/card";

export default function HomePage() {
  return (
    <Card>
      <CardContent>
        <Button>Server-rendered Button</Button>
      </CardContent>
    </Card>
  );
}
```

Load the tokens, choose the theme and render one `Toaster` in the root layout:

```tsx
// app/layout.tsx
import "@arolariu/components/styles";
import {Toaster} from "@arolariu/components/toast";

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return (
    <html
      lang='en'
      data-theme='dark'>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
```

### Theming & Customization

Built around **OKLCH CSS custom properties** and **CSS Modules**.

```css
/* theme-overrides.module.css: a light-theme scope */
.themeScope {
  --ac-primary: oklch(0.5 0.14 250);
  --ac-primary-foreground: oklch(0.99 0.004 250);
  /* Light value; a scope used in a dark theme needs its own (4.5:1 on its background, 3:1 on its secondary). */
  --ac-primary-emphasis: oklch(0.5 0.14 250);
  --ac-muted: oklch(0.96 0.01 286);
  --ac-radius-md: 0.875rem;
}
```

```tsx
import {Button} from "@arolariu/components/button";
import styles from "./theme-overrides.module.css";

export function ThemedExample() {
  return (
    <section className={styles.themeScope}>
      <Button>Custom themed button</Button>
    </section>
  );
}
```

---

## 🔍 Debugging & Development

### Complete Source Map Support

**Debug like a pro** with comprehensive development tools.

- ✅ **JavaScript source maps** for accurate debugging
- ✅ **CSS source maps** for CSS Module debugging
- ✅ **TypeScript declaration maps** for IDE IntelliSense
- ✅ **Original source access** via included `src/` directory

### Browser DevTools Integration

```tsx
import {Button} from "@arolariu/components/button";

function MyComponent() {
  return <Button onClick={() => console.log("Clicked!")}>Debug Me</Button>;
}
```

Inspect generated class names, Base UI data attributes, and source-mapped module styles directly in DevTools.

📖 **[Full Debugging Guide](./DEBUGGING.md)** - Learn advanced debugging techniques.

---

## 🌐 Browser Support

**Modern browsers only.** The package's CSS is built for current engines: it is not lowered for older ones, and the build drops
vendor-prefixed fallbacks that current engines no longer need. These are the minimum versions:

| Browser                       | Minimum version |
| ----------------------------- | --------------- |
| 🌟 **Chrome/Edge**            | 120+            |
| 🦊 **Firefox**                | 121+            |
| 🧭 **Safari** (macOS and iOS) | 16.5+           |

**Why these versions?** The component and token stylesheets use, without fallbacks:

- the `:dir()` pseudo-class (Chrome/Edge 120, Firefox 49, Safari 16.4) for right-to-left adjustments and for the inset Sidebar's margins in
  both directions. Engines without it drop each of those rules entirely, left-to-right branches included.
- unprefixed `background-clip: text` in GradientText (Chrome/Edge 120, Firefox 49, Safari 15.5)
- the `:has()` selector (Chrome/Edge 105, Firefox 121, Safari 15.4)
- native CSS nesting (Chrome/Edge 112, Firefox 117, Safari 16.5); every nested selector starts with `&` or another symbol, as those first
  releases require
- `oklch()` design tokens and `color-mix()` derived colors (Chrome/Edge 111, Firefox 113, Safari 16.2)
- media-query range syntax, container queries and dynamic viewport units such as `dvh` (all supported by Safari 16.4 and the Chrome/Edge and
  Firefox versions above)

LoadingOverlay's translucent backdrop also uses relative color syntax (`rgb(from …)`), which Firefox supports from 128: earlier Firefox
drops that declaration and shows the overlay without its tint. Its optional `blur` uses the unprefixed `backdrop-filter`, which Safari
supports from 18, so earlier Safari shows no blur. `field-sizing`, `interpolate-size` and `text-wrap` are progressive enhancements.

These minimums follow from the shipped CSS features; they are not the result of testing every listed engine. Vitest/Happy DOM and CSS
parsing do not prove native focus/inert, physical gestures/touch, paint/animation, scrolling/anchoring or screen-reader speech; see
[ACCESSIBILITY.md](./ACCESSIBILITY.md#verification-boundary) for the manual browser and assistive-technology checks.

---

## 🤝 Contributing

We welcome contributions. Help make @arolariu/components even better.

### Quick Start for Contributors

```bash
# 1. Fork and clone the repository
git clone https://github.com/your-username/arolariu.ro.git
cd arolariu.ro

# 2. Install dependencies
npm install

# 3. Rebuild the package on every change (for Storybook, run `npm run storybook` in packages/components)
npm run dev:components

# 4. Make your changes, test, and build
npm run test:components
npm run build:components
```

### Ways to Contribute

- 🐛 **Report bugs** - Found an issue? [Open an issue](https://github.com/arolariu/arolariu.ro/issues)
- 💡 **Suggest features** - Have an idea? We'd love to hear it
- 🔧 **Fix issues** - Browse [open issues](https://github.com/arolariu/arolariu.ro/issues) and submit PRs
- 📖 **Improve docs** - Help make our documentation clearer
- 🎨 **Add components** - Contribute new components following our patterns

### Component Development Guidelines

1. **Follow accessibility standards** - Use Base UI primitives when appropriate
2. **Include TypeScript types** - Full type definitions required
3. **Add stories or demos** - Document variants and use cases
4. **Write tests** - Ensure components work correctly
5. **Follow naming conventions** - Use clear, descriptive names
6. **Prefer CSS Modules** - Keep component styles colocated and token-driven

**[Read our full contributing guide →](./CONTRIBUTING.md)**

---

## 📦 Package Details

### Bundle Information

Package size analysis: see [Bundlephobia](https://bundlephobia.com/package/@arolariu/components).

**Key Stats**

- 📦 **Version**: see the npm badge or live package manifest
- 🌲 **Tree-shakeable**: import only what you need
- 📝 **TypeScript**: typed package with declaration output
- ♿ **Accessibility**: Base UI-backed primitives and patterns
- 🎭 **Styling**: CSS Modules + package-level design tokens
- 🌙 **Theming**: `--ac-*` tokens with `.dark` and `[data-theme="dark"]` support

### Dependencies

Peer dependencies, installed by your app (ranges in [Installation](#installation)):

- **react** and **react-dom**
- **@base-ui/react** - Accessible component primitives in a single package
- **motion** - Animation library
- **react-hook-form** and **recharts** - Form and chart integrations

Runtime dependencies installed with the package:

- **clsx** - Class name composition used by `cn()`
- **lucide-react** - Icon set
- **embla-carousel-react**, **react-day-picker**, **input-otp**, and **react-resizable-panels** - Specialized UI integrations

Removed from the current Base UI architecture:

- `@radix-ui/*`
- `tailwind-merge`
- `class-variance-authority`
- `tailwindcss-animate`
- `vaul`
- `sonner`
- `cmdk`

---

## 📄 License

**MIT License** - Use freely in personal and commercial projects.

```
MIT License

Copyright (c) 2025 Alexandru-Razvan Olariu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software...
```

[**View full license →**](./LICENSE.md)

---

## 👨‍💻 About the Author

**Alexandru-Razvan Olariu**

Software engineer, solution architect and mentor, passionate about creating beautiful, accessible user interfaces and developer tools.

- 🌐 **Website**: [arolariu.ro](https://arolariu.ro)
- 💻 **GitHub**: [@arolariu](https://github.com/arolariu)
- 💼 **LinkedIn**: [Alexandru-Razvan Olariu](https://www.linkedin.com/in/olariu-alexandru/)
- 📧 **Email**: [admin@arolariu.ro](mailto:admin@arolariu.ro)

---

## 🙏 Acknowledgments & Inspiration

This library wouldn't exist without these amazing projects.

- 🎨 **[Base UI](https://base-ui.com/)** - Accessible component primitives
- 💫 **[shadcn/ui](https://ui.shadcn.com/)** - Component design patterns and inspiration
- 🎭 **CSS Modules** - Scoped styling model used throughout the library
- ⚡ **[Motion](https://motion.dev/)** - Animation library for React
- 🛠️ **[Rslib](https://rslib.dev/)** - Fast, modern bundling with Rsbuild
- 📖 **[Storybook](https://storybook.js.org/)** - Component development environment
- 🎪 **[Magic UI](https://magicui.design/)** - Additional component inspiration
- ✨ **[Aceternity UI](https://ui.aceternity.com/)** - Creative component patterns

**Special thanks** to the open-source community for making all of this possible. 💜

---

<div align="center">

## ⭐ Star the Project

If **@arolariu/components** helps you build better UIs, please consider giving it a star on GitHub.

[![GitHub stars](https://img.shields.io/github/stars/arolariu/arolariu.ro?style=social)](https://github.com/arolariu/arolariu.ro)

**[⭐ Star on GitHub](https://github.com/arolariu/arolariu.ro)** • **[📖 View Component Catalog](#-component-catalog)** •
**[🐛 Report Issues](https://github.com/arolariu/arolariu.ro/issues)**

---

**Built with ❤️ for the React community**

_Making beautiful, accessible UIs easier to build, one component at a time._

</div>

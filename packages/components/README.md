# @arolariu/components

[![npm version](https://img.shields.io/npm/v/@arolariu/components)](https://www.npmjs.com/package/@arolariu/components)
[![license](https://img.shields.io/npm/l/@arolariu/components)](./LICENSE.md)

React 19 components built on [Base UI](https://base-ui.com/) primitives and styled with CSS Modules. The library is domain-agnostic: it has
no product logic and fetches no data, so any React application can use it.

- **Components and hooks** for forms, overlays, navigation, tables, charts, loading states and visual effects.
- **Light and dark themes** built from `--ac-*` custom properties that you can override.
- **ES modules** with one entry point per component, TypeScript types, source maps and the original source.
- **Accessible defaults**: native semantics and keyboard behavior that target WCAG 2.2 A and AA. Your application owns the rest, as
  [ACCESSIBILITY.md](./ACCESSIBILITY.md) explains.

Upgrading from version 2? Follow [MIGRATION.md](./MIGRATION.md).

## Installation

```bash
npm install @arolariu/components

# Peer dependencies
npm install react@^19 react-dom@^19 @base-ui/react@^1.9 "motion@^13 || ^14" react-hook-form@^7 recharts@^3.8
```

All peers are required: the form components use React Hook Form, the charts use Recharts and the visual effects use Motion. React 18 is not
supported.

## Quick start

Load the design tokens once, in your application's entry point:

```tsx
// app/layout.tsx, main.tsx or similar
import "@arolariu/components/styles";
```

Then import components. Each one loads its own CSS:

```tsx
import {Button} from "@arolariu/components/button";
import {Card, CardContent, CardHeader, CardTitle} from "@arolariu/components/card";

export function Welcome() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome</CardTitle>
      </CardHeader>
      <CardContent>
        <Button>Get started</Button>
      </CardContent>
    </Card>
  );
}
```

The token stylesheet only defines custom properties. It does not reset or restyle your elements.

Continue with [EXAMPLES.md](./EXAMPLES.md) for complete recipes, such as a validated form, a confirmation dialog, a command palette and a
sidebar.

### Imports

Components, hooks and utilities each have their own path, named after the source file:

```tsx
import {NavigationMenu} from "@arolariu/components/navigation-menu";
import {useMediaQuery} from "@arolariu/components/useMediaQuery";
import {cn} from "@arolariu/components/utilities";
import {enUS, fr, ro} from "@arolariu/components/calendar-locales"; // Locales for Calendar
```

The package root exports the same names, except the calendar locales. Prefer the separate paths: they load only the module you name. A root
import does the same only when your bundler honours the package's `sideEffects` field, or when you add the package to
`optimizePackageImports` in Next.js.

## Components

Every name below is also an import path: `@arolariu/components/<name>`.

| Area            | Components                                                                                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions         | `button`, `button-group`, `copy-button`, `flip-button`, `ripple-button`, `toggle`, `toggle-group`                                                                                                            |
| Forms           | `checkbox`, `checkbox-group`, `combobox`, `field`, `form`, `input`, `input-group`, `input-otp`, `label`, `native-select`, `number-field`, `radio-group`, `select`, `slider`, `switch`, `textarea`            |
| Overlays        | `alert-dialog`, `dialog`, `drawer`, `hover-card`, `popover`, `sheet`, `tooltip`                                                                                                                              |
| Navigation      | `breadcrumb`, `command`, `context-menu`, `dropdown-menu`, `dropdrawer`, `menubar`, `navigation-menu`, `pagination`, `sidebar`, `tabs`, `toolbar`                                                             |
| Layout          | `accordion`, `aspect-ratio`, `collapsible`, `resizable`, `scroll-area`, `separator`                                                                                                                          |
| Data display    | `avatar`, `badge`, `calendar`, `card`, `carousel`, `chart`, `item`, `kbd`, `meter`, `stepper`, `table`, `timeline`                                                                                           |
| Messages        | `attachment`, `bubble`, `marker`, `message`                                                                                                                                                                  |
| Feedback        | `alert`, `card-skeleton`, `empty`, `form-skeleton`, `list-skeleton`, `loading-overlay`, `progress`, `skeleton`, `spinner`, `table-skeleton`, `toast`                                                         |
| Visual effects  | `background-beams`, `bubble-background`, `counting-number`, `dot-background`, `fireworks-background`, `gradient-background`, `gradient-text`, `highlight-text`, `hole-background`, `scratcher`, `typewriter` |
| Building blocks | `async-boundary`, `direction`, `error-boundary`, `focus-scope`, `visually-hidden`                                                                                                                            |

`dropdrawer` is a menu that becomes a drawer on narrow screens. The message components only display content: they do not upload files or
connect to a chat service.

Storybook shows every component with its variants. There is no hosted build, so run it from a clone of the repository: `npm run storybook`
in `packages/components` serves it on port 6006.

### Hooks and utilities

| Area                   | Import                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| State and timing       | `useControllableState`, `useDebounce`, `useEventCallback`, `useInterval`, `useLocalStorage`, `usePrevious`, `useThrottle`, `useTimeout`       |
| Screen and preferences | `useBreakpoint`, `useColorScheme`, `useIsMobile`, `useMediaQuery`, `usePrefersContrast`, `useReducedMotion`, `useWindowSize`                  |
| DOM and accessibility  | `useAnnounce`, `useClipboard`, `useFocusManager`, `useFocusVisible`, `useId`, `useIntersectionObserver`, `useMergedRefs`, `useOnClickOutside` |
| Utilities              | `utilities` (`cn()` joins class names), `color-conversion-utilities` (hex and HSL helpers), `calendar-locales`                                |

## Behavior to know

Some components deliberately leave a decision to you:

- **Toasts stay until someone closes them.** Render one `Toaster`, then call `toast.add({title, type, timeout})`, `toast.update`,
  `toast.close` or `toast.promise`. `timeout` is in milliseconds and defaults to `0`, which means no timeout.
- **`AlertDialogAction` does not close the dialog.** Close it yourself when the work succeeds, and keep it open to show a failure.
- **`CommandDialog` is only the modal shell.** Put exactly one `Command` inside it. `Command` matches substrings unless you pass a `filter`.
- **Icon buttons need a name.** The sizes `icon`, `icon-xs`, `icon-sm` and `icon-lg` require `aria-label` or `aria-labelledby`.
- **Skeletons do not announce loading.** Write the loading text into a status region that is already on the page. Skeleton counts must be
  whole numbers from 0 to 10,000, and a table's total number of cells has the same limit. Other values throw a `RangeError`.
- **Automatic motion ends.** Skeletons pulse twice. Visual effects stop five seconds after they first scroll into view, unless you pass
  `loop` and [give users a pause control](./ACCESSIBILITY.md#motion-and-timed-content).
- **Three names are qualified at the package root.** `FieldError`, `Label` and `Toast` are components. React Hook Form's error type is
  `RHFFieldError`, the Recharts label is `RechartsLabel` and notification data is `ToastData`.

## Customization

### Render another element

`render` replaces the element of a part and keeps its behavior. For example, a dialog trigger can look like a `Button`:

```tsx
<Dialog>
  <DialogTrigger render={<Button variant='outline' />}>Rename</DialogTrigger>
  <DialogContent>
    <DialogTitle>Rename project</DialogTitle>
  </DialogContent>
</Dialog>
```

`DialogTitle` names the dialog, so keep one in every `DialogContent`.

Most parts built on Base UI accept `render`. Charts, visual effects and layout parts such as `Card`, `Table` and `Alert` do not. When a part
that acts as a button renders another element, such as a `<div>`, also set `nativeButton={false}`.

### Style a link as a button

Keep navigation in native links and give them the button classes:

```tsx
import {buttonVariants} from "@arolariu/components";

export function DocsLink() {
  return (
    <a
      href='/docs'
      className={buttonVariants({variant: "outline"})}>
      Documentation
    </a>
  );
}
```

A link rendered through `Button` would be announced as a button and activated by the Space key.

### Wrap a component

`ButtonProps` is a union, because icon sizes require a name. Extend it with a type, not with an interface:

```tsx
import {Button, type ButtonProps} from "@arolariu/components/button";

type ActionButtonProps = ButtonProps & {
  icon?: React.ReactNode;
};

export function ActionButton({icon, children, ...props}: ActionButtonProps) {
  return (
    <Button {...props}>
      {icon}
      {children}
    </Button>
  );
}
```

Components treat the props you pass in the same way:

- `className` is added to the component's own classes.
- `ref` is an ordinary prop that points at the rendered element.
- Other attributes, including `data-*` and ARIA, are applied after the component's defaults. `<Alert role='status'>` therefore changes the
  role, and `undefined` removes an optional default. You then own the resulting semantics.

Style states through data attributes such as `data-checked`, `data-disabled`, `data-popup-open` and `data-panel-open`, not through generated
class names.

## Theming

Override the tokens in your own stylesheet:

```css
/* Loaded after @arolariu/components/styles */
:root {
  --ac-primary: oklch(0.5 0.21 262);
  --ac-primary-foreground: oklch(0.99 0.004 260);
  --ac-primary-emphasis: oklch(0.5 0.21 262);
  --ac-radius: 0.5rem;
}

.dark,
[data-theme="dark"] {
  --ac-primary-emphasis: oklch(0.72 0.14 262);
}
```

| Tokens                                                                                        | Purpose                                                                                       |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `--ac-background`, `--ac-card`, `--ac-popover`, `--ac-secondary`, `--ac-muted`, `--ac-accent` | Surfaces, each with a `-foreground` token for its text (`--ac-foreground` for the background) |
| `--ac-primary`, `--ac-primary-foreground`                                                     | Filled controls and the text on them                                                          |
| `--ac-primary-emphasis`                                                                       | The primary color as text, icons and progress on neutral surfaces                             |
| `--ac-destructive`, `--ac-success`, `--ac-warning`, `--ac-info`                               | Status colors, each with a `-foreground` token                                                |
| `--ac-border`, `--ac-input`, `--ac-ring`                                                      | Borders, control outlines and focus rings                                                     |
| `--ac-chart-1` to `--ac-chart-5`, `--ac-sidebar-*`                                            | Chart series and the sidebar                                                                  |
| `--ac-radius`, `--ac-size-*`, `--ac-space-*`, `--ac-text-*`                                   | Corners, control sizes, spacing and font sizes                                                |
| `--ac-transition-fast`, `--ac-transition-normal`, `--ac-transition-slow`                      | Transition durations                                                                          |

[`src/index.css`](./src/index.css) lists every token with its default.

- **Override `--ac-primary-emphasis` together with `--ac-primary`,** in every theme you support. Keep it at 4.5:1 on `--ac-background` and
  3:1 on `--ac-secondary`.
- **Turn on the dark theme** with the `dark` class or `data-theme="dark"`, usually on `<html>`. The package does not follow the system
  setting by itself. The `useColorScheme` hook reads that setting.
- **Repeat tokens that need another dark value.** With the dark selector on `<html>`, your `:root` values also win in the dark theme,
  because they load later.
- **Chart colors are an exception.** The `theme.dark` color of a `ChartConfig` entry applies only under the `dark` class.

## Server rendering

The library works with the Next.js App Router. Server Components can render the components directly, and modules that need the browser carry
`"use client"`:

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

`badgeVariants`, `buttonVariants`, `buttonGroupVariants`, `markerVariants`, `navigationMenuTriggerStyle`, `tabsListVariants` and
`toggleVariants` are plain functions that return class names. A Server Component can call them only when it imports them from the package
root. The component paths, such as `@arolariu/components/button`, are client modules.

Other server-rendering frameworks are not tested here. They need a bundler that processes CSS imported from npm packages.

<!-- The 3.0.0 changelog entry links to this anchor. -->

<a id="-browser-support"></a>

## Browser support

| Browser                | Minimum version |
| ---------------------- | --------------- |
| Chrome and Edge        | 120             |
| Firefox                | 121             |
| Safari (macOS and iOS) | 16.5            |

The package's CSS is not lowered for older browsers. These minimums come from the features it uses without a fallback, not from tests in
each browser:

| Feature                            | Chrome and Edge | Firefox | Safari |
| ---------------------------------- | --------------- | ------- | ------ |
| `:dir()`                           | 120             | 49      | 16.4   |
| Unprefixed `background-clip: text` | 120             | 49      | 15.5   |
| `:has()`                           | 105             | 121     | 15.4   |
| CSS nesting                        | 112             | 117     | 16.5   |
| `oklch()` and `color-mix()`        | 111             | 113     | 16.2   |

Two details of `loading-overlay` need newer versions: its tint needs Firefox 128 and its optional blur needs Safari 18. `field-sizing`,
`interpolate-size` and `text-wrap` only improve the result where a browser supports them.

## Troubleshooting

- **Components have no colors or spacing.** Import `@arolariu/components/styles` once. It defines the `--ac-*` tokens that every component
  reads.
- **Node.js or Vitest does not recognize the `.css` extension.** Components import their stylesheets, so a bundler must process the package.
  In Vitest, add the package to `test.server.deps.inline`.
- **"Attempted to call buttonVariants() from the server".** Import the function from `@arolariu/components`, not from
  `@arolariu/components/button`.
- **"A component that acts as a button expected a native `<button>`".** A part rendered another element. Set `nativeButton={false}` for an
  element such as `<div>`. For a link, use [`buttonVariants()`](#style-a-link-as-a-button).
- **"FieldRootContext is missing".** A Base UI `Field` part is outside its `Field.Root`. For a standalone label, use this package's `Label`
  with `htmlFor`. It needs no context.
- **DevTools shows class names such as `button-l0JZc1`.** That is the class from the component's `.module.css` file plus a hash. It is not a
  stable name, so do not target it.
- **You want to read or debug the source.** The build keeps the source layout: `src/components/ui/button.tsx` becomes
  `dist/components/ui/button.js`. JavaScript and CSS maps contain the original source, and declaration maps point to the shipped `src`
  files. Modules that only re-export, such as `dist/index.js`, have no map.

If none of this helps, [open an issue](https://github.com/arolariu/arolariu.ro/issues).

## More documentation

| Document                               | Content                                                   |
| -------------------------------------- | --------------------------------------------------------- |
| [EXAMPLES.md](./EXAMPLES.md)           | Complete recipes to copy                                  |
| [MIGRATION.md](./MIGRATION.md)         | Upgrading from 2.4 to 3, and where to find the v0.x guide |
| [ACCESSIBILITY.md](./ACCESSIBILITY.md) | What the library covers and what your application must do |
| [CHANGELOG.md](./CHANGELOG.md)         | Changes in each release                                   |
| [CONTRIBUTING.md](./CONTRIBUTING.md)   | How to change, test and release the package               |

## License

[MIT](./LICENSE.md), by [Alexandru-Razvan Olariu](https://arolariu.ro).

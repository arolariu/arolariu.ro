# CV Svelte Reference Catalog

Examples, edge cases and reasons behind `.github/instructions/svelte.instructions.md`. Paths are relative to `sites/cv.arolariu.ro`. Open
the named file before you copy its pattern.

## Keep the site standalone

The CV never imports `@arolariu/components`, the website or another package of this repository. When you need something that they already
have, write a small local version. Ask before you add an external dependency.

Use the `@/` alias, which maps to `src/`, for imports between source folders. Relative imports are fine between neighboring files.
SvelteKit's `$lib` alias also works, but the code almost always uses `@/`.

## Shared state

State that several components use lives in a class with runes, in a `*.svelte.ts` module. The module exports a hook instead of the instance,
so that components change the state only through its methods:

```ts
// src/hooks/useTheme.svelte.ts (shortened)
class ThemeState {
  private __theme__ = $state<Theme>("dark");

  constructor() {
    if (browser) {
      const stored = localStorage.getItem("theme") as Theme;
      this.__theme__ = stored ?? "dark";
      this.applyTheme(this.__theme__);
    }
  }

  get current(): Theme {
    return this.__theme__;
  }
}

const themeState = new ThemeState();

export function useTheme() {
  return {
    get current(): Theme {
      return themeState.current;
    },
    toggle: () => themeState.toggle(),
    set: (value: Theme) => themeState.set(value),
  };
}
```

- The module creates one instance, so all components that call `useTheme()` share it.
- The module also runs during prerendering, where `window` and `document` do not exist. Guard every use of the browser with `browser` from
  `$app/environment`.
- Keep state that only one component uses as `$state` in that component, as `src/components/CommandPalette.svelte` does.
- Use `$derived` for a single expression, and `$derived.by` when the calculation needs statements.

## Global listeners

`CommandPalette.svelte` listens for keys on `document`. The layout mounts it exactly once, because a second instance would handle every
shortcut twice:

```ts
// src/components/CommandPalette.svelte
onMount(() => {
  document.addEventListener("keydown", handleKeydown);
  return () => document.removeEventListener("keydown", handleKeydown);
});
```

When a new component listens on `document` or `window`, return the cleanup function from `onMount`. If the component may exist only once,
mount it in `src/routes/+layout.svelte` and say so in a comment. If it needs only its own events, listen on its own element.

## Effects

Use `onMount` for one-time setup, and `$effect` to react to a value. An effect runs again only when a value that it read changes, so it must
read the value it reacts to:

```ts
// src/components/CommandPalette.svelte
$effect(() => {
  // Reference the derived value so the effect re-runs when it updates.
  flatCommands;
  selectedIndex = 0;
});
```

The line `flatCommands;` looks unused, but without it the selection no longer resets when the results change. Keep it and its comment.

`src/components/HelpDialog.svelte` shows another good use: its effect opens and closes the native dialog when the `open` property changes.
`Hero.svelte` and `AnimatedSection.svelte` start a one-time timer in an effect. Use `onMount` for that in new code.

## Pages and the JSON endpoint

`src/routes/+layout.ts` sets the options of every page: prerendered, hydrated in the browser, and without a trailing slash. A page can
therefore use only data that exists at build time, which comes from `src/data/`. Ask before you give a page its own options.

`/rest/json` is not a SvelteKit route. The site README explains its [code](../../../sites/cv.arolariu.ro/README.md#json-api) and its
[deployment](../../../sites/cv.arolariu.ro/README.md#deployment).

## Accessibility

- Use a native `<dialog>` for modal content, as `CommandPalette.svelte` and `HelpDialog.svelte` do. The browser then keeps the focus inside,
  closes the dialog on Escape and makes the page behind it inert. A positioned `<div>` does none of this.
- Give every control without visible text an `aria-label`, as `ThemeToggle.svelte` does.
- `tests/accessibility.spec.ts` runs the axe rules for WCAG 2.1 AA on every page. It also checks headings, landmarks, link names, contrast
  and keyboard focus. Add a new page to its `CV_PAGES` list.

## Styles

- A component with its own styles has a CSS Module beside it, imported as `styles`. `Icon.svelte`, `AnimatedSection.svelte` and the page and
  layout files have none.
- Colors, spacing and fonts are `--cv-*` custom properties in `src/styles/_tokens.scss`. Use them through `var()`, and do not define new
  ones in a component.
- The mixins for breakpoints and effects are in `src/styles/_breakpoints.scss` and `src/styles/_effects.scss`. Load them with `@use` where
  you need them.
- Combine class names with `cx` from `@/lib/utils`:

```svelte
<button class={cx(styles.commandItem, isSelected ? styles.commandItemSelected : styles.commandItemIdle)}>
```

## Tests

Unit tests sit beside the component and use `@testing-library/svelte`. Find an element by its role and name when it has one:

```ts
// src/components/ThemeToggle.test.ts
beforeEach(() => {
  useTheme().set("dark");
});

it("clicking the button toggles the theme from dark to light", async () => {
  const {getByRole} = render(ThemeToggle);
  await fireEvent.click(getByRole("button", {name: /toggle theme/i}));
  expect(useTheme().current).toBe("light");
});
```

- **Set shared state first.** All tests in a file share the theme instance, so set the value that a test needs. To test how the module
  starts, call `vi.resetModules()` and import it again, as `useTheme.svelte.test.ts` does.
- **Coverage ignores components.** `vitest.config.ts` leaves Svelte components, static data and the service worker out of coverage. Test
  component behavior anyway, and use Playwright for layout, native browser behavior and accessibility.
- **Stub missing browser APIs early.** `vitest.setup.ts` runs before a test file is imported, and `beforeEach` runs after it. If a module
  needs a browser API while it loads and Happy DOM lacks it, add the stub at the top level of the setup file. Otherwise the whole test file
  fails to load.
- **Mock SvelteKit modules.** The tests do not load SvelteKit, so its virtual modules do not exist there. `vitest.config.ts` maps the ones
  in use to `src/__mocks__/`. Before a test imports another one, add its mock and its alias.
- **Run code without a page in Node.** Put `// @vitest-environment node` on the first line. These tests have no `document`, and the setup
  file skips them.

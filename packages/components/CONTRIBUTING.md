# Contributing to `@arolariu/components`

Thank you for contributing to the component library.

This package is built around a **Base UI + CSS Modules** architecture. The goal is to keep components accessible, composable, well-typed,
and easy to maintain across the monorepo.

If you are adding or updating a component, this document is the source of truth for how component code in `packages/components` should be
authored.

---

## What This Package Uses

- **Base UI** for accessible primitives and composition APIs
- **CSS Modules** for scoped component styling
- **TypeScript** for public API safety
- **Vitest + Testing Library** for unit and interaction tests
- **RSLib** for package builds

Please align new contributions with the current source architecture in:

- `src/components/ui/button.tsx`
- `src/components/ui/input.tsx`
- `src/components/ui/switch.tsx`
- `src/index.css`

---

## Quick Start

### Prerequisites

- Node.js and npm versions accepted by the `engines` field of the repository root `package.json`
- Git

### Setup

```bash
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro
npm install
cd packages/components
```

### Useful Commands

```bash
npm run build                                          # build dist/ and regenerate the package.json exports
npm run test                                           # build, pack, and run the full suite against the packed archive
npm run test:unit -- <files> --coverage.enabled=false  # fast source-only test loop
npm run test:unit                                      # complete source run with the coverage thresholds
npm run storybook                                      # local Storybook on port 6006
npm run build-storybook                                # static Storybook build
npm run build:exports                                  # regenerate the package.json exports only
npm run build:clean                                    # remove dist/
```

---

## Contribution Scope

Good contributions include:

- fixing bugs in existing components
- improving accessibility behavior
- adding tests
- improving JSDoc and usage documentation
- adding new components that fit the package architecture
- refining CSS token usage or state styling patterns

Before opening a pull request, make sure your changes:

- build successfully
- include or update tests
- preserve accessibility semantics
- follow the authoring pattern documented below

---

## Source Layout

New UI components belong in `src/components/ui/`.

Canonical component file structure:

```text
src/components/ui/
  component.tsx          ← Component implementation
  component.module.css   ← Scoped styles (when the component owns visual styling)
  component.test.tsx     ← Unit tests
  component.stories.tsx  ← Storybook stories
```

When adding a new public component:

1. Create the implementation in `src/components/ui/`.
2. Create a colocated CSS Module when the component owns visual styling.
3. Create a colocated test file.
4. Create a colocated `component.stories.tsx`.
5. Export the public API from `src/index.ts`.
6. Run `npm run build` (or `npm run build:exports`) and commit the regenerated `package.json` `exports` entry that provides the
   `@arolariu/components/<name>` subpath.
7. Add the module to `supportedComponentModules` in `src/index.test.ts`, or a hook to `supportedHookModules`. These lists are maintained by
   hand. A module that is missing from them silently skips the root-export, type and packed-archive checks.

---

## Architecture Principles

### 1. Prefer Base UI Primitives

Use Base UI when a primitive exists for the behavior you need. This ensures:

- keyboard support
- accessible state attributes
- correct ARIA semantics
- predictable composition via `render`

Examples in the current codebase:

- `src/components/ui/input.tsx`
- `src/components/ui/switch.tsx`
- `src/components/ui/accordion.tsx`
- `src/components/ui/button.tsx`

### 2. Use CSS Modules for Styling

All component styles should live in a colocated `*.module.css` file.

Do not introduce alternate styling systems for library component surfaces when a CSS Module belongs with the component.

### 3. Keep Public APIs Typed and Documented

Public props and state types should be explicit, exported when needed, and documented with JSDoc according to RFC 1002.

### 4. Preserve Composition

Components should support Base UI's composition model through `render` where appropriate. When wrapping a Base UI primitive, the wrapper
should preserve the primitive's semantics and state exposure.

---

## Canonical Component Authoring Pattern

For new primitive-like components and wrappers, follow this pattern:

```tsx
"use client";

// 1. Import Base UI primitive + utilities
import { useRender } from "@base-ui/react/use-render";
import { mergeProps } from "@base-ui/react/merge-props";
import { cn } from "@/lib/utilities";
import styles from "./component.module.css";

// 2. Define state and props types with JSDoc (useRender needs a type alias, or an interface that extends Record<string, unknown>)
export type ComponentState = Readonly<{ ... }>;
export interface ComponentProps extends useRender.ComponentProps<"div", ComponentState> { ... }

// 3. Implement with useRender
function Component(props: Readonly<Component.Props>) {
  const { ref, render, className, ...otherProps } = props;
  const state: ComponentState = { ... };
  return useRender<ComponentState, HTMLDivElement>({
    defaultTagName: "div",
    ref,
    render,
    state,
    props: mergeProps<"div">({ className: cn(styles.root, className) }, otherProps),
  });
}
Component.displayName = "Component";

// 4. Add namespace types, then export the merged function and namespace together
namespace Component {
  export type State = ComponentState;
  export type Props = ComponentProps;
}
export { Component };
```

### Implementation Notes

- Import `useRender` from `@base-ui/react/use-render` and `mergeProps` from `@base-ui/react/merge-props`.
- Pass `ref` and the render `state` to `useRender` as options, as `src/components/ui/badge.tsx` does.
- Merge consumer `className` values with module classes via `cn`.
- Set a stable `displayName`.
- Add the `Component` namespace with `State` and `Props` aliases for the public typing pattern used in this package.
- Keep state serializable and focused on what the render callback needs.
- Put a class helper such as `buttonVariants` in a private module without `"use client"` (`_button-variants.ts`) and re-export it from
  `src/index.ts`, so that Server Components can call it from the package root.

### Wrapping an Existing Base UI Primitive

When a Base UI primitive already provides behavior, wrap it instead of recreating it. In that case, follow the pattern used in files such
as:

- `src/components/ui/input.tsx`
- `src/components/ui/switch.tsx`
- `src/components/ui/accordion.tsx`

That usually means:

1. render the Base UI primitive
2. pass the wrapper class through the primitive's `className`; use the state-callback form
   (`(state) => cn(styles.root, typeof className === "function" ? className(state) : className)`) when the consumer `className` may be a
   function
3. forward the consumer's `render` and spread the remaining props onto the primitive
4. preserve Base UI state and accessibility behavior

### Canonical React 19 APIs

The package is React 19-only. Receive `ref` as a typed prop and preserve object/callback cleanup behavior. Do not reintroduce `asChild`,
deprecated aliases or no-op props, and do not add legacy adapters.

Use Base UI's `render` model and exercise the applicable criteria in [ACCESSIBILITY.md](./ACCESSIBILITY.md).

---

## Type and JSDoc Requirements

Document public component APIs so the code explains behavior, not just signatures.

At minimum:

- document exported props interfaces
- document exported state interfaces and type aliases
- document the component itself
- include examples for non-trivial APIs
- document behavior, constraints, and accessibility implications

### Recommended Pattern

````tsx
/**
 * Serializable state exposed to Base UI render callbacks.
 */
export interface ComponentState extends Record<string, unknown> {
  disabled: boolean;
}

/**
 * Props for the shared component wrapper.
 */
export interface ComponentProps extends useRender.ComponentProps<"div", ComponentState> {
  /**
   * Additional CSS classes merged with the root styles.
   */
  className?: string;
}

/**
 * Renders a styled component wrapper with Base UI composition support.
 *
 * @example
 * ```tsx
 * <Component />
 * ```
 */
function Component(props: Readonly<Component.Props>): React.ReactElement {
  // implementation
}
````

Avoid documentation that only restates the symbol name.

`src/jsdoc-contracts.test.ts` enforces the basics for the public API: every export has a summary, components have an example, functions
document their parameters and return values, declared props are documented, `@default` tags match the code, and every `{@link}` resolves.

---

## CSS Module Authoring Rules

CSS Modules are the canonical styling approach for this package.

### Use Design Tokens from `src/index.css`

Use the shared `--ac-*` custom properties defined in:

- `src/index.css`

Examples:

- `--ac-primary`
- `--ac-foreground`
- `--ac-border`
- `--ac-radius-md`
- `--ac-space-3`
- `--ac-transition-fast`

Do not hardcode values that should come from the token system unless the value is truly component-specific.

### Style State Through `data-*` Attributes

Base UI exposes state through attributes such as:

- `[data-checked]`
- `[data-disabled]`
- `[data-panel-open]`

Use those attributes as the primary styling contract.

Example:

```css
.root[data-checked] {
  background-color: var(--ac-primary);
}

.root[data-disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
```

Current examples:

- `src/components/ui/switch.module.css`
- `src/components/ui/accordion.module.css`
- `src/components/ui/button.module.css`

### Guard Hover Styles with Pointer-Capable Media Queries

Hover styles should be wrapped in:

```css
@media (hover: hover) {
  .root:hover {
    /* hover styles */
  }
}
```

Most package styles follow this pattern; it avoids misleading hover behavior on touch-first devices.

### Use `color-mix(in oklch, ...)` for Dynamic Color Treatments

When deriving hover or softened surfaces from tokens, prefer:

```css
background-color: color-mix(in oklch, var(--ac-primary), transparent 10%);
```

This is already used in the package and keeps color transformations consistent with the OKLCH token system.

### Keep Styles Scoped

- use local class names from the module
- avoid global selectors unless there is a strong package-level need
- avoid introducing resets in component CSS
- keep structure and state selectors easy to read
- start every nested selector with `&` or another symbol, because the oldest supported Safari does not accept a nested type selector
- use the `style` prop only for the runtime values that [RFC 1006](../../docs/rfc/1006-component-library-architecture.md#styling) allows

---

## Testing Requirements

Every component must include a colocated `*.test.tsx` file.

Minimum required coverage for each component:

1. **Smoke test**  
   Confirms the component renders without crashing.

2. **Ref forwarding test**  
   Confirms refs reach the expected DOM node when the component supports refs.

3. **`className` merge test**  
   Confirms custom classes are preserved alongside default module styling.

4. **State change or interaction test**  
   Confirms the component updates correctly for clicks, keyboard input, open/closed state, checked state, or other interactive behavior.

5. **Accessibility test**  
   Confirms expected roles, labels, ARIA attributes, and accessible naming.

Reference tests in the current codebase:

- `src/components/ui/input.test.tsx`
- `src/components/ui/switch.test.tsx`
- `src/components/ui/button.test.tsx`

### Testing Stack

- Vitest
- `@testing-library/react`
- `@testing-library/jest-dom`
- `@testing-library/user-event` for interactions

### Testing Guidance

- prefer role-based queries
- verify accessible names
- cover keyboard behavior for interactive controls
- assert state attributes such as `aria-checked` or `data-disabled`
- keep tests focused on public behavior rather than internal implementation details

### Required Type Contracts

The ordinary Vitest suite includes `src/type-contracts.test.ts`. It checks the real production modules, colocated tests, build scripts, and
all TypeScript Storybook stories with strict null checking. This makes `expectTypeOf` and unused `@ts-expect-error` directives real compiler
failures instead of assertions erased by ordinary test transpilation.

Run the focused check from this package:

```powershell
npm run test:unit -- src/type-contracts.test.ts --coverage.enabled=false
```

The test graph emits no declarations: tests and stories are not published declaration surfaces. The package build and real packed contracts
separately verify the emitted public declarations.

### The Package Gate

`npm test` checks the package as applications receive it. It builds the package, packs it with `npm pack`, extracts the tarball beside the
source and runs the complete Vitest suite with `AROLARIU_COMPONENTS_PACKED_ROOT` set to that copy. It uses the installed peers and neither
installs nor publishes anything.

On top of the tests that also run on the source, the gate:

- loads every public entry point and compiles the shipped declarations;
- checks the client directives, the stylesheets and that private modules cannot be imported;
- checks that tests, stories and story-only styles are not in the tarball.

To pass options to Vitest, run `npm run test:packed -- <arguments>`. The gate uses two workers unless you pass `--maxWorkers`. To keep the
tested tarball, set `AROLARIU_COMPONENTS_PACK_OUTPUT` to a directory.

The gate removes its temporary `.packed-contract-*` directory when it finishes and when you stop it with Ctrl+C. After a forced kill, delete
the directory yourself. Git ignores it. The README has [more detail](./README.md#required-package-verification).

### Coverage Thresholds

| Run                 | Lines | Functions | Statements | Branches | Measured code                                             |
| ------------------- | ----- | --------- | ---------- | -------- | --------------------------------------------------------- |
| `npm run test:unit` | 99%   | 99%       | 98%        | 95%      | Runtime code in `src/`, including modules no test imports |
| `npm test`          | 95%   | 95%       | 95%        | 80%      | The modules that the suite imports                        |

`vitest.config.ts` owns the thresholds and the exclusions. Pull request checks run the tests without coverage, so run the complete
`npm run test:unit` before you open one.

---

## Accessibility Expectations

Accessibility is a release requirement, not a follow-up task.

When contributing a component:

- use the appropriate Base UI primitive when available
- preserve keyboard interaction
- preserve focus visibility
- preserve or improve ARIA semantics
- verify labels, roles, and descriptions in tests

If a component is presentational only, it should still avoid introducing inaccessible structure or misleading semantics.

---

## Styling and Naming Conventions

### File Naming

Use lowercase kebab-case:

- `button.tsx`
- `button.module.css`
- `button.test.tsx`

### CSS Class Naming

Prefer simple, local names that match the component structure:

- `root`
- `trigger`
- `thumb`
- `panel`
- `icon`
- `content`

Use variant or size names only when they represent real styling branches:

- `default`
- `destructive`
- `outline`
- `sizeSm`
- `sizeLg`

### Export Naming

- component names use PascalCase
- exported prop and state types use PascalCase
- colocated helpers should have clear names such as `buttonVariants`

---

## Pull Request Checklist

Before opening a pull request, verify that you have:

- [ ] followed the Base UI + CSS Modules architecture
- [ ] added or updated JSDoc for public APIs
- [ ] added `component.test.tsx`
- [ ] added `component.stories.tsx`
- [ ] covered smoke, ref, className, interaction, and accessibility cases
- [ ] used `--ac-*` tokens from `src/index.css`
- [ ] styled component states with `data-*` attributes where applicable
- [ ] wrapped hover styles in `@media (hover: hover)`
- [ ] used `color-mix(in oklch, ...)` when deriving dynamic colors
- [ ] exported the component from `src/index.ts`
- [ ] regenerated and committed the `package.json` `exports`
- [ ] added the new module to the lists in `src/index.test.ts`
- [ ] confirmed the package builds and tests pass

---

## Releasing

The [`official-components-publish`](../../.github/workflows/official-components-publish.yml) workflow publishes the version in
`package.json` to npm. It runs on a manual `workflow_dispatch` (inputs: `dry-run` and the npm dist `tag`, default `latest`) or when a
`components-v*` tag is pushed. It has two jobs:

1. `validate` fails if that version is already published. It then runs `npm run test:packed`, which builds, packs and tests one tarball.
   Finally it checks the tarball's name and version, records its SHA-256 digest and uploads it.
2. `publish` runs in the `npm-publish` environment. It downloads that tarball, verifies the digest and publishes the same file with
   `npm publish --provenance`, or with `npm publish --dry-run` when `dry-run` is set. It does not rebuild.

Notable changes are recorded in [CHANGELOG.md](./CHANGELOG.md). The tests also pin the version. For a new release, update `package.json`,
its entry in the root `package-lock.json` and the expected version in `src/index.test.ts`, and move the `[Unreleased]` notes under the new
version.

---

## Need Help?

If you are unsure how to structure a contribution:

1. start by reviewing an existing component with similar behavior
2. follow the patterns in `button.tsx`, `input.tsx`, or `switch.tsx`
3. keep the implementation small and well-documented
4. open a draft pull request early if you want feedback

Thank you for helping keep `@arolariu/components` consistent, accessible, and maintainable.

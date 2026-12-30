# RFC 1006: Component library architecture

- **Status**: Implemented
- **Date**: 2025-12-25
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `packages/components/`, `@arolariu/components`
- **Related RFCs**: [RFC 0001](./0001-github-actions-workflows.md) (release workflow),
  [RFC 1002](./1002-comprehensive-jsdoc-documentation-standard.md) (JSDoc), [RFC 1008](./1008-scss-system-architecture.md) (website styles)

## Summary

`@arolariu/components` is the domain-agnostic React component library of this repository. It wraps Base UI primitives, styles them with CSS
Modules and `--ac-*` design tokens, and is published to npm. The website uses the published package, not the source in this repository.

The code, `package.json` and the tests describe the current state. This RFC records the decisions behind them, so it lists no components,
versions or counts.

## Context

- Controls need the same keyboard, focus and screen-reader behavior on every page. Building that behavior again for each feature costs time
  and produces differences.
- Generic controls must not know about invoices, accounts, routes or translated text. Otherwise nothing else can reuse them.
- Before version 1.0 the library combined Radix UI packages with Tailwind CSS, so every application had to set up Tailwind. Versions 1 and 2
  kept `asChild` and other old APIs beside the new ones. Version 3 removed them.

## Decision

### Ownership boundary

The library may contain:

- reusable controls, overlays, navigation, forms, feedback, data display and visual effects;
- generic helpers for composition, refs and accessibility;
- design tokens and motion primitives.

It must not contain:

- invoice, merchant, account, route, Clerk, API or product rules;
- website messages or navigation;
- server data access, Server Actions or application stores;
- imports from `sites/**`.

The website adds domain behavior and translated text around the components.

### Base UI composition

When Base UI has a primitive for a behavior, the component wraps it and passes the caller's `render`, `ref`, callbacks and remaining props
through. A component without a primitive that still offers `render` uses Base UI's `useRender` and `mergeProps`. Card, Table, Kbd, Alert,
Field and other parts that do not offer `render` use native elements.

- `render` is the only way to replace an element. Do not bring back `asChild`, deprecated aliases or adapters for old APIs.
- Keep native element behavior by default. Keep Base UI's state, data attributes, merged events and ARIA wiring.
- The library supports React 19 only. A public `ref` is an ordinary typed prop, and a callback ref may return a cleanup function.
- Prefer a native element. A composed replacement needs the same role, keyboard behavior and disabled behavior.
- Links stay native links. `Button` is for actions.

### Props and exports

- Props are precise, readonly types. Do not use `any` or a cast to hide a type mismatch.
- `src/index.ts` names every public component and type. It has no wildcard exports.
- The build gives each public module its own path in the package's export map.
- Modules whose name starts with an underscore are private. The export map blocks them, also through its wildcard path.
- Names that would collide at the root are changed on purpose. For example, `FieldError` is the component and `RHFFieldError` is React Hook
  Form's type.
- Do not export an internal helper only to simplify one application.

### Styling

- A component that owns its look has a CSS Module next to it. A composition component without its own look may omit one.
- Shared tokens live in `src/index.css` under the `--ac-*` prefix. Website styles stay in the website.
- `cn()` combines class names.
- Data attributes style the states. Cover focus, disabled, open, selected, reduced motion, forced colors and both themes.
- CSS files are declared as side effects, so that bundlers keep them.
- Styles that only a story needs live in that story file. They never reach the component's CSS Module or the npm package.

Inline styles are limited to values that exist only at run time. The `style` prop may carry:

1. `--ac-*` custom properties that the component calculates from its props and its CSS Module then reads. Examples are the ratio of
   AspectRatio, the size of Scratcher and the colors of GradientText, BubbleBackground and the chart indicators.
2. Motion values that follow the pointer, as in BubbleBackground.
3. The caller's own `style`, passed through.

Every other declaration belongs in the CSS Module. Chart has one more case: it writes its validated series colors as custom properties in a
scoped `<style>` element.

### Accessibility

The target is WCAG 2.2 level A and AA.
[ACCESSIBILITY.md](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/ACCESSIBILITY.md) owns the criteria, the evidence
and the duties of the application.

- Choose native semantics before ARIA. Keep every name, role, value, description and state.
- Support keyboard and pointer input equally.
- Manage focus when an overlay opens, while it is open and when it closes.
- Announce loading, errors and status changes through a suitable live region.
- Respect reduced motion and forced colors.
- Test the wrapper itself. Base UI is a foundation, not proof, and tests in an emulated DOM do not prove native focus, real contrast or
  screen-reader output.

### Client and server modules

- Add `"use client"` only to the smallest module that needs hooks, handlers, browser APIs, client context or a Base UI client primitive.
- Pure class helpers, such as `buttonVariants`, live in private modules without that directive. The package root re-exports them, so that a
  Server Component can call them from there. The component's own path re-exports them as client references.
- A module without the directive must also work below a client boundary. It must not import `server-only` code or application configuration.

### Packaging and release

`package.json` and `rslib.config.ts` own the version, peer ranges, outputs, export map and published files. The package contains ES modules,
declarations, source maps, CSS and the original source.

The release workflow builds, packs and tests one npm tarball. It publishes that same file after checking its digest. RFC 0001 describes the
workflow.

### Website consumption

The website depends on the npm tarball of a published version, and the lockfile pins its integrity. A normal version range is not enough:
npm can link it to the workspace in this repository, and the website would then build against unreleased source.

Publishing a version and adopting it in the website are two separate changes. The website's builds, tests and containers must not need a
local build of the library.

## Consequences

- Applications get consistent, accessible controls without a CSS framework or a styling runtime.
- Every wrapper must keep passing Base UI's props, refs, events and state through. Each component needs tests for that.
- Data attributes are part of the public behavior, so changing one can break an application's styles.
- Every new public component adds lasting maintenance. It must be domain-agnostic and come with tests, a story and exports.
- A fix reaches the website only after a release and an upgrade.
- A breaking change needs a major version and an entry in `MIGRATION.md`, which ships in the package. The entry covers changed defaults,
  elements, refs, values, callback details and removed APIs.

## Alternatives considered

| Option                                           | Why it lost                                                                      |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| Radix UI packages with Tailwind CSS              | Every application had to set up Tailwind, and each primitive was its own package |
| Runtime CSS-in-JS                                | It adds a styling runtime to every application                                   |
| `asChild` and deprecated aliases beside `render` | Every component would have two composition contracts to type, test and document  |
| Workspace source as the website's dependency     | The website would use unreleased code and need a local build of the library      |

## Working with it

The [contributing guide](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/CONTRIBUTING.md) explains how to add a
component, run the tests and release the package.

These checks enforce the decisions:

| Rule                                                          | Check                                                |
| ------------------------------------------------------------- | ---------------------------------------------------- |
| Explicit exports, private modules and server-callable helpers | `src/index.test.ts`                                  |
| Public types, including uses that must not compile            | `src/type-contracts.test.ts`                         |
| Documentation of the public API                               | `src/jsdoc-contracts.test.ts`                        |
| Contrast of the default tokens                                | `src/styles.test.ts`                                 |
| The package as applications receive it                        | `npm test`, which runs the suite on a packed tarball |

Tests use the real component and the real Base UI primitive, never a mock of either. Stories show the variants. They do not replace tests.

## References

- [`src/index.ts`](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/src/index.ts): the public API
- [`src/index.css`](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/src/index.css): the design tokens
- [`package.json`](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/package.json) and
  [`rslib.config.ts`](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/rslib.config.ts): the package contract
- [`MIGRATION.md`](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/MIGRATION.md): breaking changes for applications
- [Base UI](https://base-ui.com/)

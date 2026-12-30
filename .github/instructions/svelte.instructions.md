---
name: CV Svelte
description: Svelte and SvelteKit rules for the standalone CV site.
applyTo: "sites/cv.arolariu.ro/**/*.svelte,sites/cv.arolariu.ro/**/*.ts,sites/cv.arolariu.ro/**/*.js,sites/cv.arolariu.ro/**/*.scss"
---

# CV Svelte

These rules apply to the CV site only. Read `sites/cv.arolariu.ro/AGENTS.md` and the code next to your change first.

## Rules

- Keep every page prerendered.
- Do not import another package of this repository.
- Use runes and the SvelteKit conventions of the surrounding code.
- Keep state and effects in the smallest component that needs them.
- Preserve semantic HTML, keyboard behavior and accessible names.
- Style with the existing CSS Modules and tokens.
- Keep interactions few and small.

## Reference Catalog

Open `references/svelte.md` only when the task needs a decision about shared rune state, a global listener or an effect, a page option or
the JSON endpoint, a custom widget, a design token, or the test setup. The catalog adds examples to these rules and does not change them.

## Validation

Run the CV build and the smallest relevant test.

## Escalation

Ask before you add a dependency, change the deployment, couple the site to another package, or change the user experience noticeably.

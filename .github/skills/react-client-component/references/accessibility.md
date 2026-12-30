# Client Component Accessibility

Open this for a control, an overlay, a composite widget, a live region, a dynamic list, or motion and theme behavior. Read only the heading
you need. Package paths are relative to `packages/components/src/`.

## Controls and Names

- Use `button` for an action and `a` or `Link` for navigation. Never simulate either with a clickable `div`.
- Give a control a visible label, or a localized `aria-label` when there is none. Name an icon-only control after its action, and hide
  decorative icons.
- Inside a form, a shared `Button` does not submit unless you pass `type="submit"`.
- Disable a native control with `disabled`. A composed non-native control needs `aria-disabled`, the right tab behavior, and blocked pointer
  and keyboard activation. `components/ui/button.test.tsx` covers both kinds.
- Keep a loading control named. Put `aria-busy` on the affected region and announce progress briefly when nothing else shows it. Do not
  announce every render.

## Overlays and Focus

- Reuse the shared dialog, popover, or tooltip. Do not rebuild roles, portals, dismissal, or focus handling.
- A dialog needs a title. Focus enters it, stays inside while it is modal, and returns to the trigger. Escape closes it.
- A popover is not modal by default. Take its dismissal and focus behavior from the shared primitive.
- A tooltip only supplements a named trigger. It must also open on keyboard focus, and it must not hold a required action.
- If the trigger is gone when the overlay closes, focus the nearest stable control. After a validation error, focus the summary or the first
  invalid field.
- Do not move focus for a background update, and never fix focus with an arbitrary delay.
- `components/ui/dialog.test.tsx` and `tooltip.test.tsx` cover what the DOM environment can prove. Check native `inert` and focus wrap in a
  browser.

## Composite Widgets

- Every pointer action needs a keyboard equivalent.
- Define the active item, the bounds, Escape, and selection. `components/ui/combobox.tsx` with its test shows roles, arrow keys, Enter, and
  Escape. The website's `CategoryPicker.tsx` consumes it.
- Do not add `tabIndex={0}` to every item. Use the widget pattern or native controls.

## Live Regions and Lists

- Use `role="alert"` for an urgent error and `role="status"` for progress. Keep the node mounted and change its text. Do not put controls
  inside it.
- Use list or table markup, and a widget role only for a real widget. Use a stable identifier as the key.
- Give each selection control a localized name for its item, as the tables in `view-invoices/_components/tables/` do.
- Show an empty state with an explanation. When a focused item is removed, move focus to a neighbor or to the owning control.

## Motion, Theme, and Focus Styles

- The meaning must survive without animation.
- Website modules use the `reduced-motion` mixin, and the library uses a media query, as in `motion/Collapse.module.css`. Neither stops an
  animation that JavaScript drives: `motion/react` needs its own `useReducedMotion` branch.
- The `focus-ring` mixin emits `&:focus-visible`, so include it on the focusable element itself. Under a container's `:focus-within` it
  never matches. Shared primitives already style their own focus.
- For a custom-drawn control, check focus and contrast in both themes and in forced colors.

# Live Client Component Examples

Read the consumer and test before you use one as a sibling. Website paths are relative to `sites/arolariu.ro/src/`, and package paths to
`packages/components/src/components/ui/`.

| Need                                | Read                                                                                                                        | Look for                                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Route-local combobox                | `app/domains/invoices/_components/category/CategoryPicker.tsx` and its test                                                 | Readonly controlled props, localized options, and keyboard behavior left to the shared `Combobox`            |
| Local confirmation state            | `app/domains/invoices/_dialogs/DeleteInvoiceDialog.tsx`                                                                     | State that ends with the dialog                                                                              |
| Context for one feature             | `app/domains/invoices/create-invoice/_context/CreateInvoiceContext.tsx`, `app/domains/invoices/_contexts/DialogContext.tsx` | Subtree lifetime, stable values, and the error outside the provider                                          |
| Website-wide navigation             | `components/Navigation.tsx`                                                                                                 | Session-aware, localized links. Its hand-built mobile overlay is legacy; use the shared dialog for a new one |
| Shared button                       | `button.tsx` with its variants, stylesheet, test, story, and export                                                         | `render` composition, native defaults, and disabled behavior                                                 |
| Shared presentation                 | `card.tsx`                                                                                                                  | The `ref` prop and `data-slot`, without `forwardRef`                                                         |
| Overlays                            | `dialog.tsx`, `tooltip.tsx`, and their tests                                                                                | Naming, Escape, focus, and both input methods                                                                |
| Loading, failure, and stale results | `app/domains/invoices/create-invoice/island.test.tsx`                                                                       | The latest request wins, and an unmount is safe                                                              |

Take the module extension, import depth, and class access from a sibling: `.module.scss` in the website, `.module.css` with `cn()` in the
library.

## What to Test

Select what the change affects: role and name, prop variants, pointer and keyboard paths, focus entry and return, disabled and loading,
error and empty states, async order, cleanup, provider errors, and the ref target. Check theme, layout, and reduced motion in a story or a
browser.

The [TypeScript test decisions](../../code-unit-test/references/typescript-tests.md) own the boundary and setup.

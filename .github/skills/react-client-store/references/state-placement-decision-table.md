# State Placement Decision Table

[RFC 1005](../../../../docs/rfc/1005-state-management-zustand.md) owns the order of owners and the store rules. This table shows what each
owner looks like in the website. Use the first one that fits. Paths are relative to `sites/arolariu.ro/src/`.

| State                                                               | Owner                              | Live example                                                                                                                | Why not a store                                               |
| ------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Request data, cookies, secrets, flags, or an authoritative snapshot | Server Component or Server Action  | `app/layout.tsx`                                                                                                            | A second authority on the client, and a risk of exposing data |
| A filter, sort, view, or page that a visitor can share              | URL                                | `app/domains/invoices/view-invoices/_hooks/useInvoiceFilters.tsx`                                                           | The URL already owns reload, sharing, and history             |
| A value computed from other state                                   | Render                             | `hooks/usePagination.tsx`                                                                                                   | A stored copy goes out of sync                                |
| One component                                                       | `useState` or `useReducer`         | `app/domains/invoices/_dialogs/DeleteInvoiceDialog.tsx`                                                                     | It would outlive the component                                |
| One mounted subtree                                                 | Context                            | `app/domains/invoices/create-invoice/_context/CreateInvoiceContext.tsx`, `app/domains/invoices/_contexts/DialogContext.tsx` | The provider already has the right lifetime                   |
| Domain records that unrelated routes use                            | The existing entity or scans store | `stores/invoicesStore.tsx`, `stores/scansStore.tsx`                                                                         | –                                                             |
| A preference that unrelated routes use                              | The existing preferences store     | `stores/preferencesStore.ts`, `app/_components/PreferencesSubscriptions.tsx`                                                | –                                                             |
| A new global domain with unrelated consumers                        | A new store, only after approval   | –                                                                                                                           | Every narrower owner must be ruled out                        |

Do not add a domain action to every entity store for one consumer. Extend the scans store only for behavior that scans own, and do not put
domain data in the shared preferences table.

## Approval for a New Store

A task that asks for a new store is not that approval. Stop before you create it, and get explicit approval after you document:

1. its consumers in unrelated routes;
2. why the server, the URL, local state, Context, and each existing store do not fit;
3. what it persists, and who owns that data;
4. its hydration, reset, and logout behavior;
5. its public contract and tests.

Approval for a store does not cover a dependency, a storage schema, persistence across users, auth behavior, or an unclear product decision.

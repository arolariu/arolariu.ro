# Live Store Examples

Follow the chain from the store to its consumers and tests before you decide. Paths are relative to `sites/arolariu.ro/src/`.

| Need                                | Read                                                                                | Look for                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Generic records                     | `stores/createEntityStore.ts`, with `stores/invoicesStore.tsx`                      | A stable `id`, the shared actions, and what `partialize` keeps                                                |
| A consumer with loading and refresh | `app/domains/invoices/_hooks/invoice/useInvoices.tsx`                               | A `useShallow` selector, the hydration gate, and which data wins. Requests stay in the Hook, not in the store |
| A specialized lifecycle             | `stores/scansStore.tsx`, with `app/domains/invoices/view-scans/_hooks/useScans.tsx` | Actions and sync flags that the factory does not have                                                         |
| Preferences and browser effects     | `stores/preferencesStore.ts`, with `app/_components/PreferencesSubscriptions.tsx`   | Plain actions in the store, and browser work in the mounted component                                         |
| The storage adapter                 | `stores/storage/indexedDBStorage.ts` and its test                                   | Row-level writes in one transaction, and behavior without IndexedDB                                           |

## What to Test

Select what the change affects: defaults, each changed action and the fields it leaves alone, selection after an update or removal, reset in
memory and in storage, the stored fields, hydration with and without data, old and invalid data, and a consumer that shows loading, empty,
stale, and error states differently. [Persistence and rehydration](../references/persistence-and-rehydration.md#test-with-real-storage)
shows the setup.

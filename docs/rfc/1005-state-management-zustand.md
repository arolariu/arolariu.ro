# RFC 1005: State Management with Zustand

- **Status**: Implemented
- **Date**: 2025-12-25
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru-Razvan Olariu
- **Related Components**: `sites/arolariu.ro/src/stores/`, `sites/arolariu.ro/src/app/_components/PreferencesSubscriptions.tsx`
- **Related RFCs**: [RFC 1007](./1007-advanced-frontend-patterns.md)

## Summary

Zustand holds the client state that unrelated parts of the site share or that must survive a reload. Every store saves its data to
IndexedDB. Invoices and merchants share one entity-store factory. Scans and preferences have their own stores.

## Context

Several invoice pages work on the same invoices, merchants, and scans. A cached copy lets a page show data before the network answers. The
copy lives in the browser, so it can be older than the API's data, and it is not available during the server render or the first client
render.

## Decision

### Where state belongs

Use the first owner that fits:

1. The URL, when a visitor should be able to bookmark, share, or navigate to the state.
2. A value computed during render.
3. Local state, for one component.
4. Context, for one mounted subtree.
5. An existing store that already owns the data.
6. A new or extended store, when unrelated branches share the state or it must survive a reload.

A new store or a new persisted field changes data ownership and needs approval first. Server Components do not read stores. They pass
serializable data to a client island.

### Store rules

- Persist domain records and preferences only. Selection, sync flags, and `hasHydrated` stay in memory unless an approved change says
  otherwise.
- Store each domain record as one IndexedDB row.
- Expose `hasHydrated`, which stays `false` until the saved data is loaded.
- Use the entity-store factory for a plain list of records with an `id`. Write a specialized store when the actions do not fit it.

## Current store inventory

| Store                 | Implementation                | Persisted state                                                   | In-memory state                                                  |
| --------------------- | ----------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `useInvoicesStore`    | `createEntityStore<Invoice>`  | `entities` in the `invoices` table                                | `selectedEntities`, `hasHydrated`                                |
| `useMerchantsStore`   | `createEntityStore<Merchant>` | `entities` in the `merchants` table                               | `selectedEntities`, `hasHydrated`                                |
| `useScansStore`       | Specialized store             | `scans` in the `scans` table                                      | `selectedScans`, `isSyncing`, `lastSyncTimestamp`, `hasHydrated` |
| `usePreferencesStore` | Specialized key/value store   | preference fields under the `account-preferences` key in `shared` | `hasHydrated` and derived actions                                |

Invoice and merchant code reads `entities`, and scan code reads `scans`.

## Consequences

- Hydration is asynchronous. Before `hasHydrated` is `true`, an empty list means "not loaded yet", not "no data".
- Each write deletes the rows that are gone and saves every current row in one transaction, so the cost grows with the list.
- No store has a migration or a custom `merge`. A field you remove from the persisted shape leaves storage on the next write. An outdated
  property inside a cached record stays until fresh data replaces that record, so readers must tolerate it. `labelUtilities.ts`, for
  example, labels an unknown category ID as unclassified.
- The table names and the `account-preferences` key locate saved data. Changing one needs an approved data migration.

## Alternatives considered

- **One factory for every store.** Scans have actions for naming, blob URLs, archiving, use by an invoice, and sync that the generic
  contract does not express. Extending the factory for them needs its own analysis and approval; it is not a cleanup.
- **One serialized snapshot per store.** Preferences use it because they are one small object. Domain records are separate rows instead, so
  nothing has to be parsed from JSON.

## Working with it

### Entity-store factory

`createEntityStore` in `src/stores/createEntityStore.ts` takes any record with a stable `id`:

```typescript
export const useInvoicesStore = createEntityStore<Invoice>({
  tableName: "invoices",
  storeName: "InvoicesStore",
  persistName: "invoices-store",
});
```

It provides `entities`, `selectedEntities`, `hasHydrated`, and the actions to set, upsert, update, remove, find, select, and clear records.
Removing a record also deselects it, and replacing the list drops selected records that are gone.

### Read a store

Select only the fields you need. Use `useShallow` when the selector returns an object. Handle loading before empty:

```tsx
"use client";

const {entities, hasHydrated} = useInvoicesStore(
  useShallow((state) => ({
    entities: state.entities,
    hasHydrated: state.hasHydrated,
  })),
);

if (!hasHydrated) return <Loading />;
if (entities.length === 0) return <EmptyState />;
```

Keep the initial state safe for the server render, so the first client render matches the server output.

### IndexedDB adapter

`src/stores/storage/indexedDBStorage.ts` owns the Dexie database:

```text
zustand-store
├── shared      key/value snapshots; holds the preferences
├── invoices    key: id, index: merchantReference
├── merchants   key: id, index: parentCompanyId
└── scans       key: id, index: status
```

The entity adapters choose their table by `tableName` and ignore the `persist` name. The preferences adapter uses its `persist` name,
`account-preferences`, as the row key in `shared`.

### Preferences

`usePreferencesStore` owns the language, the theme preset, and the gradient colors. `PreferencesSubscriptions` applies them in the browser:
it writes the `locale` cookie, sends changes to other tabs through a `BroadcastChannel`, reloads the saved values when a tab becomes
visible, and sets the theme attribute and CSS variables on the document.

`theme` and `fontType` in this store are copies that only My Profile uses. `next-themes` applies the color mode and `FontContext` applies
the font, each from its own `localStorage` key.

Keep the visual state of a single page out of this store.

### DevTools

Development builds connect each store to the Redux DevTools under its own name. Production builds leave that wrapper out.

### Tests

Drive the real store through its public actions. When persistence or hydration is what you test, use the real adapter with `fake-indexeddb`:
a test that mocks `indexedDBStorage` proves neither. Cover the loading state and the empty state of the consumer.

## References

- `sites/arolariu.ro/src/stores/`
- [RFC 1003](./1003-internationalization-system.md): how the language preference reaches the server
- [Zustand](https://zustand.docs.pmnd.rs/) and [Dexie](https://dexie.org/)

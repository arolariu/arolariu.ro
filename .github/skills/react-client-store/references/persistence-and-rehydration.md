# Persistence and Rehydration

Use this when stored fields, hydration, selection, reset, or concurrent writes change.
[RFC 1005](../../../../docs/rfc/1005-state-management-zustand.md) owns the store inventory, the tables, the adapters, and the general rules.
Paths are relative to `sites/arolariu.ro/src/`.

## What to Store

- `partialize` is the storage contract. Decide separately whether a new field belongs in the state and whether it belongs there.
- Keep selection, loading, errors, sync flags, and `hasHydrated` in memory. A stored `hasHydrated` would skip loading on the next visit.
- Never store an `Error`, a function, a DOM node, a request, a signal, or an object that needs its class.
- Domain records are structured rows, and preferences are JSON. Check the adapter before you rely on a `Date`. A cached row can be older
  than the current parser.

## Hydration and Races

- A store starts with its defaults and `hasHydrated: false`. `onRehydrateStorage` sets the flag even when storage is empty.
- Treat "not hydrated" and "empty" as different states. `app/domains/invoices/_hooks/invoice/useInvoices.tsx` shows stored data first and
  then refreshes it.
- When IndexedDB is unavailable, the adapter logs and returns nothing. The interface must still reach a hydrated default instead of loading
  forever.
- Hydration, a request, server data, and another tab can finish in any order. Decide which one wins, and stop a late result from replacing
  newer data.
- Never read storage while a Server Component renders, or import an adapter there.

## Changing the Stored Shape

The Dexie schema version and the Zustand state version are separate. Migrating a table does not migrate the state inside it. No store sets
`version`, `migrate`, or `merge`, so choose a policy:

| Change                                       | Policy                                                  |
| -------------------------------------------- | ------------------------------------------------------- |
| An optional field with a safe default        | Validate the stored part and merge it with the defaults |
| A renamed or removed field, or a new meaning | A state version and a typed migration                   |
| Data that you can fetch again                | Clear the old data deliberately                         |
| Who owns the data                            | Stop and ask                                            |

Do not spread an unknown stored object over the current state. Parse the stored part, reject invalid records, and keep the current actions
and in-memory defaults. Test the old supported shape and an invalid one.

## Identity and Selection

- Compare records by `id`, never by index or label. Cover a duplicate ID, a missing ID, and a partial update.
- In `stores/createEntityStore.ts`, `setEntities`, `updateEntity`, and `removeEntity` keep the selection consistent. `upsertEntity` does
  not: a selected copy keeps its old values.

## Reset, Logout, and Accounts

- Clearing memory and clearing storage are separate operations, and each needs its own test. `persist.clearStorage()` returns nothing that
  you can await.
- Decide whether `hasHydrated` stays `true` after a reset. Setting it to `false` shows a loading state with nothing to load.
- Before you store anything that belongs to a user, design logout and account switching: which caches are cleared, which preferences stay,
  and what happens to writes in progress and to other tabs. One user's records must never appear for the next. This is security-sensitive,
  so stop and ask.

## Selectors

- Select a scalar or an action directly, and use `useShallow` for an object.
- A selector that creates a new array or object on every call can loop. Select the source and derive the list in the component.
- Do not subscribe to a whole store for a few fields.

## Other Tabs

Only preferences are shared between tabs. `app/_components/PreferencesSubscriptions.tsx` sends them, suppresses echoes, reloads on
visibility, and cleans up. Do not assume the same for records: that needs a conflict rule and approval. A transaction in IndexedDB does not
settle a conflict between tabs.

## Test with Real Storage

The website setup installs a fake IndexedDB, so the store and the adapter can both be real. The existing store suites replace the adapter;
do not copy that. Await the adapter itself instead of sleeping:

```ts
const {name, storage} = useExampleStore.persist.getOptions();
if (!name || !storage) throw new Error("The store has no configured storage.");

it("restores only the stored fields", async () => {
  await storage.setItem(name, {state: {entities: [stored]}, version: 0});
  await useExampleStore.persist.rehydrate();

  expect(useExampleStore.getState().entities).toEqual([stored]);
  expect(useExampleStore.getState().hasHydrated).toBe(true);
});
```

- Every action and `setState` call also writes to storage. Do not call one between seeding storage and `rehydrate()`, and do not use one to
  simulate a reset of memory alone.
- To prove a write, read it back with `storage.getItem(name)`.
- Between tests, use the store's own reset action, then await `storage.removeItem(name)`. Restore timers, channels, and listeners too.

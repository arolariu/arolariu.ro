# Hook Ownership and Lifecycle Decisions

Use this before you implement a custom Hook, and again before you select its tests.

## Ownership

| Signal                                                        | Owner                                                                |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| It knows one route's reducer, action, or types                | The route's `_hooks/`                                                |
| Unrelated website routes use it, with website-wide types only | `sites/arolariu.ro/src/hooks/`                                       |
| One component needs it                                        | That component, unless extraction gives you a lifecycle you can test |
| It coordinates unrelated branches or survives navigation      | Look at state ownership again; do not hide a store in a Hook         |

The consumers decide the location, not a generic name. Moving a route Hook to `src/hooks/` widens its contract, so read every consumer
first.

## Render, State, Callback, or Effect

| Need                                              | Choice                                                                 |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| Filter, clamp, sort, or combine current inputs    | Derive during render; memoize only for a structural or measured reason |
| Remember a choice that may differ from the inputs | Local state or a reducer                                               |
| Work that a consumer asks for                     | A returned command                                                     |
| Synchronize with a browser or external system     | An effect with cleanup                                                 |
| A stable callback that reads the latest value     | A ref that a narrow effect refreshes                                   |

Do not copy props into state to synchronize them. Document what resets when an input changes.

## Latest-Value Ref

Use one only when both are true:

1. the callback or cleanup must keep its identity for a consumer or a registration; and
2. it must read the newest value later, without registering again.

Refresh the ref in an effect keyed to the value. Do not use it to hide a missing dependency or to skip a render that the UI needs.

## Cleanup and Async Work

| Resource                            | Decide                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| Timer or animation frame            | Cancel on replacement and unmount, and whether queued work is dropped or flushed |
| Listener, observer, or subscription | Remove the exact registered instance                                             |
| Object URL                          | Revoke it once, only when owned, after its last consumer                         |
| Request                             | Which call is current, who cancels it, and what a stale result does              |

Aborting is not enough, because later code or a `finally` can still commit. Check a token, a sequence number, or the owned signal before
every state change. Aborts from cleanup or a newer call are expected; report only unexpected failures.

## Contract

State the required and default inputs, whether their identity matters, which callbacks are stable and why, what a rerender resets, the
loading, success, empty, error, and canceled states, and who cleans up. Prefer a named command over a raw setter.

## Tests

Use `renderHook`, `act`, `rerender`, and `unmount`, and select what the contract owns:

- initial values and commands, and boundary inputs such as an empty list or a clamped page;
- what a rerender keeps, resets, or derives again;
- a stable callback that still reads current data;
- delayed or coalesced work, and pending work after unmount;
- one registration for each dependency change, and release of the exact resource;
- success and failure, and a stale result that cannot overwrite the winner;
- quiet cancellation, with no state change after unmount;
- two instances that share nothing.

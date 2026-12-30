# TypeScript, React, Svelte, and Node Review

Use this once the changed code is known to run as TypeScript, React, Svelte, a browser worker, or Node. Read the nearest project guide and
the matching instructions.

## Flag: Trust and Contracts

- HTTP, provider, or stored data that reaches domain state through a cast or a partial fallback instead of the real parser.
- A Server Action without input validation, server-derived identity, authorization, shared error mapping, or a stable result. The
  [RPC boundary decisions](../../react-server-action/references/rpc-boundary-decisions.md) own these rules.
- A changed package export, required default export, or discriminated type that a consumer or framework relies on.
- `server-only` code, secrets, provider clients, request objects, or non-serializable props in the client graph.

## Flag: React

Review directives and the transitive import graph, not filenames.

- A Server Component moved to the client that exposes server code or ships much more JavaScript.
- A component without a directive that a client imports but that is not client-safe.
- Cleanup that lets stale or post-unmount work commit, or Strict Mode replay that duplicates listeners, timers, workers, or requests.
- Hydration that treats the server output or the first client render as settled state.
- A stable callback that loses the latest payload, or a latest-value fix that loses the stable identity.
- A new global or persisted owner that changes behavior or leaks stale data.
- A material regression of role, name, keyboard, focus, disabled behavior, or announcements.

## Flag: Svelte and Standalone Sites

- Browser work while a module loads, which breaks server rendering or test collection.
- A changed rune dependency, singleton lifetime, or global listener owner.
- A dependency on the website or the component library.
- Timer, animation-frame, or observer cleanup, or reduced motion, that changed without deterministic evidence.

## Flag: Workers and Tooling

- Input or results that are not structured-cloneable.
- A changed worker export shape, module URL, working directory, configuration lookup, step order, or cancellation.
- Command or path construction that allows injection or leaves the repository.
- Unbounded loops, queues, output, or repeated process and network work on a reachable path.

## Accept as Proof

The test must run the repository code that owns the behavior. The
[mock-boundary catalog](../../code-unit-test/references/mock-boundary-catalog.md) lists what a double may replace. Look for changed
branches, negative outcomes, cleanup, and the public shape, not private details.

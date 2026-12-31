# `@/workers` — Web Worker foundation

This module is the shared substrate for off-main-thread work in `sites/arolariu.ro`. All workers in this codebase use the `createWorkerHost`
factory from `@/workers`.

> **Background:** [Comlink](https://github.com/GoogleChromeLabs/comlink) carries the calls. For an overview of the contract this module
> exposes, read the rest of this README — it covers the public API, lifecycle, errors, and known limitations.

The only consumer today is the developer playground (see [Playground](#playground)).

## Quick start

A new feature called `feature-X` that needs a Web Worker:

```
src/app/domains/<feature-area>/_workers/
├── feature-x.api.ts            ← shared TypeScript types (no runtime code)
├── feature-x.implementation.ts ← the testable logic
├── feature-x.worker.ts         ← 3-line entry; not unit-tested
└── useFeatureXWorker.ts        ← thin React hook (via createWorkerHook)
```

```typescript
// feature-x.api.ts
export type FeatureXApi = {doThing: (input: string) => Promise<number>};

// feature-x.implementation.ts
export function createFeatureXImplementation(): FeatureXApi {
  return {doThing: async (input) => input.length};
}

// feature-x.worker.ts
import {expose} from "@/workers/runtime";
import {createFeatureXImplementation} from "./feature-x.implementation";
expose(createFeatureXImplementation());
```

`useFeatureXWorker.ts` (the directive must be the file's first statement):

```typescript
"use client";

import {createWorkerHook} from "@/workers/react";
import type {FeatureXApi} from "./feature-x.api";

export const useFeatureXWorker = createWorkerHook<FeatureXApi>({
  name: "feature-x",
  load: () => new Worker(new URL("./feature-x.worker.ts", import.meta.url), {type: "module"}),
});
```

```tsx
// inside the React tree
const {api, state, capabilities} = useFeatureXWorker();

// inside an event handler or effect
const result = await api.doThing("hello");
```

## Rules

1. **Construct workers only inside the `load` callback you pass to `createWorkerHost` or `createWorkerHook`.** No `new Worker(...)` anywhere
   else — the foundation owns lifecycle, error handling, and teardown for every worker. Elsewhere, hold a `WorkerHost<T>` and use its proxy.

2. **Worker entry files end in `.worker.ts`.** It's a grep-able convention; no build configuration depends on it.

3. **`new URL(literal, import.meta.url)` must use a literal, not a variable,** so the bundler can resolve the worker entry statically. It
   emits a separate chunk per literal worker entry.

4. **Don't unit-test through the worker.** Test the api implementation (`*.implementation.ts`) directly. The `*.worker.ts` entry is treated
   like a Next.js page file: trivial entry, not unit-tested.

5. **`AbortSignal` is always the last argument** to a method that supports cancellation. The host detects it and rejects the consumer's
   promise — both when the signal is already aborted at call time AND when it aborts mid-flight. The signal is **not forwarded to the
   worker**; in-worker handlers run to completion. This is a documented limitation; see "Known limitations" below.

6. **Use `transferable(value, transfers)` for transferable objects.** Do NOT import `transfer` from `comlink` directly — the foundation owns
   the wire-protocol layering.

## Lifecycle

```
idle → starting → ready ⇄ starting (lazy reboot after an idle teardown)
                  ↓
                 dead → (call restart()) → starting → ready
                  ↓
                disposed (terminal)
```

After `state === "dead"`, you must call `host.restart()` to recover. Disposed hosts are unrecoverable; construct a new host.

Default idle timeout: 5 minutes. Override with `idleTimeoutMs`. When it fires, the host tears the worker down but `state` stays `ready`; the
next call boots a new worker, so subscribers see `starting` and `ready` again. Set `idleTimeoutMs` to `0` or `Infinity` to disable this.

`host.warmUp()` boots the worker before the first call. `host.dispose()` works from every state and is final.

## Errors

- `WorkerError` — your handler threw. Has `.cause` and `.method`.
- `WorkerCrashError` — worker terminated unexpectedly, did not boot in time, or was restarted during the call. Has `.inFlightMethods`.
- `WorkerTimeoutError` — per-call timeout fired. Has `.method` and `.elapsedMs`.
- `WorkerDeadError` — call attempted on dead/disposed host.
- `WorkerMessageError` — a message failed structured-clone deserialization (`messageerror`); the host goes `dead`. Has `.detail`.
- `WorkerNotAvailableError` — SSR or `globalThis.Worker` missing.

### Why we wrap handler errors in a `__workerError` envelope

The worker side of the foundation deliberately throws a plain `{__workerError: true, name, message, stack}` object instead of re-throwing
the original `Error`. The envelope carries no extra data: Comlink's default `throwTransferHandler`
([`comlink/src/comlink.ts`](https://github.com/GoogleChromeLabs/comlink)) already round-trips `name`, `message`, and `stack`, and anything
else on the thrown `Error` (subclass identity, `cause`, additional fields) is dropped either way.

What the envelope adds is the marker. The host's proxy converts only values with `__workerError: true` into a `WorkerError`, whose `.cause`
holds the envelope; every other rejection passes through unchanged. **Don't "simplify" this back to a real Error throw** — callers could no
longer tell a handler failure from a transport failure.

## Per-call timeout

Every proxy method call runs against a `defaultCallTimeoutMs` budget (default **30 seconds**). When the budget fires, the consumer's promise
rejects with `WorkerTimeoutError(method, elapsedMs)`. Configure per-host:

```typescript
createWorkerHost({
  name: "feature-x",
  load: () => new Worker(/* ... */),
  defaultCallTimeoutMs: 5_000, // 5s
});
```

Set to `0` or `Infinity` (or any non-finite value) to disable.

The timer starts **after** the boot handshake completes, so boot latency is not charged to the consumer's budget. Boot has its own 10-second
budget that surfaces as `WorkerCrashError` when exceeded.

> **NOTE:** The timeout rejects the consumer's promise but does **not** cancel the worker-side handler — Comlink has no cancellation
> protocol. A hung handler keeps occupying the worker until `restart()`, `dispose()`, or the idle teardown.

## Capabilities

`host.capabilities` is a snapshot taken at host construction:

```typescript
{
  crossOriginIsolated: boolean; // SAB available?
  hardwareConcurrency?: number; // CPU cores
  deviceMemory?: number;         // GB, Chromium-only
  hasWebGpu: boolean;            // navigator.gpu present?
}
```

Workers receive the same shape via the bootstrap message and can read it via `getBootstrapCapabilities()` from `@/workers/runtime`.

## Lifecycle hooks

`host.subscribe(listener)` reports state changes and `host.subscribeToEvents(listener)` reports worker events. Both return an `unsubscribe`
function. The `onEvent` host option also receives every worker event.

> **MUST contract:** Consumers MUST call `unsubscribe` before the subscribing scope unmounts. Subscriber callbacks hold strong references to
> their captured closures; failing to unsubscribe leaks the closure and any DOM nodes it captured.

In React, the canonical pattern is:

```tsx
useEffect(() => {
  const unsubscribe = host.subscribe(setState);
  return unsubscribe;
}, [host]);
```

## React layer

Three building blocks live in `@/workers/react`:

- **`useWorker(factory)`** — the primitive. Strict-Mode-safe (re-creates a fresh host across React 19's mount/unmount/remount cycle).
  Returns the host; `host.state` is reactive via `useSyncExternalStore`.
- **`createWorkerHook(options)`** — a factory that turns host options into a feature-specific hook (`useFooWorker`). Use this instead of
  calling `useWorker` with an inline factory at every consumer. **MUST** be called at module scope — calling inside a component body would
  produce a fresh hook function on every render and violate the Rules of Hooks.
- **`useWorkerEvent(host, listener)`** — subscribe to the worker's side-channel `WorkerEvent` stream. The listener identity is captured via
  a ref so the underlying subscription is not re-created on each render.

The `@/workers` barrel imports `client-only`, so a Server Component that imports it fails the Next.js build with a clear message rather than
at runtime. `@/workers/react` carries `"use client"`: a Server Component that imports it receives client references, not a build error.

## Playground

A live developer playground is available under a local `next dev`:

```
https://localhost:3000/playground/workers/
```

It exercises calls, aborts, timeouts, handler errors, crashes, and restarts, and is the canonical worked example. The route gate also admits
`SITE_ENV=DEV`/`STAGING`, but deployments set `DEVELOPMENT` or `PRODUCTION`, so every deployed build returns a **404**. The playground
worker chunk itself is still emitted by the bundler, but it's tiny and only loaded by the gated route.

## Known limitations

- **Per-call timeout cancels the consumer, not the worker.** `WorkerTimeoutError` rejects the proxy promise; the worker-side handler
  continues to run because Comlink has no cancellation protocol. Use `host.restart()` to reclaim a hung worker.

- **Worker-side `AbortSignal` propagation is parent-side-only in v1.** The parent rejects the consumer's promise when the signal aborts
  (synchronously if pre-aborted, asynchronously if mid-flight). The worker handler never receives the signal, so it runs to completion. To
  stop in-worker work, the worker must use its own internal cancellation mechanism (e.g., a worker-scope flag updated via a separate RPC).

- **No worker-side OpenTelemetry SDK.** Workers emit structured events via `emitEvent`; the parent forwards them to `console.*`. W3C trace
  propagation is not implemented.

- **`Error.cause` does not survive the worker boundary.** The `__workerError` envelope round-trips `name`, `message`, and `stack` but does
  not include `cause`. If your handler needs to communicate structured failure context, return a `Result<T, E>`-style discriminated union
  from the API method instead of throwing.

- **Comlink's `AsyncIterable` proxying is not officially documented.** Treat any cross-port iterable as accidental and prefer the dedicated
  `eventPort`, through `emitEvent`, for streaming worker → parent updates.

- **`unhandledrejection` inside a worker is bridged.** Rejections from forgotten `await`s in handlers reach the parent over the side channel
  as error-level `[worker:<name>] Unhandled rejection in worker` console entries (reason in `attrs.reason`). The host stays alive.

- **`messageerror` on the `Worker` is treated as a crash.** The host goes `dead` and rejects in-flight calls with `WorkerMessageError`. RPC
  traffic uses its own `MessagePort`, which has no `messageerror` listener, so non-cloneable values do not take this path: a non-cloneable
  argument rejects the call with a `DataCloneError`, and a non-cloneable return value rejects it with Comlink's
  `TypeError: Unserializable return value`.

## Testing

Foundation unit tests use an in-memory `MockWorker` (`createMockWorker` in `host/mockWorker.ts`) that runs the worker runtime synchronously
inside the test process. **MockWorker has known fidelity gaps** vs. a real `Worker`:

- **Realm isolation:** handlers run in the host realm, so host globals such as `window` are visible to them.
- **`messageerror` event:** fires only when a test calls `simulateMessageError()`.
- **Boot latency:** synchronous, unlike a real worker.
- **Parallel `terminate()`:** synchronous; real `terminate()` is an async task per WHATWG HTML §10.2.4.
- **Off-thread execution:** runs on the main thread, so racy worker code may pass MockWorker tests and fail in production.

There is currently no end-to-end coverage for these gaps; exercise them manually in the playground (`/playground/workers/`).

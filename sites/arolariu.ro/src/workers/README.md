# Web Worker foundation (`@/workers`)

Run work off the main thread through one typed host. The host starts a worker when it is first needed, turns failures into typed errors,
stops an idle worker, and can replace a crashed one. [Comlink](https://github.com/GoogleChromeLabs/comlink) carries the calls.

The only user today is the [playground](#playground).

## Add a worker

Put the files next to the feature that uses them:

```text
src/app/domains/<area>/_workers/
├── feature-x.api.ts              # types only
├── feature-x.implementation.ts   # the logic, unit-tested directly
├── feature-x.worker.ts           # the entry, not unit-tested
└── useFeatureXWorker.ts          # the React Hook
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

`useFeatureXWorker.ts`, where the directive must come first:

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
// in a component
const {api, state} = useFeatureXWorker();

// in an event handler or effect
const length = await api.doThing("hello");
```

## Rules

1. Create a worker only inside the `load` callback of `createWorkerHost` or `createWorkerHook`. The host owns its whole life.
2. Pass a literal path to `new URL("./x.worker.ts", import.meta.url)`, so that the bundler can find the file.
3. End the entry file in `.worker.ts`. The build does not need it, but it makes workers easy to find.
4. Test `*.implementation.ts`, not the entry.
5. Pass an `AbortSignal` as the last argument of a method that can be cancelled. It rejects the promise of the caller and never reaches the
   worker.
6. Move large buffers with `transferable(value, transfers)`. Do not import `transfer` from Comlink.

## Host

`createWorkerHost<TApi>(options)` takes these options:

| Option                 | Default    | Purpose                                                                                                                        |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `name`                 | required   | Labels the worker in logs                                                                                                      |
| `load`                 | required   | Creates the `Worker`. The host calls it each time it has to start one                                                          |
| `defaultCallTimeoutMs` | 30 seconds | Rejects a slow call. The start of the worker does not count; it has its own limit of 10 seconds. `0` or `Infinity` disables it |
| `idleTimeoutMs`        | 5 minutes  | Stops a worker that has nothing to do. `0` or `Infinity` disables it                                                           |
| `onEvent`              | none       | Receives every event that the worker sends                                                                                     |

It returns a host with these members:

| Member                           | Purpose                                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`                            | Typed proxy for the worker's methods. The first call starts the worker                                                                                         |
| `state`                          | `idle`, `starting`, `ready`, `dead`, or `disposed`                                                                                                             |
| `capabilities`                   | Cross-origin isolation, CPU cores, memory, and WebGPU support, read when the host is created. The worker reads the same data with `getBootstrapCapabilities()` |
| `subscribe`, `subscribeToEvents` | Report state changes and worker events. Call the function they return when you are done, or the listener and everything it refers to stay in memory            |
| `warmUp()`                       | Starts the worker before the first call                                                                                                                        |
| `restart()`                      | Replaces the worker                                                                                                                                            |
| `dispose()`                      | Stops the worker for good                                                                                                                                      |

## Lifecycle

```text
idle -> starting -> ready -> dead -> restart() -> starting -> ready
                      |
                      └-- idle timeout; the next call starts a new worker

any state -> disposed (final)
```

- A crash makes the host `dead`. It rejects every call until you call `restart()`.
- After the idle timeout the state stays `ready`. The next call starts a new worker, so subscribers see `starting` and `ready` again.
- Calls that are running during a crash or a restart reject with `WorkerCrashError`.

## Errors

| Error                     | Meaning                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `WorkerError`             | The handler threw. `.cause` holds the name, message, and stack; `.method` names the call    |
| `WorkerCrashError`        | The worker died or did not start in time. `.inFlightMethods` lists the lost calls           |
| `WorkerTimeoutError`      | The call took too long. See `.method` and `.elapsedMs`                                      |
| `WorkerMessageError`      | The browser could not read a message from the worker, and the host is `dead`. See `.detail` |
| `WorkerDeadError`         | The host is `dead` or `disposed`                                                            |
| `WorkerNotAvailableError` | There is no `Worker`, for example during server rendering                                   |

A handler error travels as a plain object with `__workerError: true`, not as an `Error`. Comlink carries the name, message, and stack either
way. The marker is what matters: it lets the host tell a failed handler from a failed connection, which it passes on unchanged. Do not
replace it with a plain `throw`.

## React

Import these from `@/workers/react`:

- `createWorkerHook(options)` builds a Hook for one worker. Call it at module level. Inside a component it would create a new Hook on every
  render.
- `useWorker(factory)` is the Hook underneath. It re-renders on state changes, disposes the host on unmount, and creates a new one when
  Strict Mode mounts the component again.
- `useWorkerEvent(host, listener)` listens to worker events and always calls the latest listener.

A Server Component that imports `@/workers` fails the build. `@/workers/react` is a client module, so a Server Component gets client
references from it instead of an error.

## Playground

`https://localhost:3000/playground/workers/` is the worked example. It covers calls, aborts, timeouts, handler errors, crashes, and
restarts. It works only under a local `next dev`; deployed builds answer `404`.

## Known limitations

- **Nothing stops a running handler.** Comlink cannot cancel a call. A timeout or an aborted signal rejects the promise of the caller, and
  the handler runs to its end. To stop work, call `restart()` or give the worker its own cancel method.
- **An error keeps only its name, message, and stack.** `cause`, custom fields, and the class are lost. Return a result object when the
  caller needs more.
- **Values must be cloneable.** An argument that cannot be cloned rejects the call with a `DataCloneError`. A return value that cannot be
  cloned rejects it with `TypeError: Unserializable return value`. The host stays alive in both cases.
- **Do not send async iterables.** Comlink does not document support for them. Send a stream of updates with `emitEvent`.
- **Telemetry stays in the console.** The host prints worker events with `console.*`. There is no OpenTelemetry SDK in the worker, and
  traces stop at its border. An unhandled rejection inside the worker is printed the same way and does not stop the host.

## Tests

The tests of this folder use `createMockWorker`, which runs the worker code inside the test process. It differs from a real worker:

- Handlers run on the main thread and can see globals such as `window`.
- Starting and `terminate()` are synchronous.
- `messageerror` fires only when a test calls `simulateMessageError()`.

No automated test covers these differences, so check them in the playground.

# RFC 1007: Advanced Frontend Patterns

- **Status**: Implemented
- **Date**: 2026-01-15
- **Last Updated**: 2026-12-30
- **Authors**: arolariu
- **Related Components**: `sites/arolariu.ro/src/app/`, `sites/arolariu.ro/src/lib/utils.server.ts`,
  `sites/arolariu.ro/src/app/domains/invoices/_contexts/`
- **Related RFCs**: [RFC 1001](./1001-opentelemetry-observability-system.md), [RFC 1005](./1005-state-management-zustand.md)

## Summary

Pages render on the server and hand small interactive parts to the browser. Server Actions return one typed result. The invoice pages open
their dialogs through one context, which loads each dialog on demand.

## Context

Three problems repeat across the site. A page that becomes a Client Component for one button ships all of its code to the browser. Every API
call can time out, be refused, or return data the site does not expect. The same invoice dialogs open from tables, cards, and headers.

## Decision

### 1. Server-first pages

```text
page.tsx, layout.tsx       reads data, decides access, builds metadata
  └── island.tsx           the smallest interactive part
        └── _components/   pieces that only this route uses
```

- Keep pages and layouts on the server. Add `"use client"` only to the module that needs Hooks, events, browser APIs, Context, or a store.
- Pass the smallest serializable data to the island: IDs, flags, and plain records. Class instances, ordinary functions, and secrets stay on
  the server.

### 2. One result type for Server Actions

An action that calls the API returns `ServerActionResult<T>` from `src/lib/utils.server.ts`:

```typescript
type ServerActionFailure = Readonly<{
  success: false;
  data?: never;
  error: {code: ServerActionErrorCode; message: string; status?: number};
}>;

export type ServerActionResult<T> = Promise<Readonly<{success: true; data: T; error?: never}> | ServerActionFailure>;
```

Callers check `success` before they read `data` or `error`. The helpers in the same file choose the error code:

| Failure                                         | Helper                                         | Code                   |
| ----------------------------------------------- | ---------------------------------------------- | ---------------------- |
| The API answers with an error status            | `createHttpErrorResult(status, publicMessage)` | Mapped from the status |
| A successful answer does not match the contract | `createErrorResult(error, publicMessage)`      | `SERVER_ERROR`         |
| The request times out                           | `createErrorResult(error)`                     | `TIMEOUT_ERROR`        |
| Any other `Error`, such as an invalid ID        | `createErrorResult(error)`                     | `NETWORK_ERROR`        |
| Anything else that is thrown                    | `createErrorResult(error)`                     | `UNKNOWN_ERROR`        |

- `401` and `403` map to `AUTH_ERROR`, `404` to `NOT_FOUND`, `400` and `422` to `VALIDATION_ERROR`, and `5xx` to `SERVER_ERROR`. The result
  keeps the original status.
- A contract mismatch is not a `VALIDATION_ERROR`: the API and the site disagree, and the visitor did nothing wrong.
- The action writes the message that the browser shows. Backend text goes to the log only. `createErrorResult` returns the message of the
  error it receives, so throw only text that a visitor may read.

### 3. Server Actions are public endpoints

Any browser can call a `"use server"` export. So every action must:

1. validate its input;
2. take the identity from Clerk on the server, never from an argument;
3. check that this user may do this to this resource;
4. call the API through the shared transport and parse the answer;
5. return the typed result.

Code that only the server calls belongs in a module that imports `"server-only"` and has no `"use server"` directive. The folder does not
decide this: `src/lib/actions/` holds both kinds.

### 4. One lazy dialog at a time

`DialogContext.tsx` keeps at most one open dialog, and a type map links each dialog name to its payload. `DialogContainer.tsx` loads the
matching component on demand and mounts only that one, so a dialog always reads its own payload.

- Opening a dialog while another one is open does nothing. Changing that is a UX decision.
- The payload argument is optional in the type. Guard the trigger when the dialog needs data.

## Consequences

- Less code reaches the browser. In return, every handoff needs explicit, serializable props.
- Callers treat every failure the same way, as long as each action keeps the shared shape.
- `fetchWithTimeout` replaces a caller's `signal` with its own timeout, so a caller cannot cancel a request.
- `useDialog` and `useDialogs` read both the state and the actions context, so their components render again whenever a dialog opens or
  closes. The actions context never changes, which leaves room for a Hook that skips those renders.

## Working with it

### Call the API

Use `fetchWithTimeout` instead of `fetch`. It prefixes relative paths with the configured API URL, aborts after a timeout, adds the trace
headers, and always sends `cache: "no-store"`. A successful body is `unknown` until a parser in `src/types/invoices/transport.ts` accepts
it.

### Open or add a dialog

- `useDialog(type, mode, payload)` binds a component to one dialog. `useDialogs()` suits callers that learn the payload on click, such as
  table rows.
- `open` keeps its identity, and a ref holds the latest payload. Without the ref, `open` could send old data. With the payload as a
  dependency, `open` would change and restart the effects that use it.
- To add a dialog, extend `DialogType` and `DialogPayloads`, then add the dynamic import and the `case` in `DialogContainer`.

### Tests

- **Actions**: replace only HTTP, Clerk, or the provider SDK. Assert the exact request and result, and cover a malformed success answer. The
  [test guide](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/tests/README.md) shows the setup.
- **Dialogs**: render the real provider. Render again with a new payload and check that the same `open` sends it.

## References

Under `sites/arolariu.ro/src/`:

- `lib/utils.server.ts` holds the result type, the error helpers, and the transport.
- `types/invoices/transport.ts` holds the response parsers.
- `app/domains/invoices/_contexts/` holds the dialog context and container.
- `app/domains/invoices/page.tsx` and `island.tsx` show the page and island split.

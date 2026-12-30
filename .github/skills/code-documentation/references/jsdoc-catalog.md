# JSDoc/TSDoc Catalog

[RFC 1002](../../../../docs/rfc/1002-comprehensive-jsdoc-documentation-standard.md) owns what to document, which tags to use, how to write
them, and how to check the result. This file adds only what helps you apply it here.

## Verify Before You Write

- Take the runtime context from directives, imports, and consumers, not from a neighboring comment.
- Follow an error from the throw to the caller. Document what the caller sees, not a cause that is caught or translated on the way.
- Most Server Actions return a result instead of throwing. Document each public branch of that result.
- For a hook, document loading, error, and empty states, and what happens to a stale response, when they are part of the returned contract.
- Mention timeouts, aborts, retries, caching, memoization, accessibility, authentication, or telemetry only when this code implements them.
- If a realistic example needs a lot of setup, link a live consumer instead.

## Good Siblings

- `sites/arolariu.ro/src/lib/utils.generic.ts`: file header, constants, assertions, errors, and examples.
- `sites/arolariu.ro/src/contexts/FontContext.tsx`: client boundary, provider, browser storage, cleanup, and a hook that throws.
- `scripts/commands/docs/assemble.ts`: Node orchestration, with failures and platform behavior.

## When TypeDoc Fails

An unresolved symbol, an invalid tag, or a missing page may come from the comment, the TypeDoc configuration, or an intended exclusion. Fix
the comment when it is wrong. Changing a public type, the configuration, or an exclusion is an implementation change: stop and report it.

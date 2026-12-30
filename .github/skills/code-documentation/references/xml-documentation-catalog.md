# XML Documentation Catalog

[RFC 2004](../../../../docs/rfc/2004-comprehensive-xml-documentation-standard.md) owns what needs a comment, which tags to use, and how to
verify it. This file adds only what helps you apply it here.

## Verify Before You Write

- Follow each failure through the live TryCatch path and document the exact outer exception of this layer. The
  [exception catalog](../../backend-vertical-slice/references/exception-telemetry-catalog.md) shows what each layer throws and keeps.
- Document `OperationCanceledException` when cancellation reaches the caller. Service methods that accept a token normally let it through.
- For `Task<T>`, describe `T`. For `Task`, say what is finished when it completes.
- The text, the attributes, and the C# type must agree on null. Do not claim null for a non-nullable result because an older comment did.
- Do not present `.ConfigureAwait(false)`, logging, or an Activity as a guarantee.
- Examples must fit the current signature, nullability, cancellation, and disposal. Never use secrets, real identifiers, or provider
  payloads.

## Good Siblings

- `sites/api.arolariu.ro/src/Common/Telemetry/Tracing/ActivityExtensions.cs`: structured remarks, an example, and nullable results.
- `sites/api.arolariu.ro/src/Common/Http/RequestCancellation.cs`: ownership, null handling, and both failures.
- For a service, read the interface, the implementation, and its `*.Exceptions.cs` together. If a comment omits an exception that can
  escape, treat it as a gap in the comment, not as proof that the exception is impossible.

## When Generation Fails

- CS1591 names a public member without a comment. Add a useful one, or an accurate `<inheritdoc/>`. Do not suppress it or change visibility.
- For missing or empty output, first find out whether the compile or the DefaultDocumentation step failed. A change to project discovery,
  the generator, or its configuration is an implementation change: stop and report it.

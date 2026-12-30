# RFC 2004: Comprehensive XML Documentation Standard

- **Status**: Implemented
- **Date**: 2025-01-26
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru Olariu
- **Related Components**: `sites/api.arolariu.ro/src`, `sites/api.arolariu.ro/tests`, `sites/api.arolariu.ro/Directory.Build.props`
- **Related RFCs**: [RFC 1002](./1002-comprehensive-jsdoc-documentation-standard.md) (TypeScript comments),
  [RFC 2001](./2001-domain-driven-design-architecture.md) (bounded contexts), [RFC 2003](./2003-the-standard-implementation.md) (service
  layers)

## Summary

Every public C# type and member has an XML comment that states its contract. The compiler enforces this: a missing comment fails the build.
The same comments feed IntelliSense, the Swagger document, and the .NET reference on [docs.arolariu.ro](https://docs.arolariu.ro).

A comment tells the caller what the signature cannot: valid input, null behavior, side effects, failures, and the reason for an unusual
design.

## Context

A signature does not say what happens with an empty identifier, who disposes a returned object, or which exception means "try again later".
Written guides that live away from the code answer such questions once and then go stale. New contributors also need to know which layer a
type belongs to before they change it.

## Decision

### What needs a comment

| Code                                                | Comment                                                                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Public and protected types and members              | Always, including in the test projects                                             |
| Implementations of a documented interface member    | `<inheritdoc/>`, plus `<remarks>` for behavior that the interface does not promise |
| Internal types and members in shared infrastructure | Recommended                                                                        |
| Private members                                     | Only for an algorithm that is hard to follow                                       |
| Generated code                                      | Never                                                                              |

`Directory.Build.props` turns on `GenerateDocumentationFile` and `TreatWarningsAsErrors` for every API project. CS1591, the warning for a
missing comment, is not suppressed. Do not suppress it.

### Tags

| Tag                       | Use it for                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `<summary>`               | One sentence: what the type is, or what the member does. No implementation details.           |
| `<param>`, `<typeparam>`  | The role of the argument, its valid values, and what null or a default means                  |
| `<returns>`               | The meaning of the result, including null, an empty collection, and who owns it               |
| `<exception>`             | Each exception that a caller can receive, with the condition that causes it                   |
| `<value>`                 | The meaning of a property when the name is not enough                                         |
| `<remarks>` with `<para>` | Layer role, side effects, idempotency, mutability, thread safety, and the reason for a design |
| `<example>` with `<code>` | A call that is not obvious from the signature                                                 |
| `<see>`, `<seealso>`      | A related type or member                                                                      |

- Describe the contract, not the steps inside. Provider and SDK details belong in `<remarks>`, if anywhere.
- Use `<c>`, `<paramref>`, and `<see langword="null"/>` instead of plain text for code.
- Start each topic in `<remarks>` with a bold label, such as `<b>Thread-safety:</b>`, so that readers can scan it.
- State current behavior.

### Layer role

Name the layer first in the `<remarks>` of a service or Broker contract, and say what it must not do:

```csharp
/// <para><b>Layer Role (The Standard):</b> A foundation service encapsulates direct interaction with persistence concerns (through brokers) plus
/// essential domain validations. It MUST NOT coordinate multi-aggregate workflows or invoke other foundation services (that is the orchestration layer's responsibility).</para>
```

This comes from `IInvoiceStorageFoundationService`. [RFC 2003](./2003-the-standard-implementation.md#what-each-layer-owns) owns the layer
rules, so keep the comment short.

### Where comments are published

**Swagger.** `SwaggerConfigurationService` loads the XML files of Common, Core, Core.Auth, and Invoices. `<summary>` becomes the summary of
an operation, `<remarks>` its description, and `<param>` the description of a parameter. `<returns>` is not used. The text for each status
code comes from the `[SwaggerResponse]` attributes in `InvoiceEndpoints.Metadata.cs`.

**Documentation site.** `scripts/commands/docs/assemble.ts` builds the API and runs the DefaultDocumentation tool from
`.config/dotnet-tools.json`. It turns each XML file into Markdown for the documentation site. Do not edit the generated Markdown.

## Consequences

- IntelliSense, Swagger, and the documentation site agree, because they share one source.
- A new public member costs a comment before it compiles.
- The compiler checks that a comment exists, not that it is true. Reviewers have to compare it with the code. The code is authoritative when
  a comment or an example in this RFC differs from it.

## Alternatives considered

- **Reference pages written by hand.** They go stale as the code changes.
- **A separate DocFX configuration.** The repository keeps one reference pipeline.

## Working with it

### Write a comment

`RequestCancellation.ForWrite` is a good model. It states ownership, null handling, and both failures, and it warns about behavior that
would surprise a caller:

```csharp
/// <summary>
/// Creates the cancellation scope a write operation should observe: linked to application
/// shutdown and bounded by <paramref name="budget"/>, but deliberately NOT linked to
/// <see cref="HttpContext.RequestAborted"/>.
/// </summary>
/// <param name="context">The current HTTP context; must not be <see langword="null"/>.</param>
/// <param name="budget">Maximum time the write may take before it is cancelled.</param>
/// <returns>A new source the caller owns and MUST dispose.</returns>
/// <exception cref="ArgumentNullException">Thrown when <paramref name="context"/> is null.</exception>
/// <exception cref="ArgumentOutOfRangeException">
/// Thrown when <paramref name="budget"/> is negative or otherwise invalid for
/// <see cref="CancellationTokenSource.CancelAfter(TimeSpan)"/>.
/// </exception>
public static CancellationTokenSource ForWrite(HttpContext context, TimeSpan budget)
```

For common mistakes and their corrections, see the
[C# reference catalog](https://github.com/arolariu/arolariu.ro/blob/main/.github/instructions/references/csharp.md#xml-documentation).

### Keep it true

- Change the comment in the same commit as the behavior.
- When you move a member between partial files, move its comment with it.
- Do not replace a comment with `<inheritdoc/>` when the implementation documents something that the interface does not.

### Verify

1. Build `sites/api.arolariu.ro/src/Core`. It compiles every API project, so a missing or malformed comment fails.
2. For an endpoint, open Swagger UI and read the operation.
3. For a larger change, run the documentation build described in the
   [documentation site README](https://github.com/arolariu/arolariu.ro/blob/main/sites/docs.arolariu.ro/README.md).

## References

- [`Directory.Build.props`](https://github.com/arolariu/arolariu.ro/blob/main/sites/api.arolariu.ro/Directory.Build.props)
- [`SwaggerConfigurationService.cs`](https://github.com/arolariu/arolariu.ro/blob/main/sites/api.arolariu.ro/src/Core/Domain/General/Services/Swagger/SwaggerConfigurationService.cs)
- [C# XML documentation comments](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/xmldoc/)
- [DefaultDocumentation](https://github.com/Doraku/DefaultDocumentation)
- [Swashbuckle](https://github.com/domaindrivendev/Swashbuckle.AspNetCore)

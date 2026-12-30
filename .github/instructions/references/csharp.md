# C# Reference Catalog

Examples, edge cases and reasons behind `.github/instructions/csharp.instructions.md`. Paths are relative to `sites/api.arolariu.ro` unless
they start with `tooling/`. Open the named file before you copy its pattern.

RFC 2003 owns the service layers and the exception-to-HTTP mapping. RFC 2004 owns the rules for XML documentation. The root `AGENTS.md` owns
versions, commands, and approvals.

## Nullable reference types

Nullable analysis is on for every API project, and warnings are errors. A nullability mismatch fails the build.

Guard a constructor or a public method with `ArgumentNullException.ThrowIfNull`, not with a manual check:

```csharp
// src/Invoices/Services/Foundation/InvoiceStorage/InvoiceStorageFoundationService.cs
public InvoiceStorageFoundationService(
  IDatabaseBroker invoiceNoSqlBroker,
  ILoggerFactory loggerFactory)
{
  ArgumentNullException.ThrowIfNull(invoiceNoSqlBroker);
  ArgumentNullException.ThrowIfNull(loggerFactory);
  this.invoiceNoSqlBroker = invoiceNoSqlBroker;
  this.logger = loggerFactory.CreateLogger<IInvoiceStorageFoundationService>();
}
```

Use the null-forgiving operator (`!`) only when this layer has already proven the value, and the proof is visible next to it. An operator
that only silences the compiler turns a missing record into a later `NullReferenceException`.

Do not return `value!` from a read whose Broker can return `null`. Classify the missing record, or keep the return type nullable.

## Primary constructors

Use a primary constructor when the constructor only captures its dependencies. Document its parameters with `<param>` tags on the class,
because no separate constructor exists to carry them:

```csharp
// src/Common/Azure/BearerTokenHandler.cs
/// <param name="credential">The Azure token credential used to acquire tokens.</param>
/// <param name="scope">The scope to request when acquiring the token.</param>
public sealed class BearerTokenHandler(TokenCredential credential, string scope) : DelegatingHandler
{
  private readonly TokenRequestContext _tokenContext = new([scope]);
  // ...
}
```

Keep a conventional constructor when it validates its arguments, as `InvoiceStorageFoundationService` does. A primary constructor has no
body that could run `ThrowIfNull` before the parameters are captured.

## Collection expressions

Use a collection expression where the neighboring code does, in place of `new List<T> { ... }`, `new[] { ... }`, or `Array.Empty<T>()`:

```csharp
// src/Invoices/DDD/AggregatorRoots/Invoices/Invoice.cs
[JsonPropertyOrder(4)]
public ICollection<Guid> SharedWith { get; init; } = [];
```

They do not replace iterator methods or LINQ pipelines.

## XML documentation

RFC 2004 owns the rules. These are the usual mistakes:

| Mistake                                                                              | Correction                                                                                    |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `<summary>Creates an invoice.</summary>` and `<param name="invoice">Invoice</param>` | Say what must be filled in, what is validated, and which exception a null argument causes     |
| `<summary>Handles invoice operations.</summary>` on a class                          | Name the role, for example "Validates invoices and persists them through the database Broker" |
| An exception without an `<exception>` tag                                            | Add the tag with the condition and the parameter involved                                     |
| A `<summary>` that describes the Cosmos SDK call                                     | Describe the domain operation. Move provider details into `<remarks>`                         |
| "Returns all invoices" on a method that now returns one user's invoices              | Change the comment together with the behavior                                                 |

A missing comment on a public member fails the build with CS1591. The API test projects inherit this setting. The tooling test projects do
not, because `tooling/Directory.Build.props` turns documentation files off for them.

## Async, cancellation, and `ConfigureAwait(false)`

Every `await` in `src` uses `.ConfigureAwait(false)`, including inside a lambda that is passed to a TryCatch helper:

```csharp
// src/Invoices/Services/Foundation/InvoiceStorage/InvoiceStorageFoundationService.cs
await TryCatchAsync(async () =>
{
  ArgumentNullException.ThrowIfNull(invoice);
  ValidateInvoiceInformationIsValid(invoice);
  await invoiceNoSqlBroker
    .CreateInvoiceAsync(invoice, cancellationToken)
    .ConfigureAwait(false);
}).ConfigureAwait(false);
```

- **It is a build error, not a style choice.** `AnalysisLevel` is `latest-all` and warnings are errors, so CA2007 fails the build. No
  `.editorconfig` entry sets the rule.
- **It applies to endpoint handlers too.** ASP.NET Core has no `SynchronizationContext`, so the call changes nothing at run time there. It
  keeps all code in one style that is safe for a library.
- **It is optional in tests.** `tests/Directory.Build.props` suppresses CA2007, and the tests use both forms.
- **For `await using`,** configure the scope itself: `await using (scope.ConfigureAwait(false))`. `AnalysisWorker` shows it.

Pass the caller's cancellation token through every layer to the Broker. Create a new source only where a component owns a time limit or a
shared lifetime, as `RequestCancellation.ForWrite` and the visibility renewal in `InvoiceProcessingService` do. Dispose it where you create
it.

Never block on a task with `.Result` or `.Wait()`. It can deadlock, and it ignores cancellation. The only blocking call in `src` is the
startup configuration fetch in Core's `WebApplicationBuilderExtensions`, which runs before the host exists.

## Exception classification mechanics

RFC 2003 owns the steps and the layers. The
[exception catalog](../../skills/backend-vertical-slice/references/exception-telemetry-catalog.md) says which inner exception each layer
keeps. In C#, a classifier comes down to catch order and one `switch`:

```csharp
// src/Invoices/Services/Management/InvoiceManagementService.Exceptions.cs
catch (OperationCanceledException)
{
  throw;
}
catch (Exception exception)
{
  throw Classify(exception);
}

private Exception Classify(Exception exception) => exception switch
{
  InvoiceManagementValidationException
    or InvoiceManagementDependencyException
    or InvoiceManagementDependencyValidationException
    or InvoiceManagementServiceException
    => exception,

  _ when ContainsExceptionMarker<IValidationException>(exception)
    => LogAndWrapValidation(exception),

  // ...

  _ => LogAndWrapService(exception),
};
```

- Rethrow with `throw;`, which keeps the original stack trace.
- Let an exception that this layer already classified pass through unchanged. Otherwise it is wrapped twice.
- Never swallow a general `Exception`. Wrap it, and keep the original as the inner exception.
- Convert a cancellation into a failure only when this component caused it. `AnalysisFoundationService` tests the caller's token before it
  reports a provider timeout.

## Diagnostics and warnings as errors

`Directory.Build.props` applies the strictest analyzer level and treats every warning as an error. The few codes that it suppresses have
their reason next to them.

- Do not add `NoWarn`, `#pragma warning disable`, or a weaker severity to make a diagnostic disappear. Fix the cause. If that seems
  impossible, follow the escalation rule in the C# instruction.
- Existing suppressions in source are accepted debt, not templates.
- The test projects also suppress rules that do not fit tests, such as underscores in names.
- The root `.editorconfig` lowers IDE0051 to a suggestion. An unused private member therefore does not fail the build, so look for it in
  review.

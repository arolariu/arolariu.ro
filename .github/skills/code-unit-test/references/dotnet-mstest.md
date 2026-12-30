# .NET MSTest Guidance

Use this for tests in `sites/api.arolariu.ro`. Read the implementation, its direct consumers, and the nearest sibling test first.

## Choose the Boundary

Live anchors are relative to `sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/`. Cover the rows that apply, not every row.

| Contract under test                  | Replace only                                                        | Prove                                                                     | Live anchor                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Aggregate or value object            | Nothing                                                             | The exact value, or the exact domain or argument failure                  | `Invoices/DDD/`                                                                                                |
| Foundation validation                | The direct Broker contract                                          | The exact validation exception, thrown before any Broker call             | `Invoices/Services/Foundation/StorageValidationCoverageTests.cs`                                               |
| Foundation classification            | The direct Broker contract                                          | Arguments, token, exact outer exception, and the inner exception it keeps | `Invoices/Services/Foundation/InvoiceStorageFoundationServiceExceptionsTests.cs`                               |
| Orchestration                        | Its Foundation contracts                                            | Calls, order, result changes, partial results, and classification         | `Invoices/Services/Orchestration/`                                                                             |
| Processing workflow or queue policy  | Its Orchestration contracts                                         | Stage order, partial results, and the storage and queue sequence          | `Invoices/Services/Processing/InvoiceProcessingServiceCurrentArchitectureTests.cs`                             |
| Management façade                    | `IInvoiceProcessingService`                                         | Delegation and classification                                             | `Invoices/Services/Management/InvoiceManagementServiceTests.cs`                                                |
| Broker mapping                       | The provider SDK client or transport                                | Wire mapping, provider call, token, and error translation                 | `Invoices/Brokers/`                                                                                            |
| Endpoint result or problem details   | Management                                                          | The exact status and safe details from the real handler and mapper        | `Integration/InvoiceEndpointsStatusCodeTests.cs`                                                               |
| DTO shape                            | Nothing                                                             | Exact serialized fields, and that internal fields are absent              | `Invoices/DTOs/InvoiceResponseTransportContractTests.cs`                                                       |
| Caller access and caller-scoped data | Nothing for the rule and the projection; Management for the handler | Every access outcome, and that other users' data is removed               | `Invoices/Endpoints/MerchantCollectionAuthorizationTests.cs`, `Integration/InvoiceEndpointsStatusCodeTests.cs` |
| Endpoint timeout and disconnect      | Management                                                          | Each protocol outcome, kept distinct                                      | `Integration/EndpointCancellationTests.cs`                                                                     |
| Worker loop                          | Management                                                          | Scope per poll, survival of a failed iteration, and shutdown              | `Invoices/Workers/`                                                                                            |
| Telemetry                            | An Activity, metric, or log listener                                | Source, name, parent, safe tags, and no payload                           | `Invoices/Telemetry/AnalysisTelemetryTests.cs`                                                                 |
| Constructor graph                    | Nothing                                                             | Approved direct dependencies only                                         | `Invoices/Architecture/`                                                                                       |
| Registration and lifetime            | External configuration and provider clients                         | Resolution, implementation, and lifetime from a real service collection   | `CoreAuth/Services/AddAuthServicesTests.cs` in the Core test project                                           |

- Do not replace the code that owns the behavior you are asserting. The [mock-boundary catalog](mock-boundary-catalog.md) owns that rule.
- For endpoint-to-mapper behavior, call the real handler with a Management double. Host the pipeline only when middleware or registration is
  itself the behavior.
- Reflection tests cannot prove registration or lifetime, and a container test cannot prove the approved graph. Use both only when both
  contracts change.

## Test Shape

- Use `[TestClass]` and `[TestMethod]`, name methods `Method_Condition_Expected`, and document public test types and members. Warnings are
  errors in the test projects too.
- Act through a supported public boundary. Do not reach private validators or classifiers through reflection.
- Use `Assert.ThrowsExactly` or `Assert.ThrowsExactlyAsync`. A base-type assertion hides a wrong classification.
- Use strict mocks when the calls are the behavior. Verify the exact arguments, token, and count, then `VerifyNoOtherCalls`.
- Do not replace real coordination coverage with loose mocks or a broader exception assertion just to pass.

## MSTest Service Pattern

Look up which object the method's classifier keeps in
[Which Inner Exception Survives](../../backend-vertical-slice/references/exception-telemetry-catalog.md#which-inner-exception-survives),
then assert its reference identity. `Assert.IsExactInstanceOfType` proves the type but not the identity.

- When the classifier keeps the exception it caught, assert `Assert.AreSame(injected, exception.InnerException)`, and that the cause is one
  level deeper.
- When the classifier keeps the cause, assert `Assert.AreSame(cause, exception.InnerException)`, and that the injected wrapper is not there.

```csharp
/// <summary>Verifies <c>{{Method}}</c> behavior.</summary>
[TestClass]
public sealed class {{Service}}Tests
{
  /// <summary>Verifies {{condition}} produces {{expected behavior}}.</summary>
  [TestMethod]
  public async Task {{Method}}_{{Condition}}_{{Expected}}()
  {
    // Arrange
    using var callerCancellation = new CancellationTokenSource();
    CancellationToken callerToken = callerCancellation.Token;
    var cause = new {{CauseException}}({{deterministic values}});
    var injected = new {{DirectLayerException}}(cause);
    var dependency = new Mock<I{{DirectDependency}}>(MockBehavior.Strict);
    dependency
      .Setup(candidate => candidate.{{DependencyMethod}}({{expected arguments}}, callerToken))
      .ThrowsAsync(injected);
    var service = new {{Service}}(dependency.Object, NullLoggerFactory.Instance);

    // Act
    {{OuterException}} exception = await Assert
      .ThrowsExactlyAsync<{{OuterException}}>(() => service.{{Method}}({{arguments}}, callerToken))
      .ConfigureAwait(false);

    // Assert
    Assert.AreSame({{cause or injected}}, exception.InnerException);
    dependency.Verify(candidate => candidate.{{DependencyMethod}}({{expected arguments}}, callerToken), Times.Once);
    dependency.VerifyNoOtherCalls();
  }
}
```

A caller-owned token, matched exactly, is what proves forwarding. Siblings that use `CancellationToken.None` or
`It.IsAny<CancellationToken>()` prove classification only.

## Cancellation and Timing

- Test cancellation separately from classification. The two paths that turn a cancellation into a dependency failure are listed in the
  [exception catalog](../../backend-vertical-slice/references/exception-telemetry-catalog.md#two-owned-cancellations).
- Assert the exact live subtype. The retry-delay test observes `TaskCanceledException`, not its base type.
- After a cancellation, assert that no later retry, storage, delete, enqueue, or dependency call happens.
- Coordinate races with controlled tokens or a `TaskCompletionSource` that uses asynchronous continuations. Never sleep.

## Fixtures

- `Invoices/Helpers/InvoiceScanTestData.cs` and `Invoices/Helpers/ReceiptDocumentTestData.cs` provide fixed scan and provider values.
- `Builders/InvoiceBuilder.cs` uses randomness and the current time. Override every field that matters, or build a fixed aggregate inline.
- Use the named category enum members instead of numeric casts.
- A test that passes alone but fails with its project usually shares static telemetry or builder state. Reset that state; do not add
  ordering or retries.

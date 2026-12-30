# Exception and Telemetry Catalog

[RFC 2003](../../../../docs/rfc/2003-the-standard-implementation.md#exceptions-and-cancellation) owns the TryCatch steps, the cancellation
rules, and the HTTP mapping. [RFC 2002](../../../../docs/rfc/2002-opentelemetry-backend-observability.md#privacy) owns spans, trace context,
metrics, event IDs, and telemetry privacy. This catalog owns what each classifier keeps, and the mistakes that follow from it. Read the
sibling `*.Exceptions.cs` partial before you change one. Paths are relative to `sites/api.arolariu.ro/`.

## Which Inner Exception Survives

A classifier always creates an exception of its own layer. The classifiers deliberately keep different objects as its `InnerException`:

| Classifier                                                 | `InnerException` of the new exception                                                   |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Foundation `Classify`                                      | The Broker exception it caught                                                          |
| Orchestration `Classify`                                   | The cause inside the Foundation exception, not the Foundation exception itself          |
| Processing `Classify` (invoice and merchant methods)       | The cause inside the Orchestration exception, not the Orchestration exception itself    |
| Processing `ClassifyAnalysis` (queue and analysis methods) | The Orchestration exception it caught; the cause is one level deeper                    |
| Management `Classify`                                      | The Processing exception it caught, whichever marker in the chain selected the category |

- `ClassifyAnalysis` and Management return an exception that already belongs to their own layer unchanged.
- Processing reports a merchant Orchestration validation failure as dependency validation, because the merchant path is a dependency of the
  invoice use case.
- Management searches the whole chain for validation, then dependency validation with its not-found, conflict, locked, rate-limited,
  unauthorized, and forbidden variants, then dependency or timeout. Anything else is a service failure.

Do not merge the two Processing classifiers, copy a classifier to another layer, or change what one keeps, without proving that every caller
is unaffected. Derive the cases from the exception types that the direct dependency throws.

## Wrappers and Validation

- Processing has two wrappers: `TryCatchAsync`, and `TryCatchAnalysisAsync` for queue and analysis methods. Overloads with and without a
  result share a classifier.
- The delegate starts the Activity, validates, and then calls the next layer, so a validation failure is classified too.
- Validation covers only what the layer owns, performs no I/O, and throws a typed exception that the classifier maps. Put it in the
  `*.Validations.cs` partial, or use `Validator.ValidateAndThrow` from `src/Common/Validators/Validator.cs`.

## Two Owned Cancellations

Everything else rethrows cancellation unchanged. Do not "fix" either of these into a raw `OperationCanceledException`:

- `AnalysisFoundationService` reports a cancellation that its caller did not request as a dependency exception around a `TimeoutException`.
- `ExecuteWithVisibilityRenewalAsync` absorbs the cancellation caused by a failed renewal, awaits the renewal task, and throws the recorded
  `InvoiceProcessingServiceDependencyException`.

## New Marker or Exception Type

Prefer an existing family. When a lower layer gains a marker, test the Management exception and the mapped HTTP result. Endpoints never
reference Foundation, Orchestration, or Processing exception types.

The [MSTest guidance](../../code-unit-test/references/dotnet-mstest.md#mstest-service-pattern) shows how to assert an exact exception chain.

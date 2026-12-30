# Live Backend Vertical Slices

Choose the slice whose contract matches the change and trace it in the current files. Service files are under
`sites/api.arolariu.ro/src/Invoices/`, and tests are under `sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/`.

## Owner-Aware Invoice Read

```text
RetrieveSpecificInvoiceAsync -> Management.ReadInvoice -> Processing.ReadInvoice
  -> InvoiceOrchestrationService -> InvoiceStorageFoundationService -> CosmosDatabaseBroker.Invoices.cs
```

Use it when partition information must travel through the services and the endpoint decides visibility.

- Follow the owner argument and the cancellation token through every signature.
- Read the Broker's partition branch. Do not guess from a higher layer what a null partition means.
- Test every visibility outcome you change. `Integration/InvoiceEndpointsStatusCodeTests.cs` calls the real handler with a Management
  double.

Choose another sibling for a collection, a write, or a different visibility contract.

## Durable Invoice Analysis

```text
endpoint       -> Management -> Processing -> AnalysisOrchestrationService -> AnalysisQueueFoundationService -> AzureStorageQueueBroker
AnalysisWorker -> Management -> Processing -> analysis, invoice, and merchant Orchestrations
```

Use it for queued work. The HTTP and worker adapters share Management, and Processing owns the queue policy.

- Trace accepting a message separately from executing it.
- Read the sequence in [Durable Queue Work](../references/backend-edge-cases.md#durable-queue-work) and the order tests in
  `Invoices/Services/Processing/InvoiceProcessingServiceCurrentArchitectureTests.cs` before changing storage, deletion, or replacement.

## Best-Effort Analysis Composition

```text
AnalysisOrchestrationService.Internals.cs -> AnalysisFoundationService -> AzureFoundryBroker
```

Use it when independent capabilities may fail without failing the whole request.

- Work out which capabilities are independent, which depend on another result, and which use stored data.
- Follow one provider failure from Foundation classification to Processing's retry decision.
- `Invoices/Services/Orchestration/AnalysisOrchestrationCurrentArchitectureTests.cs` proves that cancellation escapes, and
  `Invoices/Telemetry/AnalysisTelemetryTests.cs` proves that no payload reaches telemetry.

Choose another sibling when the capability must fail atomically.

## Exception-to-HTTP Boundary

```text
typed inner failure -> layer wrappers -> Management -> ExceptionToHttpResultMapper -> protocol result
```

Use it when a failure must reach the caller as a specific status. The [exception catalog](../references/exception-telemetry-catalog.md) owns
the rules, and `ExceptionToHttpResultMapperTests.cs` in the Core test project covers the mapper.

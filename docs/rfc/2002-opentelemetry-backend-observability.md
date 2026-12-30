# RFC 2002: OpenTelemetry Backend Observability System

- **Status**: Implemented
- **Date**: 2025-10-20
- **Last Updated**: 2026-12-30
- **Authors**: Alexandru Olariu
- **Related Components**: `sites/api.arolariu.ro/src/Common/Telemetry`, `sites/api.arolariu.ro/src/Core/Domain/General`, and the `Log.cs`
  file of each bounded context
- **Related RFCs**: [RFC 1001](./1001-opentelemetry-observability-system.md) (website telemetry),
  [RFC 2001](./2001-domain-driven-design-architecture.md) (bounded contexts), [RFC 2003](./2003-the-standard-implementation.md) (service
  layers and analysis)

## Summary

The API produces traces, metrics, and logs through OpenTelemetry. The three signals share one description of the service and one choice of
exporters, made at startup. A trace follows a request from the website, through the layers, to the analysis that the queue runs later.
Telemetry identifies things by ID and never contains receipt content, names, prompts, or credentials.

This RFC also owns the log event IDs of the API.

## Context

One request can cross the website, every layer of the API, a queue, and several providers. Without shared context, finding a failure means
matching timestamps across separate logs. The system therefore has to:

- connect spans across layers, services, and the queue;
- stay independent of one telemetry vendor;
- keep logging cheap on frequent paths;
- follow the bounded contexts, so that every signal has an owner;
- keep customer content out.

## Decision

### Pipeline

`AddGeneralDomainConfiguration` in Core registers logging, metrics, and tracing. The implementation lives in `src/Common/Telemetry`:

| Concern                        | File                                                            |
| ------------------------------ | --------------------------------------------------------------- |
| Activity sources               | `Tracing/ActivityGenerators.cs`                                 |
| Trace registration             | `Tracing/TracingExtensions.cs`                                  |
| Tag and status helpers         | `Tracing/ActivityExtensions.cs`                                 |
| Enrichment of every span       | `Tracing/ActivityEnrichingProcessor.cs`                         |
| Meters and metric registration | `Metering/MeterGenerators.cs`, `Metering/MeteringExtensions.cs` |
| Log export                     | `Logging/LoggingExtensions.cs`                                  |
| Service description            | `ResourceBuilderFactory.cs`                                     |
| Health probe suppression       | `HealthTelemetryPolicy.cs`                                      |

Every signal gets the same exporters:

| Exporter      | Enabled when                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Azure Monitor | The Application Insights connection string is set. It comes from the exp key `Endpoints:Observability:Telemetry`. |
| OTLP          | `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Aspire sets it for its dashboard.                                           |
| Console       | A debugger is attached.                                                                                           |

- Azure Monitor authenticates through `AzureCredentialFactory`. Release builds use the managed identity named by `AZURE_CLIENT_ID`. Debug
  builds use the developer's credentials.
- The connection string is read once, at startup. A later configuration refresh does not change a running exporter.
- No trace sampler is registered. Do not assume a sampling percentage.

Every signal carries `service.name` (`arolariu-api`), `service.namespace` (`arolariu.ro`), `service.version` (from `COMMIT_SHA`, or the
assembly version), `service.instance.id` (the machine name), `deployment.environment`, `cloud.role` (`api`), and `cloud.provider` (`azure`).

### Activity sources

| Source                             | Field                   | Used by                                              |
| ---------------------------------- | ----------------------- | ---------------------------------------------------- |
| `arolariu.Backend.Common`          | `CommonPackageTracing`  | The exp configuration client and the refresh service |
| `arolariu.Backend.Core`            | `CorePackageTracing`    | Nothing yet                                          |
| `arolariu.Backend.Auth`            | `AuthPackageTracing`    | Nothing yet                                          |
| `arolariu.Backend.Domain.Invoices` | `InvoicePackageTracing` | Invoices endpoints, services, and Brokers            |
| `Azure.Cosmos.Operation`           | Cosmos DB SDK           | Cosmos DB operations                                 |

Use the source of the context that owns the operation. Do not create a source for each class.

The generative chat client names its telemetry `arolariu.Backend.Domain.Invoices.Analysis`. That name is not registered, so none of it is
exported.

### Spans

```text
Request span (ASP.NET Core)
  -> Endpoint
    -> Management
      -> Processing
        -> Orchestration
          -> Foundation
            -> Broker
              -> Cosmos DB SDK or HTTP client span
```

Endpoint spans have the kind `Server`. A span is named after its method. The exp spans are the exception: `exp.config.fetch`, `exp.ping`,
and `exp.config.refresh-cycle`.

| Span                                      | Tags it sets                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Endpoint handlers                         | `service.layer`, `service.component`, `operation.type`, identifiers, and results      |
| Processing, Orchestration, and Foundation | A few identifiers, `analysis.*` values, and results                                   |
| Cosmos DB Broker                          | `service.layer`, `service.component`, identifiers, and `db.*` with the request charge |
| exp configuration client                  | `service.layer`, `service.component`, `operation.type`, and `config.*`                |

`ActivityEnrichingProcessor` adds the trace ID, parent, depth, environment, host, process, thread, and start time to every span, and copies
baggage into `baggage.*` tags. When a span ends, it adds the duration and a display name.

Four libraries create spans on their own:

- **ASP.NET Core** adds `http.request.id`, `http.client.ip`, and `http.response.content_length`, and records exceptions.
- **HttpClient** adds `http.request.uri.host` and records exceptions.
- **EF Core** covers only the SQL Server identity store. Invoices does not use EF Core.
- **The Cosmos DB SDK** needs `DisableDistributedTracing = false`, which the Invoices module sets.

### Trace context

- **From the website.** The server helper `fetchWithTimeout` adds W3C trace headers, and ASP.NET Core continues the trace.
- **To exp.** HttpClient passes the trace on. The client also sends the trace ID as `X-Request-Id`, which helps with searches but is not a
  parent.
- **Through the queue.** The analysis message carries the request's `traceparent`. Processing starts a `Consumer` span with it as the
  parent, and replacement messages keep it. The request, the analysis, and its retries form one trace. The span that polls the queue is not
  part of it.

Do not mix these identifiers up:

| Value                            | Identifies                               |
| -------------------------------- | ---------------------------------------- |
| `correlation.id` tag             | The trace. Every span has it.            |
| `analysis.correlation_id` tag    | One analysis, across all of its attempts |
| Queue message ID and pop receipt | One delivery of one message              |

### Metrics

| Instrument                                                                       | Owner                | Measures                                                 |
| -------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------- |
| `config.refresh.success`, `config.refresh.failure`                               | `CommonMetrics`      | Configuration refresh cycles that worked or failed       |
| `config.refresh.duration`                                                        | `CommonMetrics`      | Duration of a refresh cycle                              |
| `arolariu.health.check.failures`                                                 | `HealthCheckMetrics` | Failed health checks, by check                           |
| `auth.logouts`, `auth.logout_failures`                                           | `AuthMetrics`        | Logouts that worked or failed                            |
| `auth.jwt.validation_failures`                                                   | `AuthMetrics`        | Failed token validations, by reason                      |
| `invoices.operations`, `invoices.operations.duration`                            | `InvoiceMetrics`     | Invoice and merchant operations, by outcome              |
| `invoices.analysis.queue.enqueued`                                               | `InvoiceMetrics`     | Published analysis messages                              |
| `invoices.analysis.queue.replacements`                                           | `InvoiceMetrics`     | Replacement messages, by attempt                         |
| `invoices.analysis.queue.discarded`                                              | `InvoiceMetrics`     | Messages with failures left after the last attempt       |
| `invoices.analysis.capability.outcomes`, `invoices.analysis.capability.duration` | `InvoiceMetrics`     | Capability runs, by outcome                              |
| `invoices.analysis.capability.retries`                                           | `InvoiceMetrics`     | Retries of a generative call                             |
| `invoices.analysis.capability.invalid_structured_output`                         | `InvoiceMetrics`     | Generated answers that did not fit the response contract |
| `invoices.analysis.persistence.failures`                                         | `InvoiceMetrics`     | Failed saves of an analyzed invoice or merchant          |
| `invoices.cosmosdb.request_charge`                                               | `InvoiceMetrics`     | Request units per Cosmos DB operation                    |

Each context has its own meter: `arolariu.Backend.Common`, `arolariu.Backend.Core`, `arolariu.Backend.Auth`, and
`arolariu.Backend.Domain.Invoices`. The ASP.NET Core and HttpClient instrumentation add their standard metrics.

`InvoiceMetrics` also declares recorders that nothing calls. Check for a caller before you build a chart or an alert on an instrument.

### Event IDs

Log events are source-generated with `[LoggerMessage]`. The declarations are the registry, and this table explains the ranges:

| Range                | Declared in               | Used for                                                                |
| -------------------- | ------------------------- | ----------------------------------------------------------------------- |
| `100_xxx`            | `Invoices/Modules/Log.cs` | Storage and analysis Foundation failures                                |
| `200_xxx`            | `Invoices/Modules/Log.cs` | Orchestration failures                                                  |
| `300_xxx`            | `Invoices/Modules/Log.cs` | Processing and queue failures, the worker, and the progress of analyses |
| `410_1xx`            | `Common/Log.cs`           | Configuration refresh                                                   |
| `410_2xx`            | `Common/Log.cs`           | Configuration client errors                                             |
| `500_1xx`            | `Invoices/Modules/Log.cs` | Management failures                                                     |
| `500_2xx`, `500_3xx` | `Core/Log.cs`             | Request pipeline setup and health checks                                |
| `600_1xx`            | `Invoices/Modules/Log.cs` | Start of a provider call                                                |
| `600_1xx`-`600_3xx`  | `Core.Auth/Log.cs`        | Logout, token validation, and middleware setup                          |

Core.Auth and Invoices both declare `600_100` and `600_101`. Filter on the logger category as well as the ID, and do not add another shared
ID.

### Health probes

Probes run often and say little when they succeed. `HealthTelemetryPolicy` keeps `/health`, `/api/health`, and `/api/ready` out of traces,
request metrics, and informational logs. The match ignores case, the query string, and trailing slashes.

Suppression is on by default. Only `OTEL_SUPPRESS_HEALTH_TELEMETRY=false` turns it off. The website and exp use the same variable.

A failed check always increases `arolariu.health.check.failures` with the name of the check, even while suppression is on.

### Privacy

Telemetry may contain operation names, layers, identifiers, enum values, counts, attempts, durations, and database request charges.

Never put any of these into a span, a metric label, or a log event:

- receipt images, scan locations, OCR text, or request bodies;
- names of products, merchants, or people;
- prompts, generated answers, or raw provider responses;
- credentials, tokens, authorization headers, or connection strings.

Two rules follow from how the helpers work:

- `RecordException` and several failure events store the exception message. Never put customer or provider content into an exception
  message.
- Request spans carry the client's IP address and can carry a user identifier. Treat telemetry as personal data when you decide on access,
  retention, or export.

## Consequences

- One trace shows a request from the website to the last retry of its analysis.
- Exporters change through configuration, not code. A new Azure Monitor connection string needs a restart.
- Successful health probes are invisible in traces. Use the failure counter to watch them.
- Azure also runs the App Service Application Insights agent for the API. It is not part of this pipeline.

## Alternatives considered

- **Serilog with manual logging.** It has no automatic instrumentation, and correlation would be manual.
- **The Application Insights SDK alone.** It ties the code to one vendor.
- **A custom tracing layer.** It would cost maintenance without adding anything that OpenTelemetry lacks.

## Working with it

### Add a span

Shortened from `InvoiceEndpoints.Handlers.cs`:

```csharp
using var activity = InvoicePackageTracing.StartActivity(nameof(RetrieveSpecificInvoiceAsync), ActivityKind.Server);
activity?
  .SetLayerContext("Endpoint", nameof(InvoiceEndpoints))
  .SetOperationType("CRUD.Read");

var potentialUserIdentifier = RetrieveUserIdentifierClaimFromPrincipal(httpContext);
activity?.SetInvoiceContext(id, potentialUserIdentifier);

// Call Management here.

activity?.RecordSuccess();
```

- Name the span with `nameof`, and set tags through the helpers in `ActivityExtensions`. Add a helper there when none fits.
- Set the error status before the span ends. A span that ends without a status or an `error` tag is exported as `Ok`.
- A span declared inside `try` has ended before `catch` runs. In an endpoint's `catch`, `Activity.Current` is therefore the request span,
  and it receives the exception.
- Do not mark a client disconnect as an error.
- Create one manual span for a provider call, not one in every layer.
- The code must work when no listener is attached and `StartActivity` returns `null`.

### Add a metric

- Add the instrument to the class that owns the meter, together with the call that records it.
- Use labels with few possible values, such as operation, entity, outcome, or capability. Never use an identifier or user text as a label.
- When you change a name, a unit, or a label, review every place that records it.

### Add or change a log event

1. Declare it in the `Log.cs` of the context that raises it. Reuse an existing event when the meaning is the same.
2. Pick a free ID next to related events. The ID is on the `LoggerMessage` line or on the line below it, so search with both:

   ```bash
   git grep -n -A1 "LoggerMessage(" -- 'sites/api.arolariu.ro/src/*.cs'
   ```

3. Keep the message template stable, and pass only values that [Privacy](#privacy) allows.
4. Log an event in one layer. Let the trace connect it to the others.

An event ID is a contract. Alerts and saved queries can depend on it, so treat a new number for an existing event as a breaking change.

### Query traces

All spans and logs of one trace:

```kusto
union requests, dependencies, traces, exceptions
| where operation_Id == "<trace-id>"
| order by timestamp asc
```

Time spent in endpoints and Brokers:

```kusto
union requests, dependencies
| where tostring(customDimensions["service.layer"]) != ""
| project timestamp, name, duration, success, operation_Id,
          layer = tostring(customDimensions["service.layer"]),
          operation = tostring(customDimensions["operation.type"])
| order by timestamp asc
```

The layers in between do not set `service.layer`. Follow `operation_ParentId` to see them.

Cosmos DB request charge:

```kusto
dependencies
| extend requestCharge = todouble(customDimensions["db.cosmosdb.request_charge"])
| where isnotnull(requestCharge)
| summarize average = avg(requestCharge), p95 = percentile(requestCharge, 95), calls = count()
  by tostring(customDimensions["db.operation"]), tostring(customDimensions["db.cosmosdb.container"])
```

Check a query against current data before you use it in an alert.

### Testing

| Contract                                             | Evidence                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Span name, kind, parent, status, and tags            | `InvoiceActivityRecorder` in the Invoices test helpers                                                                         |
| Metric values and labels                             | `InvoiceMetricRecorder` in the Invoices test helpers                                                                           |
| No forbidden content in endpoint spans               | `InvoiceEndpointsTelemetryPrivacyTests`                                                                                        |
| No sensitive parameters in analysis logs and metrics | `AnalysisTelemetryTests`                                                                                                       |
| Trace continuity through the queue                   | `InvoiceProcessingServiceCurrentArchitectureTests`                                                                             |
| Health suppression and failure counting              | `HealthTelemetryPolicyTests`, `HealthTraceFilterTests`, `HealthTelemetrySuppressionMiddlewareTests`, `HealthCheckMetricsTests` |

## References

- [`src/Common/Telemetry`](https://github.com/arolariu/arolariu.ro/tree/main/sites/api.arolariu.ro/src/Common/Telemetry)
- [Azure observability resources](https://github.com/arolariu/arolariu.ro/blob/main/infra/Azure/Bicep/observability/README.md)
- [OpenTelemetry for .NET](https://opentelemetry.io/docs/instrumentation/net/)
- [Azure Monitor OpenTelemetry](https://learn.microsoft.com/en-us/azure/azure-monitor/app/opentelemetry-enable)
- [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [Compile-time logging source generation](https://learn.microsoft.com/en-us/dotnet/core/extensions/logger-message-generator)

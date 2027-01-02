# api.arolariu.ro

The backend is a .NET Minimal API modular monolith. Root `AGENTS.md` owns repository-wide versions, commands, safety, and testing policy;
[`AGENTS.md`](./AGENTS.md) owns the API-specific architecture contract.

## Architecture

### Bounded contexts

| Context     | Responsibility                                                           |
| ----------- | ------------------------------------------------------------------------ |
| `Core`      | Host composition, middleware, health, OpenAPI, and runtime configuration |
| `Core.Auth` | ASP.NET Core Identity endpoints and persistence                          |
| `Invoices`  | Invoice, merchant, product, scan, metadata, and analysis behavior        |
| `Common`    | Shared HTTP, exception, telemetry, and DDD primitives                    |

Invoices implements the complete flow-forward chain:

```text
Endpoints / AnalysisWorker
  -> InvoiceManagementService
    -> InvoiceProcessingService
      -> approved Orchestration services
        -> capability Foundation services
          -> Brokers
```

- Endpoints and the analysis worker consume only `IInvoiceManagementService`.
- Management exposes application use cases and delegates to the unified Processing boundary.
- Processing owns computation, workflow sequencing, persistence order, and durable analysis policy.
- Orchestration composes approved Foundation capabilities.
- Foundation validates capability inputs and classifies direct Broker failures.
- Brokers wrap provider SDKs and map provider records into provider-neutral contracts; they contain no business logic.
- Services follow the root direct-domain collaborator budget; framework/support dependencies do not count.

Core.Auth is a deliberate exception. Framework-owned routes are registered through `MapIdentityApi`, while the custom logout handler uses
`SignInManager<IdentityUser>` directly. It does not have the Invoices Management/Processing/Orchestration/Foundation hierarchy.

See:

- [`docs/rfc/2001-domain-driven-design-architecture.md`](../../docs/rfc/2001-domain-driven-design-architecture.md)
- [`docs/rfc/2003-the-standard-implementation.md`](../../docs/rfc/2003-the-standard-implementation.md)
- [`docs/backend/the-standard-guide.md`](../../docs/backend/the-standard-guide.md)

## Minimal API boundary

Invoices routes are grouped under `/rest/v1`. The endpoint partials separate mapping, metadata, handlers, and endpoint-only helpers:

| File                                         | Responsibility                                                              |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `src/Invoices/Endpoints/InvoiceEndpoints.cs` | Route registration entry point                                              |
| `InvoiceEndpoints.Mappings.cs`               | Verbs, paths, policies, timeouts, and route-builder metadata                |
| `InvoiceEndpoints.Metadata.cs`               | Binding signatures, XML docs, and Swagger annotations                       |
| `InvoiceEndpoints.Handlers.cs`               | Management calls, DTO projection, protocol results, and endpoint Activities |
| `InvoiceEndpoints.Internals.cs`              | Cancellation and principal helpers                                          |

Endpoint handlers catch cancellation before general exceptions. Reads observe request cancellation; writes use an application-owned
timeout/shutdown scope. Other failures flow through the shared `ExceptionToHttpResultMapper`, which returns safe RFC 7807 responses without
leaking provider or internal exception details.

The global `ExceptionMappingHandler` is defense in depth for failures that escape endpoint handlers or occur earlier in the pipeline.

## Local development

Aspire is the default full-stack mode:

```powershell
npm run dev -- --engine rancher
npm run dev -- --engine podman
```

Use the standalone API only when full-stack orchestration is unnecessary:

```powershell
npm run dev:api
```

Direct build from the repository root:

```powershell
dotnet build sites/api.arolariu.ro/src/Core
```

The current root command contract and local orchestration details are in:

- [`../../AGENTS.md`](../../AGENTS.md)
- [`../../infra/Local/readme.md`](../../infra/Local/readme.md)

## HTTP and OpenAPI

The local base URL depends on the development mode: Aspire (the default) serves `https://localhost:5000`; the standalone `npm run dev:api`
launch profile and the selfhost container serve `http://localhost:5000`.

| Surface                    | Location                   |
| -------------------------- | -------------------------- |
| API                        | `<base URL>`               |
| Swagger UI                 | `<base URL>/`              |
| Swagger document           | `/swagger/v1/swagger.json` |
| Microsoft OpenAPI document | `/openapi/v1.json`         |
| Health                     | `/health`                  |

Derive deployed URLs and route inventories from live configuration and source; do not treat this table as an exhaustive endpoint catalog.

## Tests

The API test projects use MSTest:

```powershell
dotnet test sites/api.arolariu.ro/tests/arolariu.Backend.Core.Tests/arolariu.Backend.Core.Tests.csproj
dotnet test sites/api.arolariu.ro/tests/arolariu.Backend.Domain.Tests/arolariu.Backend.Domain.Tests.csproj
```

Tests use `Method_Condition_Expected` names, deterministic builders, and exact exception classification where contractual. Focused service
tests substitute the real service's direct injected dependency contracts; broader integration, transport, DI, and architecture tests keep
the repository boundary under test real.

Important contract suites include:

- Invoices constructor/dependency architecture;
- endpoint status, cancellation, and timeout behavior;
- transport DTO serialization;
- queue order and visibility ownership;
- provider mapping and contract-owned exception translation;
- telemetry privacy and trace continuity.

The Postman/Newman collection under this project covers deployed HTTP contracts. Invoke it through the root E2E command so the current
environment and safety controls are applied.

For the native Aspire API at `https://localhost:5000`, set `E2E_TEST_ENVIRONMENT=aspire` and provide a local persona token through
`E2E_TEST_AUTH_TOKEN`, then run `npm run test:e2e:backend` from the repository root. Use only a disposable local stack: the collection ends
by deleting all invoices for that persona. The `local` profile still targets the standalone HTTP API.

## Persistence and external systems

- SQL Server stores ASP.NET Core Identity data.
- Cosmos DB stores invoice and merchant documents.
- Azure Blob Storage/Azurite stores invoice scans.
- Azure Queue Storage/Azurite carries durable analysis messages.
- Document Intelligence, generative AI, and taxonomy providers are isolated behind Brokers.

Partition selection and provider calls remain in Brokers. Ownership discriminators flow unchanged through Management, Processing,
Orchestration, and Foundation.

## Observability

The API uses OpenTelemetry Activities, metrics, and source-generated logging. ASP.NET Core and HTTP/database dependencies provide automatic
instrumentation; the Invoices layers add bounded operation, entity identifier, outcome, and service-layer context.

Never add OCR text, product or merchant names, prompts, scan URLs, credentials, authorization headers, raw provider responses, or customer
payloads to telemetry. The current shared exception recorder still emits exception type/message/stack; treat that as existing privacy debt
rather than a safe pattern to extend.

See:

- [`docs/rfc/2002-opentelemetry-backend-observability.md`](../../docs/rfc/2002-opentelemetry-backend-observability.md)
- [`docs/backend/opentelemetry-guide.md`](../../docs/backend/opentelemetry-guide.md)
- [`docs/backend/distributed-tracing.md`](../../docs/backend/distributed-tracing.md)

## Configuration

The API has no `.env` file or environment-variable fallback for configuration, and `appsettings.json` holds no value exp owns: the exp
service (`exp.arolariu.ro`) is its only source. For configuration, only `EXP_PROXY_URL`, `AZURE_CLIENT_ID`, and `INFRA` are read from the
environment, to find exp and to pick its address and credentials. Three things stay outside exp on purpose, and none is a connection string,
secret, or tunable: the host's platform variables (`ASPNETCORE_ENVIRONMENT`, `COMMIT_SHA`, the OpenTelemetry exporter settings), the static
text in `appsettings.json` (log levels, `AllowedHosts`, and the public Terms and Conditions that `/terms` serves), and the
`LOCAL_DEVELOPMENT_IDENTITY_URL` wiring Aspire injects so local Swagger can reach the local identity service. The whole slice lives in
[`src/Common/Configuration/Exp/`](src/Common/Configuration/Exp/):

| File                                  | Role                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `ExpConfigurationExtensions.cs`       | `AddExpConfiguration`: strict startup read, options binding, refresh service, and health check |
| `ExpEndpoint.cs`                      | Where exp lives and how to authenticate to it, chosen from the bootstrap variables             |
| `IExpConfigClient.cs`                 | The client contract: run-time and build-time reads plus the readiness probe                    |
| `ExpConfigClient.cs`                  | The typed HTTP client that implements it                                                       |
| `ExpDocument.cs`, `ExpReadOutcome.cs` | One read's typed result and how it ended (no silent `null`)                                    |
| `ExpRetry.cs`, `ExpRetryPolicy.cs`    | Jittered retry for the startup read and its tunables                                           |
| `ExpKeys.cs`                          | The one table that maps an exp key to an `AzureOptions` property                               |
| `ExpRefreshService.cs`                | Re-reads the run-time document on exp's interval, keeps the last known values on failure       |
| `ExpHealthCheck.cs`                   | `exp` health check: `Degraded` after repeated refresh failures or a changed build-time value   |
| `LiveClientExtensions.cs`             | `AddLiveClient`: registers a client that rebuilds when its configuration changes               |
| `ILiveClient.cs`, `IClientLease.cs`   | The live client and the lease a caller holds while using it                                    |
| `LiveClient.cs`                       | Rebuilds the Cosmos and OpenAI clients when their configuration changes                        |
| `ExpClientIdentity.cs`                | The `X-Exp-Client: api` identity sent with every request                                       |

Nine keys are run-time and apply to the running process, including the JWT secret and the connection strings; the telemetry endpoint is the
one build-time key and needs a restart (exp must supply it, but an empty value just runs the API without an exporter). Startup fails when
exp stays unreachable or a required key is missing or blank, so the API never runs on half a configuration. See
[How configuration works](../../docs/configuration/README.md) for the protocol, freshness, and how to add a key.

## Documentation

Public C# APIs require useful XML documentation. The compiler emits XML files and treats warnings as errors. The documentation pipeline
invokes the repository-local DefaultDocumentation tool and publishes generated Markdown through the Docusaurus site; generated output is not
edited by hand.

See [`docs/rfc/2004-comprehensive-xml-documentation-standard.md`](../../docs/rfc/2004-comprehensive-xml-documentation-standard.md).

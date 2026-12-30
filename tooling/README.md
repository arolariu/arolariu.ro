# Local development tooling

The .NET projects behind the local environment: the Aspire AppHost and its helpers. To start, reset or troubleshoot the environment, use the
[local environment runbook](../infra/Local/readme.md). This page covers the projects themselves.

## Projects

| Project                          | Owns                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/AppHost`                    | The Aspire composition: resources, startup waits, website certificate renewal and the confirmed reset |
| `src/LocalDevelopment.Bootstrap` | The one-shot seeding command, its cancellation and SDK client lifetime, and the `SeedData` files      |
| `src/LocalDevelopment.Common`    | The provider-neutral retry contract, named-policy registry, executor and HTTP failure classification  |
| `src/LocalDevelopment.Data`      | Scenario validation and writes, and the SQL, Cosmos and storage operations behind seeding and reset   |
| `src/LocalDevelopment.Identity`  | Loopback-only persona lookup and token creation                                                       |

Each project has a matching `*.Tests` project under `tests/`. AppHost and Bootstrap reference Data. AppHost and Data use Common. Identity is
independent, and the helper executables never reference AppHost or each other. Data references the API's Invoices and Core.Auth projects, so
seeded records use the real domain contracts.

### Composition

`Program.cs` writes the exp overlay and then calls `LocalApplication.Compose`, which registers resources without starting anything. The
`Infrastructure`, `Applications` and `LocalDevelopment` folders each configure their own resources. References, endpoint expressions and
startup waits that cross those folders live together in `LocalApplication`. `RepositoryLayout` resolves paths from the AppHost directory, so
the working directory does not matter.

To add a resource, register it beside its capability, wire its dependencies in `LocalApplication.Compose`, and extend the graph tests, which
call the same method. The native reset fixture shares only `WireStartupDependencies`, so it can use controlled HTTP processes instead of the
real applications.

### Data and retries

Provider operations have one static entry point each: `NoSqlDataProvider` (Cosmos DB), `SqlDataProvider` and `StorageDataProvider`. They
receive clients from the caller and keep no global state. Data performs the clear and restore operations; AppHost decides whether a reset is
allowed, checks the live containers, and stops and restarts the writers.

`LocalDataRetryPolicies` names the retry profiles:

| Policy                     | Used for                                              | Attempts and waits            |
| -------------------------- | ----------------------------------------------------- | ----------------------------- |
| `azurite-startup`          | Storage provisioning while Azurite starts             | 6 attempts, linear waits      |
| `scenario-transient`       | Scenario writes that fail with a transient error      | 5 attempts, doubling waits    |
| `storage-deletion-pending` | Recreating a container or queue that is being deleted | 30 attempts, one second apart |

To change one case, copy its `RetryPolicy`, register it by name in a `RetryPolicyRegistry`, and select it with the registry indexer. Log
retries at the call site.

## Build and package policy

- [`Directory.Build.props`](Directory.Build.props) is the only build-policy file. It turns warnings into errors, enforces `.editorconfig`,
  and requires XML documentation in production projects.
- A project whose name ends in `.Tests` gets the test settings: fixed framework analyzers and no XML documentation. The name decides,
  because MSBuild evaluates it before a project can set `IsTestProject`.
- [`Directory.Packages.props`](Directory.Packages.props) owns package versions, separately from the API's. Project files declare packages
  without versions.
- The Aspire SDK version is in [`AppHost.csproj`](src/AppHost/AppHost.csproj), because MSBuild resolves SDKs earlier than packages. Upgrade
  it together with the `Aspire.Hosting.*` packages.

## Tests

`npm run test:api` runs every test project in the solution, these included. To run one:

```powershell
dotnet test tooling\tests\AppHost.Tests\AppHost.Tests.csproj
```

- Graph tests build the resource graph without starting it.
- The SIGTERM test starts the real Bootstrap process against a synthetic storage response. It needs a Unix .NET runtime.
- Windows ACL tests need Windows, and Unix file-mode tests need Unix. Other platforms report them as skipped.
- Bootstrap owns the four persona files in `SeedData`. The AppHost, Data and Identity tests link those files instead of copying them.

### Opt-in local data acceptance

Tests in the `LocalDataIntegration` category touch real emulators. They are skipped unless `AROLARIU_RUN_LOCAL_DATA_TESTS=1`. They use the
[isolated Compose fixture](tests/Fixtures/local-data.compose.yml) or their own scoped volumes, and check labels, volume names and loopback
ports before they clean anything up. Never point them at developer or selfhost volumes.

Before you start, stop the local environment so the standard service ports are free, make sure the .NET development certificate is trusted,
and pull the fixture images. Do not run other tooling builds or tests at the same time, because the helper processes share the build output.

```powershell
$engine = "rancher" # or "podman"; run one engine at a time
$env:AROLARIU_CONTAINER_ENGINE = $engine
$env:AROLARIU_RUN_LOCAL_DATA_TESTS = "1"
$env:AROLARIU_LOCAL_DATA_TEST_SCOPE = "arolariu-seed-tests-" + [guid]::NewGuid().ToString("N")
npm run containers:compose -- --engine $engine --file tooling\tests\Fixtures\local-data.compose.yml -- -p $env:AROLARIU_LOCAL_DATA_TEST_SCOPE up -d

# Repeat until both containers report healthy.
$cli = if ($engine -eq "rancher") { "docker" } else { "podman" }
& $cli inspect --format '{{.Name}} {{.State.Health.Status}}' `
  "$env:AROLARIU_LOCAL_DATA_TEST_SCOPE-cosmos" "$env:AROLARIU_LOCAL_DATA_TEST_SCOPE-storage"

dotnet test tooling\tests\LocalDevelopment.Data.Tests\LocalDevelopment.Data.Tests.csproj
dotnet test tooling\tests\AppHost.Tests\AppHost.Tests.csproj
npm run containers:compose -- --engine $engine --file tooling\tests\Fixtures\local-data.compose.yml -- -p $env:AROLARIU_LOCAL_DATA_TEST_SCOPE down
```

Pass the project name with `-p`: Podman Compose does not expand the variable in the file's top-level `name`. Do not use `up --wait`, which
some Podman Compose providers reject. `down` keeps the two test volumes; remove them by their exact names when you no longer need them. The
native reset test starts and removes its own volumes.

## Development and debugging

Open [`arolariu.slnx`](../arolariu.slnx) in Visual Studio and start the AppHost project, or use the
[VS Code configurations](../.vscode/README.md). `npm run dev` starts the same AppHost without a debugger.

- **Aspire CLI.** `dotnet run` starts the `Aspire.Cli` version paired with the AppHost SDK through `dnx`, not the one on `PATH`. The
  dashboard and orchestrator come from its bundle. The first run, and the first after an SDK change, downloads them from your NuGet sources.
  The VS Code extension uses its own CLI, so keep that one aligned with the SDK.
- **Debug only.** Start the AppHost in the Debug configuration. When the CLI bundle was adopted, the SDK's run hook did not forward
  `--configuration Release`; check again after an Aspire upgrade. Release builds and tests work.
- **Console logging.** The console shows warnings and errors, plus the startup messages of `Aspire.Hosting.DistributedApplication`. The
  filter is in `appsettings.json` under `Logging:Console`, because the CLI raises the general log level. Application logs are in the
  dashboard.
- **Overlay errors** appear in the AppHost output, because the overlay is written before the dashboard starts. Application errors appear in
  the resource's console log.

Set breakpoints by symbol:

| Concern              | Symbol                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------- |
| Repository paths     | `AppHost.Repository.RepositoryLayout.Resolve`                                           |
| Resource composition | `AppHost.LocalApplication.Compose`                                                      |
| SQL readiness        | `AppHost.Infrastructure.Sql.SqlReadinessHealthCheck.CheckHealthAsync`                   |
| Azurite recovery     | `AppHost.Infrastructure.Storage.AzuriteBootstrap.BootstrapHealthCheck.CheckHealthAsync` |
| Seeding order        | `LocalDevelopment.Data.Scenarios.Invoices.LocalScenarioBootstrap.RunAsync`              |
| Persona tokens       | `LocalDevelopment.Identity.Personas.DevelopmentTokenFactory.Create`                     |

A paused bootstrap or readiness breakpoint leaves dependent resources waiting. That is expected.

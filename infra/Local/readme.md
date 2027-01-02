# arolariu.ro Local Development Environment

## Overview

Two coexisting modes for local development.

### Mode 1: Aspire (default — `npm run dev -- --engine <rancher|podman>`)

> [!NOTE] Ordinary Aspire startup preserves local data. First use initializes Alice, Bob, Charlie, and Dmitryi; an explicit, confirmed
> **Reset local data** dashboard action is available when you intentionally want to erase custom data and restore the scenario.

Recommended for normal development. The .NET Aspire AppHost (under `tooling/src/AppHost`) declares and orchestrates everything natively:

- **Pinned Aspire CLI**: `dotnet run` delegates to the `Aspire.Cli` version paired with the AppHost SDK through `dnx`, which supplies the
  Dashboard and DCP from its bundle. The first launch, or the first after an SDK change, can download the tool and bundle through the
  configured NuGet sources; offline launches need those caches. See the [tooling guide](../../tooling/README.md#development-and-debugging).
- **Infrastructure**: SQL Server, the Cosmos Linux vNext emulator, Azurite, Redis, and the Azure App Configuration emulator are spawned
  through Aspire integrations (`AddSqlServer`, `AddAzureCosmosDB().RunAsEmulator()`, `AddAzureAppConfiguration().RunAsEmulator()`, and
  related resources) on the selected Rancher Desktop or Podman Desktop engine.
- **App Configuration emulator**: resource `appconfig` listens on `http://localhost:8483` (loopback only) with a committed, non-secret HMAC
  development credential (`Constants.AppConfigurationHmacId`/`AppConfigurationHmacSecret`) plus anonymous Owner access, which lets the reset
  command and other local tooling call its REST API unsigned. That is a deliberate development-only trade-off: any process on this machine
  can read and write the store, so keep only local development values in it. It is the only local home of configuration: exp reads and
  writes it, and the API, website, and local Identity read it through exp. Its data survives restarts in the `arolariu-appconfig-data-1.2.0`
  volume. The one exception is the AppHost's own `Parameters:sql-password` and `Parameters:redis-password`: Aspire needs them to create the
  SQL Server and Redis containers before the emulator or exp exist, so they are bootstrap inputs that cannot come from exp. They are read
  from the committed, local-only `tooling/src/AppHost/appsettings.Development.json` or from AppHost user secrets, and exp receives the SQL
  password inside the `Endpoints:Database:SQL` override.
- **Configuration seeding**: on start, exp adds every key from the developer-owned, gitignored `sites/exp.arolariu.ro/config.local.json`
  that the emulator does not already hold (label `DEVELOPMENT`), and upserts only the Aspire-owned endpoint keys (databases, blob storage,
  API address, website URL). Values you edit in the exp admin UI or in the emulator therefore survive restarts. Create the file once from
  the committed example, only when the file does not exist yet (an existing file holds your values; this .NET call fails instead of
  replacing it):
  `[System.IO.File]::Copy("$PWD/sites/exp.arolariu.ro/config.local.example.json", "$PWD/sites/exp.arolariu.ro/config.local.json", $false)`,
  or, if you already have a `config.docker.json`, move it instead
  (`Move-Item sites/exp.arolariu.ro/config.docker.json sites/exp.arolariu.ro/config.local.json`, which refuses to replace an existing file;
  `npm run doctor` fails while a leftover `config.docker.json` remains). The AppHost refuses to start without it and names the example file.
  Edit the real values (Clerk keys, and so on) in that file before the first start; afterwards, change them through the exp admin UI.
- **Native website HTTPS**: Aspire runs the website's `next dev --experimental-https` script. On a certificate-free first run, Next.js can
  download/run certificate tooling and install a local CA; confirm that trust-store change before starting. Next.js replaces
  `NODE_EXTRA_CA_CERTS` with the mkcert root in its server process, so the AppHost sets `NODE_USE_SYSTEM_CA=1`: the website's server then
  trusts the operating-system store, which already trusts the API's ASP.NET development certificate (`dotnet dev-certs https --trust`).
- **Website certificate renewal**: right before the website starts, the AppHost issues `sites/arolariu.ro/certificates/localhost.pem` and
  its key from the already-trusted local mkcert CA (`CAROOT`, by default `%LOCALAPPDATA%\mkcert` on Windows) when the certificate is missing
  or within 14 days of expiry. The new pair is written before the old one is replaced, and no trust store is touched (unlike
  `mkcert -install`, which also targets the Java store). If renewal is due but the CA is missing or untrusted, nothing changes and the
  website fails to start with the reason in its console log.
- **Apps as native processes**: exp (Python uvicorn via `AddUvicornApp`), API (.NET via `AddProject`), Website (Next.js via `AddNextJsApp`),
  CV/status (SvelteKit via `AddViteApp`), docs (Docusaurus via `AddJavaScriptApp`). Hot reload preserved.
- **Startup order**: containers → `local-bootstrap` (must exit 0) → exp → `local-identities` → api → website. cv, docs, and status start
  once `npm-install` finishes; every app has an HTTP health check, so green means it actually serves requests.
- **One npm install**: a single `npm-install` resource runs `npm install --no-audit --no-fund` at the repository root for the whole npm
  workspace; the apps do not run their own installers.
- **Cosmos emulator data**: a pinned emulator image and compatible named volume retain data across runs. Bootstrap records completed
  initialization instead of clearing data every time; see [persistent data and explicit reset](#persistent-data-and-explicit-reset).
- **Direct service URLs**: api → `https://localhost:5000`, website → `https://localhost:3000`, exp → `https://127.0.0.1:5002`, cv →
  `http://localhost:4173`, docs → `http://localhost:3100`, status → `http://localhost:3002`. Aspire supplies HTTPS to the API, website, and
  exp. exp binds only the IPv4 loopback, so the AppHost names `127.0.0.1` (a certificate name the development certificate covers) in the
  `EXP_PROXY_URL` it injects; `localhost` would make .NET clients wait about two seconds on the closed IPv6 loopback before falling back.
  Use the resource URL shown by the current dashboard. Selfhost URLs below belong to its separate Compose setup.
- **Aspire dashboard**: live OTel traces / metrics / logs at `https://localhost:17080`.

In Aspire mode, the `infra/Local/{Storage,Backend,Frontend}/docker-compose.yml` files are NOT used — Aspire spawns its own containers
directly.

#### Four-persona development data

Bootstrap loads the fully expanded `alice.json`, `bob.json`, `charlie.json`, and `dmitryi.json` files from its `SeedData` directory as one
coordinated `v4` scenario. `SEED_DATA_DIRECTORY` may override that directory, including through the Aspire host's configuration;
`SEED_MANIFEST_PATH` and a single-file override are no longer supported. A missing, malformed, misowned, or mixed-version persona file
blocks initialization before scenario writes.

| Persona         | Active owned invoices | Merchants | Product lines per invoice | Nominal history | Geography                               |
| --------------- | --------------------: | --------: | ------------------------: | --------------- | --------------------------------------- |
| Bob, inactive   |                     5 |         4 |                      1-10 | 30 days         | One Romanian region                     |
| Charlie, rare   |                    20 |         7 |                      1-20 | 60 days         | Two Romanian regions                    |
| Alice, uncommon |                   300 |       100 |                      2-50 | 365 days        | Three regions across Romania and France |
| Dmitryi, loyal  |                 1,000 |       250 |                     1-100 | 1,095 days      | Romania, France, Germany, Italy, Spain  |

Dmitryi has 18,000 active product lines, with repeated SKUs representing repeat purchases rather than unique products. The complete scenario
has 1,325 active invoices, one additional soft-deleted Alice invoice, and 361 merchants. Sharing does not inflate ownership counts.
Histories use the original persisted UTC anchor rather than moving forward on every restart. Names, purchases, and addresses are fictional;
tax amounts are arithmetically reconciled development examples, not a historical tax-compliance corpus.

The dataset keeps Dmitryi's owner aligned with the website's UUIDv5(DNS, email) contract, bounds day-zero checkout times at midnight for
deterministic retries, and supplies three readable synthetic PNG receipt previews linked to their actual invoice baskets and totals.
Category values must be numeric members of the corresponding invoice, merchant, or product enum.

Existing `v1`, `v2`, and `v3` initialization receipts are deliberately not upgraded automatically. Export data you need, then use the
existing confirmed **Reset local data** action if you intend to erase the owned local Cosmos, storage, and SQL user data and adopt `v4`.
Otherwise preserve the old store and use the matching code/fixture version. Normal startup never merges or overwrites it.

#### Persistent data and explicit reset

All five Aspire infrastructure images are pinned by immutable digest and paired with explicit versioned volume names:

| Service           | Image release                | SHA-256 digest                                                     | Data volume                       |
| ----------------- | ---------------------------- | ------------------------------------------------------------------ | --------------------------------- |
| Cosmos            | `EN20261008`                 | `4535ddbd27bba762f3e068f7585feb0022a2559ceccc9394b23aa38d91d77c38` | `arolariu-cosmos-data-en20261008` |
| SQL Server        | 2022 CU27+GDR, `16.0.4305.5` | `cf8f0ab2ebe61feec2eed2629061a07d247f791c2a8ddda74a4ac9f06a291718` | `arolariu-mssql-data-16.0.4305.5` |
| Azurite           | `3.35.0`                     | `647c63a91102a9d8e8000aab803436e1fc85fbb285e7ce830a82ee5d6661cf37` | `arolariu-azurite-data-3.35.0`    |
| Redis             | `8.6.3`                      | `4d25e2fe601f7ffaeb4437cb6ced3518bc36edf34ebe98863c80836943d94529` | `arolariu-redis-data-8.6.3`       |
| App Configuration | `1.2.0`                      | `f84ca52fcf51aab3bad8a0363198c161e8a79eb41712d27779f6e0eb777c7000` | `arolariu-appconfig-data-1.2.0`   |

The corresponding C# constants include the release in their identifiers: `CosmosDataVolumeEn20261008`, `SqlDataVolumeV16_0_4305_5`,
`AzuriteDataVolumeV3_35_0`, `RedisDataVolumeV8_6_3`, and `AppConfigurationDataVolumeV1_2_0`. Cosmos, Azurite, and Redis retain their
previously validated image releases. SQL uses the explicitly selected
[CU27 security update](https://support.microsoft.com/en-us/help/5126934): the older cached SQL manifest was no longer published by MCR and
would fail a clean pull.

The new SQL, Azurite, and Redis volume names deliberately select fresh stores on the next Aspire start. The old `arolariu-mssql-data`,
`arolariu-azurite-data`, `arolariu-redis-data`, and archived `arolariu-cosmos-data` volumes remain untouched; nothing is renamed, copied, or
deleted automatically. Selfhost's separate volumes and images are unchanged. Reverting the declarations selects the old names again but does
not migrate data written to the newer volumes.

Cosmos's physical volume name is unchanged. If it already contains a completed initialization receipt while the new Azurite volume is empty,
ordinary startup will not recreate seed scans or copy custom blobs from the old storage volume. Plan preservation/copying separately, or use
the confirmed **Reset local data** command only if clearing the current Cosmos/SQL/storage user data and local configuration, and restoring
the complete scenario, is intentional. No automatic reset or migration resolves this mixed-store state.

The older initialized emulator state was readable with the May image but failed with the October image's queries and feeds
(`500 unknown type of jsonb container`). Fresh October storage works and persists across container recreation. Rebuilding only the logical
Cosmos database did not repair that engine-state incompatibility. An image upgrade therefore requires a deliberate compatibility and
data-preservation decision; do not silently reuse an incompatible volume, rotate to empty storage, or delete an old volume.

On first use, Bootstrap stores an initialization receipt in `primary/local-development`, partitioned by `/id`. Its `invoice-scenario` record
keeps the manifest version, original UTC anchor date, and completion state. Missing seed items/scans are created without overwriting
existing data, and queues are not cleared. Interrupted initialization resumes with the same date; completed initialization leaves edited or
deleted seed records alone. A changed fixture version requires an explicit preservation/reset decision instead of automatic reseeding.

To intentionally start again, open the Aspire dashboard's **local-bootstrap** resource actions and choose **Reset local data**. Read and
accept the confirmation only after exporting anything you need and stopping external clients that write directly to these services. The
command is local Development/run-mode only; headless invocations without interactive confirmation fail closed.

| Owned service | Data removed                                                         | Preserved or restored                                                                                                        |
| ------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `cosmos`      | Every user database, container, document, and initialization receipt | Restore `primary`, invoice/merchant partition contracts, and the four-persona seed.                                          |
| `storage`     | Every blob container/blob, queue/message, and table/entity           | Keep service configuration/CORS; restore invoice scans/container and the empty analysis queue.                               |
| `mssql`       | Every non-system user database, schema, and row                      | Keep system databases/server configuration/logins; recreate `arolariu-sql` and its existing `AuthDbContext` Identity schema. |
| `appconfig`   | Every current value under label `DEVELOPMENT`, including edits       | exp re-seeds the store from `config.local.json` and the Aspire-owned endpoints when it restarts.                             |

Before stopping writers or deleting anything, reset requires the captured native containers to be running with their own allocated
endpoints. It rechecks their physical container identities before each store/initialization/resumption phase; unavailable or replaced
instances cannot authorize deletion through retained loopback ports. Shutdown attempts every writer even if another stop fails.

exp, local Identity, the API, the website, and any active/pending initializer are quiesced before deletion. Prerequisites are provisioned
explicitly, then a new Bootstrap execution must finish successfully before exp restarts (re-seeding the configuration store), followed by
Identity, the API, and the website, each passing fresh health checks. The `appconfig` clear uses the emulator's anonymous REST API on the
captured loopback port and only touches label `DEVELOPMENT`; it removes the current values, not the emulator's revision history. Independent
sites, Redis, selfhost resources, and the legacy Cosmos volume are not cleared. Named volumes and database-engine files are not reformatted
or deleted. Identity schema creation is part of confirmed reset only; ordinary startup and authentication policies are unchanged, and
existing stores are not automatically migrated.

The five-minute operation budget starts only after confirmation succeeds; reading the dialog does not consume destructive-work time. exp and
local Identity are restarted after the configuration is cleared so both reload the re-seeded values. Immediately before each clearing phase,
and again before the initializer runs, the reset re-proves that no writer is Starting or Running and that none has launched since shutdown
was confirmed, even one that already finished: a resource still `Waiting` on infrastructure can launch by itself mid-reset, and the reset
fails rather than clear under a live writer. Local Identity reads its JWT settings from exp once at startup without retrying (it only starts
after exp is healthy), so restart it after editing them. Failures report the phase, affected resource, and safe provider type/status/error
codes without exposing raw provider messages or credentials; a cleanup failure retains the original failure details separately.

Reset is serialized, bounded, and not transactional across stores. Cancellation or failure can leave data partially cleared; writers are not
automatically resumed against that state. Inspect the failed phase and explicitly retry after fixing the cause. If writer shutdown could not
be confirmed, stop the AppHost before continuing. Reset is not a repair for arbitrary raw-volume/image incompatibilities.

#### Tooling structure and extension points

`tooling\src\AppHost\Program.cs` verifies the developer-owned seed file exists before calling `LocalApplication.Compose`. Composition
registers native resources and callbacks without starting applications or writing configuration/certificates. Capability slices configure
their own resources: `Infrastructure\Sql` owns connection settings/readiness, `Infrastructure\Storage` owns Azurite readiness/retry
integration, `Infrastructure\Configuration` owns the App Configuration emulator, and `Applications\Exp` owns the exp resource and its seed
overrides. Cross-capability references, endpoint expressions, and startup waits live together in `LocalApplication`; graph tests call this
production entry point. `RepositoryLayout` anchors project/config paths to the AppHost directory, independent of shell cwd.

Extend an existing slice or add a focused native builder extension for a new capability, then wire its references/waits explicitly and add
graph tests. The isolated native reset fixture shares only `WireStartupDependencies`, keeping its own test volumes and controlled HTTP
processes. Use Aspire's resource builders and typed handle bundles, not a parallel registry or generic repository framework. Shared
[`tooling\Directory.Build.props`](../../tooling/Directory.Build.props) owns the compiler, analyzer, style, and documentation policy for all
tooling projects. Production uses recommended analysis and XML documentation; `.Tests` projects select the fixed framework-default analysis
without XML documentation by project name during early MSBuild evaluation. SDK declarations and resource-specific settings remain in each
project. See the [tooling build and package policy](../../tooling/README.md#build-and-package-policy) for the ownership boundaries.

The Aspire-independent `LocalDevelopment.Data` library owns scenario validation/materialization, provider mutations, and clear/restore
operations including existing Identity schema restoration. AppHost retains reset confirmation, native-target authorization, repeated
live-instance checks, and process sequencing. Bootstrap remains the guarded command and owns SDK client lifetime, cancellation, and the
canonical four `SeedData` JSON content files. Data.Tests links those files rather than duplicating them. Identity remains an independent
persona/token executable. AppHost and Bootstrap reference Data; no helper depends on the other helper.

Data exposes static `NoSqlDataProvider`, `SqlDataProvider`, and `StorageDataProvider` entry points; NoSQL currently uses Cosmos DB.
`LocalDevelopment.Common.Http.Resilience` supplies the dependency-free named retry contract and executor shared by AppHost and Data. Data
configures provider-specific policies; existing attempts, delays, cancellation, and logging behavior are preserved. See
[tooling project ownership](../../tooling/README.md#project-ownership) for extension points.

Source projects live under `tooling\src`; root launch commands are unchanged. Each production project has an owning MSTest project:

```powershell
dotnet test tooling\tests\AppHost.Tests\AppHost.Tests.csproj
dotnet test tooling\tests\LocalDevelopment.Bootstrap.Tests\LocalDevelopment.Bootstrap.Tests.csproj
dotnet test tooling\tests\LocalDevelopment.Common.Tests\LocalDevelopment.Common.Tests.csproj
dotnet test tooling\tests\LocalDevelopment.Data.Tests\LocalDevelopment.Data.Tests.csproj
dotnet test tooling\tests\LocalDevelopment.Identity.Tests\LocalDevelopment.Identity.Tests.csproj
```

Opt-in SDK persistence, pagination, and reset tests now run in Data.Tests. Native reset lifecycle acceptance remains in AppHost.Tests;
follow the [isolated acceptance procedure](../../tooling/README.md#opt-in-local-data-acceptance), never developer/selfhost volumes.

The seed file is developer-owned and read-only to the AppHost: it never writes configuration files, and exp seeds the emulator from it.
Bootstrap forwards graceful-shutdown cancellation and checks it between initialization phases. Completed writes are not rolled back; the
receipt allows create-only recovery on the next start. Forced process termination cannot guarantee cooperative cleanup. The explicit-reset
and certificate-trust checkpoints above still apply.

Azurite's initial readiness event performs idempotent CORS/container/queue provisioning. If provisioning fails, native health polling
retries only that failed work, with six attempts and the existing backoff per operation per poll. Storage remains unhealthy while recovery
is pending or failing; a successful registration is not provisioned again. Recovery does not rerun scenario deletion or seed operations.

Unix process-level coverage sends SIGTERM to the real Bootstrap executable while a synthetic loopback storage response is pending. It
verifies cooperative exit code `1`, a cancellation diagnostic, and no subsequent queue operation; an unhandled control process verifies
native signal termination separately.

### Mode 2: Selfhost (advanced — `npm run dev:selfhost -- --engine <rancher|podman>`)

Everything containerized via the selected Rancher Desktop or Podman Desktop Compose provider, including apps. Used for:

- Auditing container behavior
- CI parity validation
- Testing deploy-mock-of-prod configurations

The Selfhost flow is the rest of this README. It starts the Management + Storage + Backend + Frontend Compose stacks (the Storage stack runs
with `--profile selfhost` to include the containerized exp service). Docker Desktop is deprecated and is not a supported local runtime for
this repository.

---

## Selfhost mode — full setup

This repository contains a complete containerized development environment for the arolariu.ro project. The setup uses an engine-aware
Compose wrapper to orchestrate multiple containers organized in logical groups (Management, Storage, Backend, Frontend), allowing developers
to run the entire stack locally with Rancher Desktop or Podman Desktop.

## Architecture

The local environment is organized into four main container groups:

1. **Management** — Traefik reverse proxy with dashboard, plus the Healthchecks dashboard

2. **Storage** — Data persistence and configuration
   - `exp.arolariu.ro` — experimentation / config proxy (serves all runtime config from the App Configuration emulator)
   - Azure App Configuration emulator (`appconfig`, the only store of configuration)
   - Microsoft SQL Server (auth database)
   - CosmosDB vNext emulator (invoice document store)
   - Azurite (blob storage emulator)
   - Redis cache

3. **Backend** — `sites/api.arolariu.ro` containerized API service

4. **Frontend** — `sites/arolariu.ro` containerized Next.js website

### Service dependency flow

```
Frontend (localhost:3000)  →  exp (http://exp:8080)  ←  Backend (localhost:5000)
     ↓                            ↓                        ↓
   Clerk Auth               appconfig emulator         CosmosDB / SQL / Azurite
```

The API and website fetch their indexed runtime configuration from the exp service. Each consumer applies its own typed cache/refresh
behavior; application containers do not embed the environment-specific values in source.

## Prerequisites

- **Rancher Desktop** in Moby/dockerd mode, or **Podman Desktop** with `podman compose`
- Docker Desktop is deprecated and is not a supported local runtime for this repository
- **Node.js** 24.15.0+ on the 24.x line, or ≥ 26, and **npm** ≥ 11 (runs the repository CLI, including Azurite blob container init)
- **.NET 10 SDK** (start runs the `tooling/src/LocalDevelopment.Bootstrap` storage step with `dotnet run`)
- **Git** (to clone the repository)
- `MSSQL_SA_PASSWORD` environment variable for the local SQL Server container. Keep it in your shell/session environment only; do not commit
  it to `.env` files, launch profiles, or source control.
- 4GB+ RAM available for containers
- 10GB+ of free disk space
- _(Optional)_ **mkcert** installed separately for browser-trusted selfhost HTTPS. Without it, startup continues with Traefik's default
  self-signed certificate.

## Getting Started

### 1. Clone and install

```bash
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro
npm install
```

### 2. Decide whether to use trusted local HTTPS certificates

The startup script never installs the `mkcert` executable. If `mkcert` is already available and the selfhost certificates are missing,
startup runs `mkcert -install` and generates a `*.localhost` certificate for Traefik. That command changes the local trust store, so
acknowledge that security-sensitive effect before the first run.

- **With mkcert installed and approved**: the local CA and certificates are created, then reused from `Management/certs/`.
- **Without mkcert**: startup continues and Traefik uses its default self-signed certificate.
- **To install mkcert**: follow its upstream installation guide separately; dependency installation is not part of repository startup.

Certificates in `Management/certs/` are gitignored.

### 3. Create local config files

The exp service seeds the App Configuration emulator from a local, gitignored file with your values:

```bash
cd sites/exp.arolariu.ro
# -n never overwrites an existing config.local.json, which holds your values.
cp -n config.local.example.json config.local.json
# Edit config.local.json with your real values (Clerk keys, etc.)
```

If you already have a `config.docker.json` from an earlier setup, move it instead: `mv -n config.docker.json config.local.json`. It is the
same shape, nothing reads `config.docker.json` any more, and `npm run doctor` flags a leftover copy.

The frontend needs no Clerk file for Docker Compose. The Clerk publishable key comes from exp's build-time document and the Clerk secret
from its run-time document, so keep both in `config.local.json` (`Auth:Clerk:PublishableKey` and `Auth:Clerk:SecretKey`).

The frontend image build needs no file of its own. Once exp is ready, `npm run dev:selfhost` reads the public build values (`SITE_ENV`,
`SITE_NAME`, `SITE_URL`, and the Clerk publishable key) from `http://localhost:5002/api/v1/build-time?for=website&label=DEVELOPMENT` — the
`Site:*` and `Auth:Clerk:PublishableKey` entries of `config.local.json` — and hands them to the Frontend Compose build. The start retries
while exp is still seeding and fails before the Frontend stack builds when a value is missing, blank, or multi-line.

This file is gitignored — it will never be committed. `npm run dev:selfhost` checks that `config.local.json` exists as a file before
starting any stack. Otherwise Docker Compose and podman-compose would create the missing exp bind source as a directory.

The seed file is mounted into exp read-only, never baked into its image. On start, exp adds every key the emulator does not already hold
(label `DEVELOPMENT`), so values you change through the admin UI survive restarts. It holds host-perspective values (`localhost:<port>`):
the Storage Compose file gives exp `EXP_SEED_OVERRIDE__Endpoints__*` variables that upsert the SQL, Cosmos, Blob, and API endpoints with
service names on every start, exactly as the AppHost does for Aspire. The SQL password in the override is your `MSSQL_SA_PASSWORD`; because
exp upserts the override on every start, the emulator volume holds the current local SQL password at rest (like the SQL container's own
environment) and follows a password change on the next start. SQL Server keeps the `sa` password it was first initialised with, so exp
publishing a different `MSSQL_SA_PASSWORD` does not verify it: the SQL bootstrap step then fails loudly, and restoring the original value
and starting again (exp re-applies it) recovers. The `appconfig` emulator stores its data in the named volume
`arolariu-selfhost-appconfig-1.2.0`; `dev:selfhost:stop` preserves it. Exp starts after the emulator and retries (`restart: on-failure:10`)
because the distroless emulator image has no shell for a Compose healthcheck. Exp listens on unprivileged port 8080 internally (host port
5002 is unchanged). Its image probe is liveness; the selfhost Compose probe uses `/api/ready`, which checks configuration readability, not
upstream storage or identity-service availability.

Selfhost SQL and Cosmos now store data in the named volumes `arolariu-selfhost-mssql-data` and `arolariu-selfhost-cosmos-data`. These are
separate from Aspire's existing volumes; adding these mounts does not migrate old container-layer data or repair an existing database.
Preserve old containers and obtain a separate migration approval if their data must be moved. Ordinary Compose `down` preserves these named
volumes; never add volume deletion or pruning implicitly. SQL health and bootstrap use `mssql-tools18`, retain the local
self-signed-certificate policy and take passwords only from environment.

The selfhost wrapper refuses start and stop reconciliation if existing `mssql` or `cosmosdb` containers are not attached to these exact data
volumes. It leaves those containers intact; preservation or migration requires separate approval.

### 4. Start the environment

Aspire and selfhost have different data effects. Aspire initializes its scenario once and exposes an explicit dashboard reset; selfhost
performs provisioning without either operation.

```bash
npm run dev:selfhost -- --engine rancher
npm run dev:selfhost -- --engine podman
```

PowerShell example:

```powershell
$env:MSSQL_SA_PASSWORD = "<local strong password>"
npm run dev:selfhost -- --engine rancher
```

The startup process:

1. Starts Management containers (Traefik, Healthchecks)
2. Starts Storage containers (SQL, CosmosDB, Azurite, Redis, **exp**) detached
3. Waits a fixed ten seconds before invoking storage/bootstrap steps; this is not a Compose health-readiness gate
4. Provisions the SQL schema and Cosmos (each retried every 5 seconds, up to 13 attempts, while its service starts) and Azurite, then runs
   the .NET `LocalDevelopment.Bootstrap --ensure-storage-only` storage step
5. Starts the Backend and Frontend Compose projects detached

The root wrapper then exits while Compose keeps running. Use Compose `ps`, health status, and logs to establish readiness; container
existence alone is not sufficient.

### Accessing Services

| Service               | URL                              | HTTPS URL                    | Notes                                                                            |
| --------------------- | -------------------------------- | ---------------------------- | -------------------------------------------------------------------------------- |
| **Website**           | http://localhost:3000            | https://website.localhost    | Auth via Clerk                                                                   |
| **API Health**        | http://localhost:5000/health     | https://api.localhost/health | Shows dependency status                                                          |
| **exp Health**        | http://localhost:5002/api/health | —                            | Config service diagnostics                                                       |
| **exp Admin**         | http://localhost:5002/admin      | —                            | Config editor (local only)                                                       |
| **CosmosDB Explorer** | http://localhost:1234            | —                            | vNext emulator data explorer                                                     |
| **Azurite Blobs**     | http://localhost:10000           | —                            | Blob storage (public read)                                                       |
| **SQL Server**        | localhost:8082                   | —                            | User: `sa`; password comes from shell variable `MSSQL_SA_PASSWORD`               |
| **Redis**             | localhost:6379                   | —                            | Local password authentication is enabled; use the injected runtime configuration |
| **Traefik Dashboard** | http://localhost:8080            | https://traefik.localhost    | Reverse proxy routes                                                             |

### How config flows locally

The full protocol, freshness, and failure behavior are in [How configuration works](../../docs/configuration/README.md).

1. **exp** seeds the `appconfig` emulator from `config.local.json` at startup (adding only missing keys), then loads every key from the
   emulator
2. **API** reads its run-time and build-time documents from `http://exp:8080/api/v1/run-time?for=api` and `/build-time?for=api` through
   `EXP_PROXY_URL` at startup, and refuses to start if exp stays unreachable or a required key is missing
3. **API** then re-reads the run-time document every `refreshIntervalSeconds` (300 by default) and swaps changed values into the running
   process with no restart; only `Endpoints:Observability:Telemetry` needs an API restart
4. **Website** reads its run-time document from `http://exp:8080/api/v1/run-time?for=website` through `EXP_PROXY_URL` at startup and keeps
   it live: a read older than the interval is answered from the snapshot while one background refresh runs, and a failed refresh keeps the
   last values
5. **Feature flags** use the per-key TTL cache (300 seconds unless exp declares another interval), keep the last known value when exp is
   unavailable, and are off until their first successful fetch
6. Changes via the **admin UI** become visible to a running API or website within about two refresh intervals; the admin page's **Connected
   clients** table shows which clients are reading from exp

### Changing config at runtime

Open http://localhost:5002/admin to view and edit config values. Edits are written to the `appconfig` emulator, so they persist across
container restarts and `dev:selfhost:stop`/`start`; editing `config.local.json` later does not overwrite a key the emulator already holds.
The exception is the five infrastructure keys the Storage Compose file overrides (`Endpoints:Service:Api`, `Endpoints:Storage:Blob`,
`Endpoints:Database:SQL`, `Endpoints:Database:NoSQL`, and `Site:Url`): exp upserts them on every start, so an admin edit to one of them
reverts on the next restart. Consumers may retain a value until its current refresh interval expires, feature flags included; exp caches its
own reads for the same interval, so a change can take up to twice that long to reach a page. To see a change in seconds under Aspire, set
`EXP_CONFIG_REFRESH_INTERVAL_SECONDS=30` in the shell before `npm run dev`; selfhost reads it from `infra/Local/Storage/docker-compose.yml`.

## Container runtime engines

### Rancher Desktop engine

Rancher Desktop is a supported Docker Desktop replacement for local development.

Required setup:

1. Install Rancher Desktop.
2. Select the Moby/dockerd container engine for the first supported migration path.
3. Ensure Docker Desktop is stopped.
4. Verify Rancher owns the Docker-compatible CLI:

```powershell
docker version
```

The output must identify Rancher Desktop or a Rancher-managed backend, not Docker Desktop.

Run selfhost:

```powershell
npm run dev:selfhost -- --engine rancher
npm run dev:selfhost:stop -- --engine rancher
```

Run Aspire:

```powershell
npm run dev:aspire -- --engine rancher
```

Rancher Desktop runs Aspire through its Moby/Docker-compatible backend, so the effective Aspire runtime value is `docker`. Rancher Desktop
is selected through its Moby/Docker-compatible backend; Aspire/DCP sees this as `docker`, not as a separate `rancher-desktop` runtime.
Ensure your editor process can find the selected runtime on PATH before using VS Code F5 profiles; the repository launch profiles do not
hardcode OS-specific install paths.

Docker Desktop is not a supported runtime for this repository.

Rancher Desktop and a running Podman machine cannot be active together on Windows: the Podman machine registers the Docker-compatible pipe
that Rancher's socket proxy needs, and Rancher's engine then fails to start (its log shows the socket proxy exiting in a loop). Stop the
Podman machine with `podman machine stop` before starting Rancher.

Selfhost builds a missing image while it starts the stack, and that build cannot receive a feed-policy secret. On a network that only allows
your organization's package feeds, build the image first with the repository's builder, which accepts `AROLARIU_CONTAINER_NPM_CONFIG`,
`AROLARIU_CONTAINER_PIP_CONFIG` and `AROLARIU_CONTAINER_NUGET_CONFIG` (see [infra/containers/README.md](../containers/README.md)), and tag
it with the name Docker Compose expects (`arolariu-storage-exp`, `arolariu-backend-api`, `frontend-website`); `up` then reuses it. For
example: `npm run containers:build -- --engine rancher --target exp`, then `docker tag arolariu-exp:latest arolariu-storage-exp:latest`. The
API and website images take the arguments in their Compose `build.args`.

An image that already exists is reused as is, so selfhost does not pick up source changes to exp or the API by itself: after changing
either, rebuild it (`npm run containers:build -- --engine <engine> --target exp` or `--target backend`, then re-tag as above) or remove the
old image, and start again. The Frontend is the exception: exp's public build values are baked into its image, so `dev selfhost start` reads
them from exp and runs `up -d --build` for it every time. With unchanged values and sources the engine's layer cache makes that a no-op; on
a network that only allows your organization's package feeds, run `npm run containers:build -- --target frontend` first so its layers are
cached.

### Podman Desktop engine

Podman Desktop is a supported Docker Desktop replacement for local development.

Required setup:

1. Install Podman Desktop.
2. Create and start a Podman machine.
3. Enable or install a Compose provider so `podman compose version` succeeds.
4. Ensure Docker Desktop is stopped.

Verify:

```powershell
podman --version
podman compose version
```

If `podman compose version` reports a provider under `C:\Program Files\Docker\...`, install `podman-compose` and point Podman at it:

```powershell
python -m pip install --user podman-compose
$env:PODMAN_COMPOSE_PROVIDER = "<path-to-podman-compose.exe>"
```

Run selfhost:

```powershell
npm run dev:selfhost -- --engine podman
npm run dev:selfhost:stop -- --engine podman
```

Run Aspire:

```powershell
npm run dev:aspire -- --engine podman
```

All Podman selfhost commands go through `podman`; they must not call Docker Desktop.

Two Podman-on-Windows limits surface in selfhost; neither is caused by the repository:

- **Privileged ports.** The rootless Podman machine refuses Traefik's host port 80 (`rootlessport cannot expose privileged port 80`). Lower
  the VM's limit for the session with `podman machine ssh "sudo sysctl -w net.ipv4.ip_unprivileged_port_start=80"`; it resets when the
  machine restarts. Switching the machine to rootful would hide your existing rootless images and volumes, so do not use it as the fix.
- **`build:` services.** `podman-compose` 1.5.0 treats a Windows context path such as `C:\...` as a git URL and drops `-f`, so the exp, API
  and website images fail with `no Containerfile or Dockerfile specified`. Build each image with the repository's builder and tag it with
  the name Compose expects, and `up` reuses it instead of building: `npm run containers:build -- --engine podman --target exp`, then
  `podman tag localhost/arolariu-exp:latest localhost/arolariu-storage_exp:latest`. The API and website images are named
  `arolariu-backend_api` and `frontend_website`; build them with the arguments in their Compose `build.args`, and take the website's public
  values from the running exp (`GET http://localhost:5002/api/v1/build-time?for=website` with the header `X-Exp-Target: website`).

### Ad hoc Compose spin-ups

Use the runtime wrapper instead of calling Docker Desktop:

```powershell
npm run containers:compose -- --engine rancher --file infra/Local/Storage/docker-compose.yml -- up -d
npm run containers:compose -- --engine podman --file infra/Local/Storage/docker-compose.yml -- up -d
```

Every command uses the selected engine adapter. The helper does not support `--engine docker`.

### Standalone configuration store (no Aspire, no selfhost)

`npm run dev:exp` needs an App Configuration emulator on `localhost:8483`. Start only the emulator with `npm run dev:config-store`, or pick
the engine explicitly (the script takes it from `AROLARIU_CONTAINER_ENGINE` or your persisted local tooling configuration):

```powershell
npm run containers:compose -- --engine podman --file infra/Local/ConfigStore/docker-compose.yml -- up -d
```

Then run `npm run dev:exp`. exp seeds the emulator from `sites/exp.arolariu.ro/config.local.json` on every start and keeps your admin edits.
The standalone store uses its own volume, `arolariu-standalone-appconfig-1.2.0`, and port 8483, so stop it before starting Aspire or
selfhost with `npm run dev:config-store:stop`. Both scripts select the engine the same way (`AROLARIU_CONTAINER_ENGINE` or your persisted
local tooling configuration) and neither takes `--engine`, so after an explicit `--engine podman` start stop the store with the same engine:
`npm run containers:compose -- --engine podman --file infra/Local/ConfigStore/docker-compose.yml -- down`. Stopping keeps the named volume,
and so your values.

## Stopping the Environment

```bash
npm run dev:selfhost:stop -- --engine rancher
npm run dev:selfhost:stop -- --engine podman
```

The stop wrapper runs Compose `down` for every project without `--volumes`. Storage keeps `--profile selfhost`, matching start, so the
profile-gated `exp` container is removed and the shared `arolariu-network` can be deleted. Named SQL Server, Cosmos, Azurite and Redis
volumes survive ordinary teardown. The wrapper refuses to reconcile legacy SQL/Cosmos containers without their intended volumes; do not
bypass that guard with direct Compose removal.

## HTTPS via Traefik + mkcert

The local stack uses Traefik as a reverse proxy. When approved and available, `mkcert` supplies browser-trusted certificates for
`*.localhost`; otherwise Traefik falls back to its default self-signed certificate.

### How it works

```
Browser ──HTTPS──▸ Traefik (:443) ──HTTP──▸ website (:3000)
                       │                   api (:8080)
                       │                   cosmosdb (:8081)
                       │                   ...
                       ▼
            mkcert local CA ──▸ certs/local-cert.pem
                               certs/local-key.pem
```

1. On the approved first trusted-certificate run, `mkcert -install` installs a local Certificate Authority into the OS/browser trust store
2. A wildcard certificate for `*.localhost` is generated and mounted into Traefik
3. Traefik's **file provider** loads the cert via `traefik/dynamic/tls.yml`
4. `npm run dev:selfhost` generates the HTTPS routers into `traefik/dynamic/selfhost-services.yml` (each with `tls: {}`) and the stop action
   removes the file; Traefik presents the mkcert cert. Compose `traefik.*` labels are not read because there is no Docker provider
5. HTTP→HTTPS redirect is enabled on the `:80` entrypoint

### Available HTTPS routes

| Route                            | Service                |
| -------------------------------- | ---------------------- |
| `https://website.localhost`      | Next.js website        |
| `https://api.localhost`          | .NET API               |
| `https://traefik.localhost`      | Traefik dashboard      |
| `https://health.localhost`       | Healthchecks dashboard |
| `https://cosmosdb.localhost`     | CosmosDB emulator      |
| `https://azurite-blob.localhost` | Azurite blob storage   |

### Why not Let's Encrypt ACME?

ACME requires a publicly resolvable domain — `*.localhost` never resolves externally. The `mkcert` approach gives browser-trusted certs
without needing a real domain, DNS, or public internet access.

### OS compatibility

| OS                | `*.localhost` DNS                    | HTTPS routes                                                                                |
| ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------------- |
| **macOS / Linux** | ✅ Resolves automatically (RFC 6761) | Work out of the box                                                                         |
| **Windows**       | ❌ Does not resolve subdomains       | Use direct `localhost:PORT` URLs, or add entries to `C:\Windows\System32\drivers\etc\hosts` |

Windows hosts file entries are optional and require administrator approval:

```
127.0.0.1  traefik.localhost website.localhost api.localhost health.localhost
```

> Use: Add-Content -Path "C:\Windows\System32\drivers\etc\hosts" -Value "`n# arolariu.ro local development (Traefik HTTPS)`n127.0.0.1
> traefik.localhost website.localhost api.localhost health.localhost cosmosdb.localhost azurite-blob.localhost" -Encoding ASCII

### Regenerating certificates

Confirm the trust-store and certificate-file changes before regenerating:

```bash
cd infra/Local/Management/certs
mkcert -key-file local-key.pem -cert-file local-cert.pem "localhost" "*.localhost"
npm run dev:selfhost:stop -- --engine rancher
npm run dev:selfhost -- --engine rancher
```

## Troubleshooting

| Issue                   | Solution                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Port conflicts          | Ensure ports 80, 443, 8080, 1234, 3000, 5000, 5002, 6379, 8081, 8082, 8483, and 10000–10002 are free                                  |
| `exp` not starting      | Check `config.local.json` exists and is valid JSON, and that the `appconfig` container is running (exp retries up to 10 times)        |
| Clerk auth errors       | Verify `Auth:Clerk:PublishableKey` and `Auth:Clerk:SecretKey` in `config.local.json` match your Clerk dashboard                       |
| Scan images not loading | Ensure the current selfhost bootstrap configured Azurite CORS and the required container                                              |
| Invoice creation fails  | Check CosmosDB containers exist with correct partition keys                                                                           |
| API health unhealthy    | Use the root application logs first, then inspect the owning Storage or Management Compose project for the first unhealthy dependency |
| Container build stale   | Use `npm run containers:compose -- --engine rancher --file infra/Local/Backend/docker-compose.yml -- up -d --build --force-recreate`  |

### Viewing logs

```bash
npm run dev:selfhost:logs -- --engine rancher
npm run dev:selfhost:logs -- --engine podman
```

The root logs action tails only the selfhost application containers (`exp`, API, and website). For SQL, Cosmos, Azurite, Redis, or Traefik,
run the `containers:compose` wrapper with the owning Compose file and an exact `ps`/`logs` operation.

## Contributing

See the main [CONTRIBUTING.md](../../CONTRIBUTING.md) file for details.

# exp.arolariu.ro

Configuration and experimentation service for the arolariu.ro platform.

## Purpose

`exp.arolariu.ro` is the server-to-server source of truth for target-scoped configuration documents and feature-flag state consumed by:

- `sites/api.arolariu.ro`
- `sites/arolariu.ro` (**server context only**)

For the client-side view (value classes, freshness, failure behavior, and how a client identifies itself), read
[How configuration works](../../docs/configuration/README.md).

> **Server-only boundary**: `exp` must never be called from browser JavaScript or any other client-side code. Website integration is limited
> to Server Components, Server Actions, route handlers with server responsibilities, and `server-only` utilities.

## Runtime model

- Platform: Python FastAPI (ASGI)
- Entrypoint: `main.py`
- Versioned route prefix: `/api/v1`
- Unversioned probes: `/api/health`, `/api/ready`
- Container base: `python:3.12-slim` + `uvicorn`

## Architecture overview

```mermaid
flowchart LR
    subgraph RuntimeConsumers[Runtime consumers]
        API[sites/api.arolariu.ro]
        WEBSITE[sites/arolariu.ro<br/>server context only]
    end

    API -->|GET /api/v1/run-time?for=api and /build-time?for=api| EXP[exp.arolariu.ro]
    WEBSITE -->|GET /api/v1/run-time?for=website at startup, then when stale| EXP
    WEBSITE -->|GET /api/v1/config?name=...| EXP

    subgraph ExpRuntime[exp runtime]
        ROUTERS[api/* slices]
        AUTH[security/authz.py]
        CATALOG[config/catalog.py]
        LOADER[config/loader.py]
        TELEMETRY[telemetry/*]
    end

    EXP --> ROUTERS
    ROUTERS --> AUTH
    ROUTERS --> CATALOG
    ROUTERS --> LOADER
    ROUTERS --> TELEMETRY
    AUTH --> TELEMETRY
    LOADER --> TELEMETRY

    subgraph LocalSources[Local mode]
        EMULATOR[App Configuration emulator]
        SEED_JSON[config.local.json seed]
    end

    subgraph AzureSources[Azure mode]
        APP_CONFIG[Azure App Configuration]
        KEY_VAULT[Azure Key Vault references]
    end

    LOADER --> EMULATOR
    SEED_JSON -. seeds at startup .-> EMULATOR
    LOADER --> APP_CONFIG
    APP_CONFIG --> KEY_VAULT
```

## Vertical slice shape

The service keeps source and tests side-by-side directly under the service root:

```text
api/
  admin.py
  admin.test.py
  build_time.py
  build_time.test.py
  common.py
  config.py
  config.test.py
  health.py
  run_time.py
  run_time.test.py
config/
  catalog.py
  catalog.test.py
  emulator.py
  emulator.test.py
  loader.py
  loader.test.py
  settings.py
security/
  authz.py
  authz.test.py
runtime/
  metrics.py
telemetry/
  bootstrap.py
  bootstrap.test.py
  health_policy.py
  health_policy.test.py
  settings.py
  settings.test.py
models.py
main.py
main.test.py
conftest.py
```

- `api/*` owns the public HTTP slices (`health`, `build-time`, `run-time`, `config`) and the operator `admin` UI/API
- `config/*` owns target indexes, configuration loading, the local emulator store and seeding, and shared env-driven runtime settings
- `security/*` owns caller authorization
- `runtime/*` owns process-local diagnostics that are useful for probes but never persisted across restarts
- `telemetry/*` owns OpenTelemetry resource settings, exporter bootstrap, manual spans, custom metrics, and the health-probe telemetry
  suppression policy (`health_policy.py`)
- `models.py` holds the dedicated API/website build-time and run-time contracts plus the single-key config response
- `main.py` is the FastAPI / ASGI composition root
- Slice directories intentionally avoid `__init__.py` so sibling `*.test.py` files stay importable under pytest's importlib mode.

## Contract models

`models.py` intentionally defines separate configuration payloads for each consumer and lifecycle stage:

| Model                    | Purpose                                                |
| ------------------------ | ------------------------------------------------------ |
| `ApiBuildTimeConfig`     | API startup configuration and dependency endpoints     |
| `ApiRunTimeConfig`       | API refresh-time configuration contract                |
| `WebsiteBuildTimeConfig` | Website build/startup server configuration             |
| `WebsiteRunTimeConfig`   | Website server-request configuration including secrets |
| `ConfigValueResponse`    | Single-key metadata-rich response for `/api/v1/config` |

The per-key `/config` endpoint is backed by a registry dictionary in `config/catalog.py`. That registry documents:

- which targets can request a key,
- which documents include the key,
- whether the key is required or optional in each document,
- and how the key should be used safely.

## API contract

### `GET /api/health`

Liveness endpoint used by container and platform probes. The response also includes process-local diagnostics that help explain what the
current worker has done since startup.

```json
{
  "status": "Healthy",
  "environment": "local",
  "timestamp": "2025-01-01T00:00:05+00:00",
  "startedAt": "2025-01-01T00:00:00+00:00",
  "uptimeSeconds": 5.0,
  "hostname": "exp-7f6d5c4b9f",
  "processId": 1,
  "requestsServed": 12,
  "requestsByPath": {
    "/api/health": 3,
    "/api/v1/build-time": 2,
    "/api/v1/run-time": 4,
    "/api/v1/config": 3
  },
  "configKeysLoaded": 17,
  "configLoadCount": 1,
  "lastConfigLoadedAt": "2025-01-01T00:00:00+00:00",
  "configResponsesServed": 9,
  "configValuesServed": 41,
  "configResponsesByEndpoint": {
    "build-time": 2,
    "run-time": 4,
    "config": 3
  },
  "configResponsesByTarget": {
    "api": 3,
    "website": 6
  },
  "configResponsesByCaller": {
    "api-managed-identity-object-id": 3,
    "local:website": 6
  },
  "configResponsesByClient": {
    "api": 3,
    "website-server": 6
  },
  "connectedClients": [
    {
      "name": "api",
      "version": "1.0.0+abc123",
      "instance": "api-host-4242",
      "firstSeenAt": "2025-01-01T00:00:01+00:00",
      "lastSeenAt": "2025-01-01T00:00:04+00:00",
      "requestCount": 3,
      "lastTarget": "api",
      "lastStage": "run-time"
    }
  ],
  "configValuesByTarget": {
    "api": 11,
    "website": 30
  },
  "configValuesByCaller": {
    "api-managed-identity-object-id": 11,
    "local:website": 30
  },
  "configValuesByName": {
    "Endpoints:Service:Api": 5,
    "Auth:JWT:Issuer": 6
  },
  "lastConfigServedAt": "2025-01-01T00:00:04+00:00"
}
```

These counters are intentionally **process-local and ephemeral**. They reset when the worker restarts, which keeps the microservice
stateless while still providing useful live diagnostics. In Azure, `configResponsesByCaller` and `configValuesByCaller` are keyed by the
Easy Auth principal ID; in local/proxy mode they fall back to labels such as `local:website`.

`configResponsesByClient` and `connectedClients` attribute traffic to the **self-asserted** identity a client sends in `X-Exp-Client`,
`X-Exp-Version`, and `X-Exp-Instance` (see [How configuration works](../../docs/configuration/README.md#headers)). The name must match
`^[a-z][a-z0-9-]{1,39}$` or it is recorded as `unknown` (so is the reserved name `other`, which only ever means overflow); at most 32 names
are tracked (further names are counted as `other`) and at most 64 client records are kept. Only requests exp served (answered `2xx`) are
recorded and counted, so rejected or anonymous requests can neither fill the registry nor use up the 32 names; they still appear in the
`config_request` log line. The identity is attribution only: it never changes what a caller may read, and unlike the caller keys above it is
not authenticated. `/api/health` is excluded from Easy Auth, so `connectedClients` is publicly readable: it carries labels and counts only
(no values), and the client-supplied version and instance are whatever the caller asserted. Like `hostname` and `processId` in the same
payload, it is meant for operators, not for decisions.

### `GET /api/ready`

Readiness endpoint. Returns `503` when the service cannot read its current configuration snapshot.

### `GET /api/v1/build-time?for=api|website`

Returns the build-time configuration document for the requested target.

```json
{
  "target": "website",
  "contractVersion": "1",
  "version": "<12-char hash>",
  "config": {
    "Auth:Clerk:PublishableKey": "pk_...",
    "Auth:JWT:Audience": "https://...",
    "Auth:JWT:Issuer": "https://...",
    "Endpoints:Service:Api": "https://...",
    "Endpoints:Storage:Blob": "https://...",
    "Site:Environment": "...",
    "Site:Name": "...",
    "Site:Url": "https://..."
  },
  "refreshIntervalSeconds": 300,
  "fetchedAt": "2025-01-01T00:00:00+00:00"
}
```

The build-time document contains only the keys indexed for startup/build-sensitive behavior. For the website target it carries no secret: it
omits `Auth:JWT:Secret`, `Communication:Email:ApiKey`, and the server-only `Auth:Clerk:SecretKey`, which only the run-time document
delivers. The `arolariu exp env` / `arolariu exp run` launcher reads this document to supply the website's public build inputs.

### `GET /api/v1/run-time?for=api|website`

Returns the runtime configuration document plus feature flags for the requested target.

```json
{
  "target": "website",
  "contractVersion": "1",
  "version": "<12-char hash>",
  "config": {
    "Auth:Clerk:PublishableKey": "pk_...",
    "Auth:Clerk:SecretKey": "sk_...",
    "Auth:JWT:Audience": "https://...",
    "Auth:JWT:Issuer": "https://...",
    "Auth:JWT:Secret": "...",
    "Endpoints:Service:Api": "https://...",
    "Endpoints:Storage:Blob": "https://...",
    "Site:Environment": "...",
    "Site:Name": "...",
    "Site:Url": "https://...",
    "Communication:Email:ApiKey": ""
  },
  "features": {
    "website.commander.enabled": false,
    "website.web-vitals.enabled": true
  },
  "refreshIntervalSeconds": 300,
  "fetchedAt": "2025-01-01T00:00:00+00:00"
}
```

This is the website server's bootstrap call, repeated in the background when the snapshot is older than `refreshIntervalSeconds`. The API
calls it too, with `for=api`, at startup and on every refresh.

```mermaid
sequenceDiagram
    participant Consumer as API / Website server
    participant Router as api/run_time.py
    participant Auth as security/authz.py
    participant Catalog as config/catalog.py
    participant Loader as config/loader.py
    participant Source as Local JSON or Azure App Configuration

    Consumer->>Router: GET /api/v1/run-time?for=website
    Router->>Catalog: resolve target index
    Router->>Auth: authorize_target_request()
    Auth-->>Router: authorized / denied
    alt label given and INFRA=azure
        Router->>Loader: get_config_for_label(label)
    else no label or another mode
        Router->>Loader: get_config()
    end
    alt first load or refresh due
        Loader->>Source: load snapshot
        Source-->>Loader: key/value config
    end
    Loader-->>Router: current snapshot
    Router->>Catalog: resolve runtime config
    Router->>Loader: extract_features()
    Router-->>Consumer: WebsiteRunTimeConfigDocumentResponse / ApiRunTimeConfigDocumentResponse
```

### `GET /api/v1/config?name=<config-key>`

Returns exactly one indexed configuration value plus its ownership and usage metadata.

```json
{
  "name": "Endpoints:Service:Api",
  "value": "https://api.arolariu.ro",
  "availableForTargets": ["website"],
  "availableInDocuments": ["website.build-time", "website.run-time"],
  "requiredInDocuments": ["website.build-time", "website.run-time"],
  "description": "Base URL of the backend API under the Endpoint hierarchy, called by the website from server-only code.",
  "usage": "Website-only. Use this value for server-to-server fetches instead of hard-coding environment-specific API URLs.",
  "refreshIntervalSeconds": 300,
  "fetchedAt": "2025-01-01T00:00:00+00:00"
}
```

`name` is always a configuration key such as `Endpoints:Service:Api` or `Auth:JWT:Secret`. When a key is shared by multiple targets, callers
must also send `X-Exp-Target` so authorization remains explicit. Without it, local and proxy mode return `400`; Azure mode returns `400`
when the caller's identity is allow-listed for more than one of the key's targets.

### Optional `label` query parameter

`/build-time`, `/run-time`, and `/config` accept an optional `label` that selects an App Configuration label. The value is trimmed and
uppercased. Only `DEVELOPMENT` and `PRODUCTION` are honored, and only by Azure App Configuration (`INFRA=azure`), which is label-aware. Any
other value uses the default snapshot (see `EXP_ENVIRONMENT`). A local exp holds one live label, `DEVELOPMENT` (the local emulator), so it
serves its default snapshot for every requested label. Azure label-specific snapshots are cached and refreshed on the same interval as the
default snapshot.

The API always sends `label=PRODUCTION`. The website server sends `PRODUCTION` or `DEVELOPMENT`, derived from `SITE_ENV`. Against a local
exp both receive the same `DEVELOPMENT` values.

### Admin UI (`/admin`)

`api/admin.py` serves an operator configuration editor outside the versioned API:

| Route                         | Purpose                                                 |
| ----------------------------- | ------------------------------------------------------- |
| `GET /admin`                  | HTML configuration editor for human operators           |
| `GET /admin/api/config`       | Reads the configuration, including secret values        |
| `PUT /admin/api/config/{key}` | Writes one configuration value, including secret values |

The editor's **Applies** column says how a change reaches its consumers: _live_ when no target treats the key as build-time (a running
client picks it up within about two refresh intervals), otherwise _restart/rebuild_ followed by the targets that do. Besides the API and the
website, that list can name `local-identities`, the local Swagger identity service, which reads the JWT settings once when it starts. The
**Connected clients** table lists the clients this exp process has seen since it started (name, version, instance, first and last seen,
request count, last target and stage), which is the quickest way to confirm that the API, the website, and the local identity service are
all reading from exp.

These routes read and write configuration, including secret values. Outside Azure mode (`INFRA=local` or `proxy`) they apply no
authentication, so never expose the exp port beyond your machine. In Azure mode they apply a lightweight tenant check implemented in
`api/admin.py`. Any other `INFRA` value (for example a typo such as `locl`) is refused with `500`, so a misspelled mode can never open the
persistent write path. The caller authorization described under "Security model" applies to `/api/v1/*` only.

Outside Azure mode, `PUT /admin/api/config/{key}` writes the value to the local emulator's single label, `DEVELOPMENT`, and refreshes the
snapshot, so the edit survives an exp restart (`persisted: true` in the response; `refreshed: false` means the write committed but the
snapshot refresh failed; the next read retries it, and the admin page shows the row as not applied until then). A body `label` is accepted
only when it names `DEVELOPMENT`; any other label is rejected with `400`, because no reader serves it. The key is spelled the way the
registry or the store already spells it (keys are case-sensitive, so `site:name` edits `Site:Name` instead of creating a second key; a
registered feature flag is always stored as `FeatureManagement:<id>`, the key the run-time document reads), and a blank key or one with
control characters is rejected with `400`. The `value` must be a string, number, or boolean (numbers and booleans are stored as JSON text
such as `true`); an object or array is rejected with `400`. If the emulator cannot be reached the request fails with `500` rather than
editing an in-memory copy. In Azure mode the request must select a label; without one it is rejected with `400`.

## Endpoint access patterns

### Runtime consumers (API + Website)

The API and the website server use different call patterns at runtime:

- **Website server:** the Next.js instrumentation hook calls `GET /api/v1/run-time?for=website&label=<SITE_ENV>` at startup and keeps the
  snapshot in the process (shared by every server bundle layer). The snapshot is live: a read older than `refreshIntervalSeconds` is served
  from the snapshot while one shared background refresh runs, and a failed refresh keeps the last values and retries after 30 seconds. Only
  `Auth:Clerk:SecretKey` is mirrored into the `CLERK_SECRET_KEY` environment variable, because Clerk's SDK reads its secret there once
  (`RUNTIME_ENVIRONMENT_BRIDGE` in `sites/arolariu.ro/src/lib/config/exp/snapshot.ts`); a changed value is logged as needing a restart. Keys
  outside that snapshot, such as the feature flags, use `GET /api/v1/config?name=<key>&label=<SITE_ENV>` with a per-key TTL cache. Because
  exp caches for the same interval, a change can take up to twice that interval to reach a page.
- **API:** `AddExpConfiguration` reads `GET /api/v1/run-time?for=api` and `GET /api/v1/build-time?for=api` at startup (the host does not
  start if exp stays unreachable or a required key is missing), and `ExpRefreshService` re-reads the run-time document every
  `refreshIntervalSeconds` and swaps the changed values in place. Only `Endpoints:Observability:Telemetry` is build-time; changing it is
  logged and turns the API's `exp` health check `Degraded` until the API restarts. The API no longer calls `/api/v1/config`.

| Consumer          | Identity      | Endpoint                                                                       | Authentication                    |
| ----------------- | ------------- | ------------------------------------------------------------------------------ | --------------------------------- |
| API (.NET)        | Backend UAMI  | `/api/v1/run-time?for=api`, `/api/v1/build-time?for=api`                       | Bearer token via Managed Identity |
| Website (Next.js) | Frontend UAMI | `/api/v1/run-time?for=website` (startup, then live), `/api/v1/config?name=...` | Bearer token via Managed Identity |

**API keys** (read at startup; the nine run-time keys are refreshed live every `refreshIntervalSeconds`):

- Run-time: `Auth:JWT:Secret`, `Auth:JWT:Issuer`, `Auth:JWT:Audience`, `Identity:Tenant:Id`, `Endpoints:AI:OCR`, `Endpoints:AI:OCR:Key`,
  `Endpoints:Database:SQL`, `Endpoints:Database:NoSQL`, `Endpoints:Storage:Blob`
- Build-time (applied on restart): `Endpoints:Observability:Telemetry`

**Website whitelisted keys:**

- Kept in the startup `/run-time` snapshot and served by typed readers, never copied into environment variables: `Auth:JWT:Secret`,
  `Auth:JWT:Issuer`, `Auth:JWT:Audience`, `Communication:Email:ApiKey` (optional), `Endpoints:Service:Api`, `Endpoints:Storage:Blob`. The
  one exception is `Auth:Clerk:SecretKey`, which is also mirrored into `CLERK_SECRET_KEY` for Clerk's SDK.
- Fetched on demand through `/config` with a TTL cache: the `website.commander.enabled` and `website.web-vitals.enabled` feature flags, plus
  the same three keys in a process whose startup snapshot is not loaded yet. An exp failure rejects the read; it is never answered with an
  empty value (only an explicitly empty `Communication:Email:ApiKey` means email is disabled).

### Infrastructure identity

The Infrastructure UAMI (the CI/CD identity) is allow-listed in exp's Easy Auth `allowedPrincipals` and granted access to both `api` and
`website` targets via `EXP_CALLER_INFRA_IDS`. `arolariu exp env` / `exp run` use it (as `AzureCliCredential` in CI) to read
`/api/v1/build-time?for=website` for the website's public build inputs. The `official-website-build` workflow runs `exp env` in its test and
build jobs, so its CI identity must be listed there, and both labels must hold `Site:Environment`, `Site:Name`, `Site:Url`, and
`Auth:Clerk:PublishableKey`.

The retired `generate env` task and the website `.env` file no longer exist; `exp env` / `exp run` are the only local path to those values.

### Local Docker consumers

In local Docker mode (`INFRA=local`), exp runs without Easy Auth. Authorization falls back to query-parameter validation and optional
shared-token auth via `EXP_LOCAL_SHARED_TOKEN` / `X-Exp-Local-Token`.

| Consumer          | Endpoint                                                  | Authentication                 |
| ----------------- | --------------------------------------------------------- | ------------------------------ |
| API container     | `/api/v1/run-time?for=api`, `/api/v1/build-time?for=api`  | `X-Exp-Target: api` header     |
| Website container | `/api/v1/run-time?for=website`, `/api/v1/config?name=...` | `X-Exp-Target: website` header |

## Indexed target ownership

### `api`

- Build-time keys
  - `Endpoints:Observability:Telemetry`
- Runtime keys
  - `Auth:JWT:Secret`
  - `Auth:JWT:Issuer`
  - `Auth:JWT:Audience`
  - `Identity:Tenant:Id`
  - `Endpoints:Database:SQL`
  - `Endpoints:Database:NoSQL`
  - `Endpoints:Storage:Blob`
  - `Endpoints:AI:OCR`
  - `Endpoints:AI:OCR:Key`
- Feature IDs
  - none

The telemetry endpoint is the only build-time key because the OpenTelemetry exporters are wired once at startup; every other API value is
swapped in the running process.

### `website`

- Build-time keys
  - `Auth:Clerk:PublishableKey`
  - `Auth:JWT:Audience`
  - `Auth:JWT:Issuer`
  - `Endpoints:Service:Api`
  - `Endpoints:Storage:Blob`
  - `Site:Environment`
  - `Site:Name`
  - `Site:Url`
- Runtime keys
  - same as build-time, plus `Auth:Clerk:SecretKey` and `Auth:JWT:Secret`
- Runtime optional keys
  - `Communication:Email:ApiKey`
- Feature IDs
  - `website.commander.enabled`
  - `website.web-vitals.enabled`

## Feature flag conventions

Feature flags are extracted from the loaded config snapshot using:

1. `FeatureManagement:<id>` with string boolean values (`true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off`)
2. `.appconfig.featureflag/<id>` with JSON containing an `enabled` boolean

Convention 1 wins when both forms are present.

## Error contract

All errors use the same JSON shape:

```json
{
  "error": "message",
  "deniedKeys": [],
  "invalidKeys": [],
  "missingRequiredKeys": []
}
```

Only relevant arrays are included.

## Security model

### Azure mode (`INFRA=azure`)

- Caller identity is read from Easy Auth headers
  - `X-MS-CLIENT-PRINCIPAL-ID`
  - `X-MS-CLIENT-PRINCIPAL`
- Allowed callers are configured with:
  - `EXP_CALLER_API_IDS`
  - `EXP_CALLER_WEBSITE_IDS`
  - `EXP_CALLER_INFRA_IDS` (merged into both targets)
- `/api/v1/*` access is deny-by-default
  - `X-Exp-Target` names a target the resource does not allow -> `403`
  - unknown caller -> `401`
  - caller not allowed for requested target -> `403`
  - caller allowed for several of the resource's targets and no `X-Exp-Target` -> `400`

### Local and proxy mode (`INFRA=local|proxy`)

- Query inputs are required
  - `for=api|website` for build-time and run-time
  - `name=<config-key>` for config
- `X-Exp-Target` is optional for single-target requests, but when present it must name an allowed target (otherwise `403`). It is required
  for `/config` keys shared by several targets (otherwise `400`).
- Optional shared token support
  - configure `EXP_LOCAL_SHARED_TOKEN`
  - send `X-Exp-Local-Token`

```mermaid
flowchart TD
    Request[Incoming request] --> Mode{INFRA}
    Mode -->|local / proxy| Local[Validate query input]
    Mode -->|azure| Azure[Decode Easy Auth principal]
    Mode -->|other| Error500[500 invalid infrastructure mode]

    Local --> Token{Local token configured?}
    Token -->|no| LocalTarget{X-Exp-Target allowed for the resource?}
    Token -->|yes| LocalHeader{X-Exp-Local-Token valid?}
    LocalHeader -->|no| Deny401[401 unauthorized]
    LocalHeader -->|yes| LocalTarget
    LocalTarget -->|names a disallowed target| Deny403[403 forbidden]
    LocalTarget -->|shared /config key without header| Deny400[400 X-Exp-Target required]
    LocalTarget -->|yes or not needed| Allow[200 authorized]

    Azure --> AzureHeader{X-Exp-Target allowed for the resource?}
    AzureHeader -->|no| Deny403
    AzureHeader -->|yes or absent| Claims{Caller IDs extracted?}
    Claims -->|no| Deny401
    Claims -->|yes| Policy{Caller allow-listed for target?}
    Policy -->|no| Deny403
    Policy -->|several targets, no header| Deny400
    Policy -->|yes| Allow
```

## Azure Easy Auth deployment guide

Easy Auth v2 (Microsoft Entra ID) protects exp in Azure. This section explains how to set it up from scratch and how the authorization flow
works end-to-end.

### Prerequisites

| Resource                               | Purpose                                                |
| -------------------------------------- | ------------------------------------------------------ |
| **Entra ID App Registration**          | Represents exp as a protected resource                 |
| **3 User-Assigned Managed Identities** | Frontend, Backend, Infrastructure callers              |
| **Azure App Service**                  | Hosts the exp container                                |
| **Azure App Configuration**            | Stores config key/value pairs                          |
| **Azure Key Vault**                    | Stores secret values (referenced by App Configuration) |

### Step 1 — Create the Entra ID App Registration

1. Go to **Azure Portal → Entra ID → App registrations → New registration**
2. Name: `exp.arolariu.ro`
3. Supported account types: **Single tenant**
4. Redirect URI: leave empty (server-to-server only)
5. After creation, note the **Application (client) ID** — this is `expEntraAppClientId`

6. Go to **Expose an API**:
   - Set Application ID URI: `api://<client-id>` (e.g., `api://950ac239-5c2c-4759-bd83-911e68f6a8c9`)
   - Add a scope: `api://<client-id>/.default` (admin consent required)

### Step 2 — Deploy infrastructure (Bicep)

The Bicep template at `infra/Azure/Bicep/sites/exp-arolariu-ro.bicep` creates:

```
App Service (exp-arolariu-ro)
  ├── Easy Auth v2 (authsettingsV2)
  │   ├── globalValidation:
  │   │   ├── requireAuthentication: true
  │   │   ├── unauthenticatedClientAction: Return401
  │   │   └── excludedPaths: [/api/health, /api/ready, /admin, /admin/*]
  │   └── identityProviders.azureActiveDirectory:
  │       ├── clientId: <expEntraAppClientId>
  │       ├── openIdIssuer: https://login.microsoftonline.com/<tenant>/v2.0
  │       └── allowedPrincipals.identities:
  │           ├── Frontend UAMI principal ID
  │           ├── Backend UAMI principal ID
  │           └── Infrastructure UAMI principal ID
  ├── App Settings:
  │   ├── WEBSITES_PORT = 8080
  │   ├── AZURE_CLIENT_ID = <backend UAMI client ID>
  │   ├── APPLICATIONINSIGHTS_CONNECTION_STRING = <Application Insights connection string>
  │   ├── AZURE_APPCONFIG_ENDPOINT = https://<name>.azconfig.io
  │   ├── EXP_CALLER_API_IDS = <backend principal ID>
  │   ├── EXP_CALLER_WEBSITE_IDS = <frontend principal ID>
  │   ├── EXP_CALLER_INFRA_IDS = <infrastructure principal ID>
  │   ├── EXP_CONFIG_REFRESH_INTERVAL_SECONDS = 300
  │   ├── EXP_ENTRA_APP_CLIENT_ID = <expEntraAppClientId>
  │   ├── AZURE_TENANT_ID = <tenant ID>
  │   └── INFRA = azure
  └── IP Restrictions: AzureCloud service tag only
```

Set `expEntraAppClientId` in `infra/Azure/Bicep/main.bicepparam`, then deploy with:

```bash
az deployment sub create \
  --location francecentral \
  --template-file infra/Azure/Bicep/main.bicep \
  --parameters infra/Azure/Bicep/main.bicepparam
```

### Step 3 — Deploy the exp container

Use the GitHub Actions workflow (manual dispatch):

1. Go to **Actions → official-exp-trigger → Run workflow**
2. Select branch: `preview` or `main`
3. Environment: `production`
4. Infrastructure: `azure`

Or via CLI:

```bash
gh workflow run official-exp-trigger.yml --ref main \
  -f environment=production -f infrastructure=azure
```

### Step 4 — Verify

```bash
# Health probe (excluded from auth)
curl https://exp.arolariu.ro/api/health

# Authenticated request (requires bearer token)
TOKEN=$(az account get-access-token \
  --resource api://950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --query accessToken -o tsv)
curl -H "Authorization: Bearer $TOKEN" \
  "https://exp.arolariu.ro/api/v1/config?name=Endpoints:Service:Api"
```

### How the authorization flow works

```mermaid
sequenceDiagram
    participant Caller as API / Website server
    participant EasyAuth as Azure Easy Auth (v2)
    participant Exp as exp.arolariu.ro
    participant Authz as security/authz.py

    Caller->>Caller: Acquire token for api://<exp-client-id>/.default
    Caller->>EasyAuth: GET /api/v1/config?name=... + Bearer token
    EasyAuth->>EasyAuth: Validate JWT signature (Entra ID)
    EasyAuth->>EasyAuth: Check caller in allowedPrincipals

    alt Caller not in allowedPrincipals
        EasyAuth-->>Caller: 401 Unauthorized (never reaches exp)
    end

    EasyAuth->>Exp: Forward request + X-MS-CLIENT-PRINCIPAL headers
    Exp->>Authz: authorize_config_request(request)
    Authz->>Authz: Decode X-MS-CLIENT-PRINCIPAL (base64 JSON)
    Authz->>Authz: Extract caller OID / app ID
    Authz->>Authz: Match against EXP_CALLER_*_IDS → resolve target

    alt Caller not in EXP_CALLER_*_IDS
        Authz-->>Caller: 403 Forbidden (known but wrong target)
    end

    Authz-->>Exp: Authorized for target
    Exp->>Exp: Verify key belongs to target
    Exp-->>Caller: 200 + config value
```

### Two layers of authorization

| Layer                 | Enforces                                                 | Rejects with                                            |
| --------------------- | -------------------------------------------------------- | ------------------------------------------------------- |
| **Easy Auth (Azure)** | JWT validity + caller in `allowedPrincipals` list        | `401` — request never reaches exp code                  |
| **security/authz.py** | Caller-to-target mapping via `EXP_CALLER_*_IDS` env vars | `403` — caller known but not authorized for this target |

This double gate means even if a UAMI is in the `allowedPrincipals` Bicep list, it still needs to be in the correct `EXP_CALLER_*_IDS` env
var to access target-scoped config. The Infrastructure UAMI is merged into both `api` and `website` targets, so infrastructure tooling can
fetch config for any target (no workflow does so today).

### Excluded paths

`/api/health`, `/api/ready`, and `/admin/*` are excluded from Easy Auth so:

- Container orchestrators can probe liveness without authentication
- The admin UI handles its own MSAL popup login for human operators

## Entra ID App Registration cheatsheet

The exp service uses an Entra ID App Registration for Easy Auth v2. Here are common operations for troubleshooting and maintenance.

### Token version (critical)

Easy Auth v2 with `/v2.0` issuer requires **v2 tokens** where `aud` equals the client ID. If `accessTokenAcceptedVersion` is `null` (v1
default), tokens will have `aud = api://...` which Easy Auth rejects with 401.

```bash
# Check current token version
az ad app show --id 950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --query "api.requestedAccessTokenVersion"

# Set to v2 (required for Easy Auth v2)
az rest --method PATCH \
  --url "https://graph.microsoft.com/v1.0/applications/<OBJECT-ID>" \
  --headers "Content-Type=application/json" \
  --body '{"api":{"requestedAccessTokenVersion":2}}'
```

### Common az ad commands

```bash
# Show App Registration details
az ad app show --id 950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --query "{appId:appId, identifierUris:identifierUris, tokenVersion:api.requestedAccessTokenVersion}"

# Show service principal (for principal/object ID)
az ad sp show --id 950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --query "{appId:appId, objectId:id, displayName:displayName}"

# Show UAMI details (client ID + principal ID)
az identity show --name <uami-name> --resource-group arolariu-rg \
  --query "{clientId:clientId, principalId:principalId}"

# Grant admin consent for API permissions
az ad app permission admin-consent --id 950ac239-5c2c-4759-bd83-911e68f6a8c9

# List redirect URIs
az ad app show --id 950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --query "spa.redirectUris"

# Add SPA redirect URI
az ad app update --id 950ac239-5c2c-4759-bd83-911e68f6a8c9 \
  --spa-redirect-uris "https://exp.arolariu.ro/admin"
```

### Easy Auth management

```bash
# Read current Easy Auth config
az rest --method GET --url "https://management.azure.com/subscriptions/<SUB>/resourceGroups/arolariu-rg/providers/Microsoft.Web/sites/exp-arolariu-ro/config/authsettingsV2?api-version=2024-04-01"

# Update Easy Auth (PUT replaces entire config — include ALL fields)
# Save current config to file, edit, then PUT back:
az rest --method GET --url "..." -o json > auth.json
# Edit auth.json
az rest --method PUT --headers "Content-Type=application/json" --url "..." --body @auth.json
```

### Troubleshooting 401 errors

| Symptom                   | Cause                                     | Fix                                                    |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------ |
| 401 with valid token      | `accessTokenAcceptedVersion` is null (v1) | Set to `2` via Graph API                               |
| 401 after Easy Auth PUT   | PUT replaced `allowedPrincipals`          | Re-apply full config with all principal IDs            |
| 401 for specific UAMI     | Principal ID not in `allowedPrincipals`   | Add the UAMI's **principal/object ID** (not client ID) |
| 401 in CI but not runtime | CI uses different identity than runtime   | Check which `AZURE_CLIENT_ID` the workflow sets        |

## Configuration sources

This section covers where exp reads values from. How the API and the website read them from exp (value classes, freshness, failure behavior,
client identity) is in [How configuration works](../../docs/configuration/README.md).

### Local

Local mode (`INFRA=local`) requires `EXP_APPCONFIG_CONNECTION_STRING`: exp reads the local Azure App Configuration emulator (its single
label, `DEVELOPMENT`, whatever `EXP_ENVIRONMENT` says) and never reads a configuration file at request time. Without the connection string,
startup and label requests fail with `EXP_APPCONFIG_CONNECTION_STRING is required when INFRA=local`; there is no JSON fallback.

- The emulator is the only place local values live. Aspire (`appconfig`, port `8483`), selfhost (`infra/Local/Storage/docker-compose.yml`)
  and standalone development (`npm run dev:config-store`, `infra/Local/ConfigStore/docker-compose.yml`) each run it.
- At startup (`INFRA=local` and a connection string, plus `EXP_SEED_FILE` or `EXP_SEED_OVERRIDE__*` variables) exp seeds the emulator from
  the developer-owned, git-ignored `config.local.json` (copy `config.local.example.json` to start). Developer keys are added only when
  missing, so values edited later through `/admin` are never overwritten; a registered key is stored with the registry's spelling even if
  the file spells it in another case, a registered feature flag seeded by its bare name is stored as `FeatureManagement:<id>`, and two
  spellings of one key fail startup; JSON strings, numbers, and booleans are stored as text (`true` -> `"true"`), while `null`, objects, and
  arrays fail startup naming the key. A required key that still holds the example file's `<replace-...>` placeholder also fails startup,
  naming the key; an optional key with a placeholder is not stored, so filling it in later still seeds it.
- AppHost-owned infrastructure keys are passed as `EXP_SEED_OVERRIDE__<Key with ":" written "__">` (for example
  `EXP_SEED_OVERRIDE__Endpoints__Database__SQL`) and are upserted on every start, with or without a seed file, so they track the running
  containers. An override must name a key the registry or the seed file declares; a typo stops startup instead of storing a key no reader
  asks for. An override whose connection string carries an empty `Password`, `AccountKey`, or similar credential (its source variable is
  unset) stops startup too, because storing it would persist an unusable value across restarts.
- If the emulator is unreachable, or holds no keys under its label (for example without `EXP_SEED_FILE` on a fresh volume), exp fails
  instead of serving an empty snapshot. Once a snapshot is loaded, a failed refresh keeps serving that last good snapshot (and logs the
  failure) until the emulator answers again.

### Azure

- Source: Azure App Configuration plus Key Vault references
- Required setting: `AZURE_APPCONFIG_ENDPOINT`
- Identity: `DefaultAzureCredential` with optional `AZURE_CLIENT_ID`
- Optional selector: `EXP_ENVIRONMENT`

## Snapshot lifecycle

This is exp's own snapshot. Each client keeps a second one, and a change reaches a running API (which polls) or website (which refetches
when its snapshot is stale and a request arrives) within about two `refreshIntervalSeconds` (see
[Freshness and failure](../../docs/configuration/README.md#freshness-and-failure)).

```mermaid
flowchart TD
    Startup[App startup] --> Prime[main.py lifespan calls load_config()]
    Prime --> Snapshot[(In-memory snapshot)]
    Snapshot --> Request[Request needs config]
    Request --> Refresh{Loaded and refresh due?}
    Refresh -->|no| Serve[Serve detached copy]
    Refresh -->|yes| Reload[Reload from the App Configuration emulator or Azure App Configuration]
    Reload --> Snapshot
    Serve --> Consumer[Endpoint builds typed response]
```

## OpenTelemetry runtime

- Local Docker mode exports traces and metrics to the container console.
- Azure mode exports traces, metrics, and logs directly to Azure Monitor / Application Insights.
- When `OTEL_EXPORTER_OTLP_ENDPOINT` is set (Aspire sets it to the dashboard endpoint), traces, metrics, and logs are also exported via
  OTLP/HTTP to that endpoint.
- Azure exporters use `APPLICATIONINSIGHTS_CONNECTION_STRING` plus `DefaultAzureCredential`, honoring `AZURE_CLIENT_ID` when a user-assigned
  managed identity is configured.
- Python logs stay correlated with the active trace/span IDs.
- Azure Monitor offline storage is disabled so telemetry export does not create retry files on disk and the microservice remains stateless.
- `traceparent` remains the primary cross-service correlation mechanism.
- `X-Request-Id` is preserved when supplied by upstream callers and is generated when it is missing or unsafe (longer than 64 characters or
  containing anything other than letters, digits, and `._:-`), because it is echoed in a header and written to every log line.
- Logs and span attributes expose both trace-level identifiers and the supplemental request ID so operators can pivot cleanly between
  website, API, and exp traffic.

```mermaid
flowchart LR
    Request[Incoming HTTP request] --> HttpSpan[FastAPIInstrumentor HTTP span]
    HttpSpan --> Manual[Manual spans in config/loader.py and security/authz.py]
    Manual --> EndpointAttrs[Endpoint span attributes in api/*]
    Manual --> Meter[Custom counters, histograms, and observable gauges]
    HttpSpan --> Logs[Correlated Python logs]

    subgraph Local[Local Docker]
        ConsoleTraces[Console span exporter]
        ConsoleMetrics[Console metric exporter]
        ConsoleLogs[Container stdout logs]
    end

    subgraph Azure[Azure runtime]
        AzureTraces[Azure Monitor trace exporter]
        AzureMetrics[Azure Monitor metric exporter]
        AzureLogs[Azure Monitor log exporter]
    end

    subgraph Otlp[OTLP endpoint when configured]
        OtlpTraces[OTLP span exporter]
        OtlpMetrics[OTLP metric exporter]
        OtlpLogs[OTLP log exporter]
    end

    HttpSpan --> ConsoleTraces
    Meter --> ConsoleMetrics
    Logs --> ConsoleLogs

    HttpSpan --> AzureTraces
    Meter --> AzureMetrics
    Logs --> AzureLogs

    HttpSpan --> OtlpTraces
    Meter --> OtlpMetrics
    Logs --> OtlpLogs
```

## Environment variables

### Application settings (read by exp code)

| Name                                   | Required       | Description                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INFRA`                                | Yes            | `azure`, `local`, or `proxy`                                                                                                                                                                                                                                                                                                                                                       |
| `AZURE_APPCONFIG_ENDPOINT`             | Azure only     | Azure App Configuration endpoint (e.g., `https://<name>.azconfig.io`)                                                                                                                                                                                                                                                                                                              |
| `AZURE_CLIENT_ID`                      | Azure only     | User-assigned managed identity client ID for App Config + Key Vault access                                                                                                                                                                                                                                                                                                         |
| `EXP_CALLER_API_IDS`                   | Azure only     | Comma-separated principal IDs allowed as `api` target                                                                                                                                                                                                                                                                                                                              |
| `EXP_CALLER_WEBSITE_IDS`               | Azure only     | Comma-separated principal IDs allowed as `website` target                                                                                                                                                                                                                                                                                                                          |
| `EXP_CALLER_INFRA_IDS`                 | Azure only     | Comma-separated principal IDs for Infrastructure UAMI (merged into both targets). Alternative: append the infra ID to both `API_IDS` and `WEBSITE_IDS`                                                                                                                                                                                                                             |
| `EXP_CONFIG_REFRESH_INTERVAL_SECONDS`  | Optional       | Snapshot refresh interval in seconds (default `300`; `0` disables automatic refresh; invalid or negative values fall back to `300`)                                                                                                                                                                                                                                                |
| `EXP_LOCAL_SHARED_TOKEN`               | Optional       | Shared token for local/proxy mode                                                                                                                                                                                                                                                                                                                                                  |
| `EXP_APPCONFIG_CONNECTION_STRING`      | Local          | Connection string (`Endpoint=http://localhost:8483;Id=...;Secret=...`) of the local App Configuration emulator; required when `INFRA=local`, which reads, seeds, and writes it (there is no JSON fallback)                                                                                                                                                                         |
| `EXP_SEED_FILE`                        | Local emulator | Path to the developer-owned seed JSON (`config.local.json`); read once at startup to add missing keys to the emulator                                                                                                                                                                                                                                                              |
| `EXP_SEED_OVERRIDE__<Section>__<Name>` | Local emulator | AppHost-owned key (`__` stands for `:`) upserted into the emulator on every start, such as `EXP_SEED_OVERRIDE__Endpoints__Database__SQL`                                                                                                                                                                                                                                           |
| `EXP_ENVIRONMENT`                      | Optional       | Azure App Configuration label for the default snapshot (requests without an honored `label`): `Production` (exact case) selects `PRODUCTION`; any other value, or unset, selects `DEVELOPMENT`. Falls back to `AZURE_FUNCTIONS_ENVIRONMENT`, then `ENVIRONMENT`. Ignored by the local emulator, which always uses `DEVELOPMENT`. Also used as the telemetry deployment environment |
| `EXP_ENTRA_APP_CLIENT_ID`              | Azure admin UI | Entra ID app registration client ID used by the `/admin` sign-in; falls back to `MICROSOFT_PROVIDER_AUTHENTICATION_CLIENT_ID`                                                                                                                                                                                                                                                      |
| `AZURE_TENANT_ID`                      | Azure admin UI | Tenant ID for the `/admin` tenant check; falls back to `WEBSITE_AUTH_AAD_ALLOWED_TENANTS`                                                                                                                                                                                                                                                                                          |
| `COMMIT_SHA` / `EXP_SERVICE_VERSION`   | Optional       | Telemetry `service.version` (defaults to the `pyproject.toml` version); `COMMIT_SHA` is also shown on the `/admin` page                                                                                                                                                                                                                                                            |

### Telemetry settings

| Name                                      | Required        | Description                                                                                                                                                |
| ----------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APPLICATIONINSIGHTS_CONNECTION_STRING`   | Azure telemetry | Application Insights connection string for Azure Monitor OTel exporters                                                                                    |
| `EXP_OTEL_ENABLED`                        | Optional        | Enables or disables OpenTelemetry bootstrap (defaults to `true`)                                                                                           |
| `EXP_OTEL_EXCLUDED_URLS`                  | Optional        | Comma-delimited request-path regexes excluded from FastAPI tracing                                                                                         |
| `EXP_OTEL_TRACE_SAMPLE_RATIO`             | Optional        | Trace sampling ratio between `0.0` and `1.0`                                                                                                               |
| `EXP_OTEL_METRIC_EXPORT_INTERVAL_SECONDS` | Optional        | Export cadence for console/Azure metric readers                                                                                                            |
| `EXP_OTEL_LOG_LEVEL`                      | Optional        | Root Python log level used when telemetry bootstraps logging correlation                                                                                   |
| `EXP_OTEL_CONSOLE_TRACE_EXPORT_ENABLED`   | Optional        | Enables local console trace export; defaults to `true` outside Azure                                                                                       |
| `EXP_OTEL_CONSOLE_METRIC_EXPORT_ENABLED`  | Optional        | Enables local console metric export; defaults to `true` outside Azure                                                                                      |
| `EXP_OTEL_CONSOLE_LOG_EXPORT_ENABLED`     | Optional        | Enables OTel log export to the local console; defaults to `false` to avoid duplicate local log lines                                                       |
| `OTEL_EXPORTER_OTLP_ENDPOINT`             | Optional        | Enables OTLP/HTTP export of traces, metrics, and logs to this endpoint (Aspire sets it to the dashboard)                                                   |
| `OTEL_SUPPRESS_HEALTH_TELEMETRY`          | Optional        | Keeps `/health`, `/api/health`, and `/api/ready` probe traffic out of request logs, traces, and HTTP metrics. Enabled when unset; only `false` disables it |

### Azure platform settings (managed by App Service / Easy Auth)

These are set automatically by the Azure platform or via portal configuration and are **not** consumed by exp code directly, except where
noted:

| Name                                         | Purpose                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `DOCKER_REGISTRY_SERVER_URL`                 | ACR endpoint for container image pull (e.g., `https://<acr>.azurecr.io`)                                           |
| `DOCKER_REGISTRY_SERVER_USERNAME`            | ACR pull credential username                                                                                       |
| `DOCKER_REGISTRY_SERVER_PASSWORD`            | ACR pull credential password                                                                                       |
| `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET`   | Easy Auth v2 app registration client secret                                                                        |
| `WEBSITE_AUTH_AAD_ALLOWED_TENANTS`           | Entra ID tenant restriction for Easy Auth; `api/admin.py` also reads it as the fallback tenant for the admin check |
| `WEBSITES_ENABLE_APP_SERVICE_STORAGE`        | Persistent storage mount (`false` — exp is stateless)                                                              |
| `ApplicationInsightsAgent_EXTENSION_VERSION` | App Insights agent version (`~3`)                                                                                  |
| `XDT_MicrosoftApplicationInsights_Mode`      | App Insights instrumentation mode (`Recommended`)                                                                  |

## Local development

### Run with Docker Compose

Aspire is the default local mode: `npm run dev -- --engine rancher` (or `--engine podman`) runs exp natively on `https://127.0.0.1:5002`
with `INFRA=local` and the Aspire-owned App Configuration emulator. See the [local-environment runbook](../../infra/Local/readme.md) for the
full flow, including **Reset local data**, which clears the emulator and lets exp re-seed it.

Aspire seeds the emulator from the gitignored `config.local.json`. Create it once from the committed example and fill in your values;
afterwards edit values through `/admin`:

```powershell
# Fails instead of replacing an existing config.local.json, which holds your values.
[System.IO.File]::Copy("$PWD/sites/exp.arolariu.ro/config.local.example.json", "$PWD/sites/exp.arolariu.ro/config.local.json", $false)
```

For container parity, `npm run dev:selfhost -- --engine rancher` (or `--engine podman`) mounts the same `config.local.json` into exp as
`EXP_SEED_FILE` and runs its own `appconfig` emulator container (`infra/Local/Storage/docker-compose.yml`), so selfhost data and admin edits
persist in the `arolariu-selfhost-appconfig-1.2.0` volume.

To run exp without Aspire or selfhost, start the standalone emulator first (it keeps its own `arolariu-standalone-appconfig-1.2.0` volume),
then exp, which seeds it from `config.local.json`:

```powershell
npm run dev:config-store
npm run dev:exp
```

To start only the exp container with its emulator, set the SQL password first: Compose turns an unset `MSSQL_SA_PASSWORD` into an empty
`Password=` in the SQL endpoint override, which exp refuses at startup.

```powershell
docker network create arolariu-network
$env:MSSQL_SA_PASSWORD = "<local strong password>"
docker compose -f infra/Local/Storage/docker-compose.yml up -d exp
```

Smoke checks:

```powershell
Invoke-WebRequest -Uri "http://localhost:5002/api/health"
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/build-time?for=website" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/config?name=Endpoints:Service:Api" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/config?name=Auth:JWT:Secret" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/run-time?for=website" -Headers @{ "X-Exp-Target" = "website" }
```

Stop it with the same profile: `docker compose down` alone skips profile-gated services and leaves the containers running. The data volumes
are kept.

```powershell
docker compose -f infra/Local/Storage/docker-compose.yml --profile selfhost down
```

### Run tests

```powershell
cd sites/exp.arolariu.ro
python -m pytest -q
python -m ruff check .
```

From the repository root, `npm run test:exp` (installs `requirements-dev.txt`, then runs pytest) and `npm run lint:exp` (runs `ruff check`)
cover the same checks.

### Run directly

```powershell
cd sites/exp.arolariu.ro
$env:INFRA = "local"
$env:EXP_APPCONFIG_CONNECTION_STRING = "Endpoint=http://localhost:8483;Id=arolariu-local;Secret=bG9jYWwtYXBwY29uZmlnLWVtdWxhdG9yLXNlY3JldC0wMDAx"
$env:EXP_SEED_FILE = "config.local.json"
python -m uvicorn main:app --host 0.0.0.0 --port 5002
```

On POSIX shells, set the same variables inline. Without `INFRA`, every `/api/v1/*` request returns `500`; with `INFRA=local` and no
connection string, startup fails. From the repository root, `npm run dev:exp` sets all three variables and starts exp with reload on port
5002; run `npm run dev:config-store` first.

Local console exporters are enabled by default for traces and metrics. If you also want OpenTelemetry log records printed in addition to the
normal container logs, set `EXP_OTEL_CONSOLE_LOG_EXPORT_ENABLED=true`.

## Design notes

- The service is stateless: no caller session state is stored.
- Telemetry export also respects statelessness: Azure Monitor retry-file storage is disabled.
- `exp` is the only supported runtime configuration surface for API and website server consumers.
- `v1` is the only supported versioned API surface; the old `v2` contract is removed.
- Build-time and run-time response documents are target-scoped, typed, and versioned so downstream services can safely refresh cached
  snapshots.
- The `/config` endpoint is intentionally single-key and metadata-rich so consumers can fetch only the values they need without downloading
  entire target documents.

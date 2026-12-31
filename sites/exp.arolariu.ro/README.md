# exp.arolariu.ro

Configuration service for the arolariu.ro platform.

## Purpose

`exp.arolariu.ro` is the server-to-server source of truth for target-scoped configuration documents and feature-flag state consumed by:

- `sites/api.arolariu.ro`
- `sites/arolariu.ro` (**server context only**)

The service stores nothing itself. It reads Azure App Configuration and Key Vault in Azure, and a JSON file everywhere else.

> **Server-only boundary**: Responses contain secrets, so `exp` must never be called from browser JavaScript or any other client-side code.
> Website integration is limited to Server Components, Server Actions, route handlers with server responsibilities, and `server-only`
> utilities.

## Runtime model

- Platform: Python FastAPI (ASGI)
- Entrypoint: `main.py`
- Versioned route prefix: `/api/v1`
- Unversioned probes: `/api/health`, `/api/ready`
- Unversioned operator routes: `/admin` (see [Admin UI](#admin-ui-admin))
- Container base: `python:3.12-slim` + `uvicorn`, listening on port `8080`

## Architecture overview

```mermaid
flowchart LR
    subgraph RuntimeConsumers[Runtime consumers]
        API[sites/api.arolariu.ro]
        WEBSITE[sites/arolariu.ro<br/>server context only]
    end

    API -->|GET /api/v1/config?name=...| EXP[exp.arolariu.ro]
    WEBSITE -->|GET /api/v1/run-time?for=website at startup| EXP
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
        LOCAL_JSON[config.json or EXP_LOCAL_CONFIG_PATH]
        TEMPLATE_JSON[config.template.json]
    end

    subgraph AzureSources[Azure mode]
        APP_CONFIG[Azure App Configuration]
        KEY_VAULT[Azure Key Vault references]
    end

    LOADER --> LOCAL_JSON
    LOADER --> TEMPLATE_JSON
    LOADER --> APP_CONFIG
    APP_CONFIG --> KEY_VAULT
```

## Vertical slice shape

The service keeps source and tests side-by-side directly under the service root:

```text
api/
  admin.py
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
- `config/*` owns target indexes, configuration loading, and shared env-driven runtime settings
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

Code reads the registry one key at a time, through `get_config_definition()`.

## API contract

| Route                                  | Returns                                                   | Status codes                      |
| -------------------------------------- | --------------------------------------------------------- | --------------------------------- |
| `GET /api/health`                      | Liveness and process-local diagnostics                    | `200`                             |
| `GET /api/ready`                       | Readiness                                                 | `200`, `503`                      |
| `GET /api/v1/build-time?for=<target>`  | Build-time document of `api` or `website`                 | `200`, `400`, `401`, `403`, `500` |
| `GET /api/v1/run-time?for=<target>`    | Run-time document and feature flags of `api` or `website` | `200`, `400`, `401`, `403`, `500` |
| `GET /api/v1/config?name=<config-key>` | One value plus its metadata                               | `200`, `400`, `401`, `403`, `500` |

The [error contract](#error-contract) explains the status codes. Responses under `/api/v1/` are sent with `Cache-Control: no-store`.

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

### `GET /api/ready`

Readiness endpoint. Returns the health payload plus `keysLoaded`, and `503` when the service cannot read its current configuration snapshot.

In local and proxy mode, a configuration file that exp cannot read leaves an empty snapshot instead of an error. The endpoint then returns
`200` with `keysLoaded: 0`, so check that number as well.

### `GET /api/v1/build-time?for=api|website`

Returns the build-time configuration document for the requested target.

Authorized `for=api` requests currently fail with `500`, both here and on `/run-time`: `ApiBuildTimeConfig` in `models.py` still requires
`Endpoints:AI:OpenAI`, which `config/catalog.py` no longer indexes. No consumer requests the `api` documents.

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

The build-time document contains only the keys indexed for startup/build-sensitive behavior. For the website target it omits
`Auth:JWT:Secret` and `Communication:Email:ApiKey`, but it does include the server-only `Auth:Clerk:SecretKey`.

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

This is the website server's startup bootstrap call. The API does not call it; it reads individual keys through `/api/v1/config`.

```mermaid
sequenceDiagram
    participant Consumer as Website server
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
    Router-->>Consumer: WebsiteRunTimeConfigDocumentResponse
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

`name` is an indexed configuration key such as `Endpoints:Service:Api`, or a feature ID such as `website.commander.enabled`. When a key is
shared by multiple targets, callers must also send `X-Exp-Target` so authorization remains explicit. Without it, local and proxy mode return
`400`; Azure mode returns `400` when the caller's identity is allow-listed for more than one of the key's targets.

### Optional `label` query parameter

`/build-time`, `/run-time`, and `/config` accept an optional `label` that selects an Azure App Configuration label. The value is trimmed and
uppercased. Only `DEVELOPMENT` and `PRODUCTION` are honored, and only when `INFRA=azure`. Any other value, and any other mode, uses the
default snapshot (see `EXP_ENVIRONMENT`). Label-specific snapshots are cached and refreshed on the same interval as the default snapshot.

The API always sends `label=PRODUCTION`. The website server sends `PRODUCTION` or `DEVELOPMENT`, derived from `SITE_ENV`.

### Admin UI (`/admin`)

`api/admin.py` serves an operator configuration editor outside the versioned API:

| Route                         | Purpose                                                 |
| ----------------------------- | ------------------------------------------------------- |
| `GET /admin`                  | HTML configuration editor for human operators           |
| `GET /admin/api/config`       | Reads the configuration, including secret values        |
| `PUT /admin/api/config/{key}` | Writes one configuration value, including secret values |

These routes read and write configuration, including secret values. In Azure mode, a read or write that carries a `label` goes directly to
that App Configuration label; every other request uses the in-memory snapshot, so its writes are lost on the next refresh or restart. In
Azure mode, the page sends the label of the selected DEV or PROD tab, so its edits are saved to App Configuration. Outside Azure mode
(`INFRA=local` or `proxy`) they apply no authentication, so never expose the exp port beyond your machine. In Azure mode, `api/admin.py`
owns their authorization. The caller rules under "Security model" apply to `/api/v1/*` only.

## Endpoint access patterns

### Runtime consumers (API + Website)

The API and the website server use different call patterns at runtime:

- **Website server:** the Next.js instrumentation hook calls `GET /api/v1/run-time?for=website` once at startup and copies the keys listed
  in `RUNTIME_ENVIRONMENT_KEYS` (`sites/arolariu.ro/src/lib/config/configProxy.ts`) into server environment variables. Keys outside that
  snapshot, such as the feature flags, use `GET /api/v1/config?name=<key>&label=<SITE_ENV>` with a per-key TTL cache. A value that was
  copied at startup changes only when the website restarts.
- **API:** calls `GET /api/v1/config?name=<key>&label=PRODUCTION` for each key at startup, and `ConfigRefreshHostedService` refreshes them
  every 5 minutes. The API never calls `/build-time` or `/run-time`.

Both find exp through `EXP_PROXY_URL`. Without it, they use `https://exp.arolariu.ro` in Azure and `http://exp` everywhere else.

| Consumer          | Identity      | Endpoint                                                            | Authentication                    |
| ----------------- | ------------- | ------------------------------------------------------------------- | --------------------------------- |
| API (.NET)        | Backend UAMI  | `/api/v1/config?name=...`                                           | Bearer token via Managed Identity |
| Website (Next.js) | Frontend UAMI | `/api/v1/run-time?for=website` (startup), `/api/v1/config?name=...` | Bearer token via Managed Identity |

**API whitelisted keys** (fetched at startup + refreshed every 5 min):

- `Auth:JWT:Secret`, `Auth:JWT:Issuer`, `Auth:JWT:Audience`
- `Identity:Tenant:Id`
- `Endpoints:AI:OCR`, `Endpoints:AI:OCR:Key`
- `Endpoints:Database:SQL`, `Endpoints:Database:NoSQL`
- `Endpoints:Storage:Blob`, `Endpoints:Observability:Telemetry`

**Website whitelisted keys:**

- Copied from the startup `/run-time` snapshot into environment variables: `Auth:Clerk:SecretKey`, `Auth:JWT:Secret`, `Auth:JWT:Issuer`,
  `Auth:JWT:Audience`, `Communication:Email:ApiKey` (optional), `Endpoints:Service:Api`, `Endpoints:Storage:Blob`
- Fetched on demand through `/config` with a TTL cache: keys outside that snapshot, such as the `website.commander.enabled` and
  `website.web-vitals.enabled` feature flags

### Infrastructure identity

The Infrastructure UAMI (the CI/CD identity) is allow-listed in exp's Easy Auth `allowedPrincipals` and granted access to both `api` and
`website` targets via `EXP_CALLER_INFRA_IDS`. No workflow calls `/api/v1/*` today; the status probe only polls `/api/health`.

`npm run generate:env` is a local/offline utility. With `INFRA=azure` it fetches `/api/v1/build-time?for=website` to write a local `.env`;
cloud website builds do not run it.

### Local Docker consumers

In local Docker mode (`INFRA=local`), exp runs without Easy Auth. Authorization falls back to query-parameter validation and optional
shared-token auth via `EXP_LOCAL_SHARED_TOKEN` / `X-Exp-Local-Token`. The same rules apply when Aspire runs the services as native
processes.

| Consumer          | Endpoint                                                  | Authentication                 |
| ----------------- | --------------------------------------------------------- | ------------------------------ |
| API container     | `/api/v1/config?name=...`                                 | `X-Exp-Target: api` header     |
| Website container | `/api/v1/run-time?for=website`, `/api/v1/config?name=...` | `X-Exp-Target: website` header |

## Indexed target ownership

### `api`

- Build-time keys
  - `Auth:JWT:Secret`
  - `Auth:JWT:Issuer`
  - `Auth:JWT:Audience`
  - `Identity:Tenant:Id`
  - `Endpoints:Database:SQL`
  - `Endpoints:Database:NoSQL`
  - `Endpoints:Storage:Blob`
  - `Endpoints:Observability:Telemetry`
  - `Endpoints:AI:OCR`
  - `Endpoints:AI:OCR:Key`
- Runtime keys
  - same as build-time
- Feature IDs
  - none

### `website`

- Build-time keys
  - `Auth:Clerk:PublishableKey`
  - `Auth:Clerk:SecretKey`
  - `Auth:JWT:Audience`
  - `Auth:JWT:Issuer`
  - `Endpoints:Service:Api`
  - `Endpoints:Storage:Blob`
  - `Site:Environment`
  - `Site:Name`
  - `Site:Url`
- Runtime keys
  - same as build-time, plus `Auth:JWT:Secret`
- Runtime optional keys
  - `Communication:Email:ApiKey`
- Feature IDs
  - `website.commander.enabled`
  - `website.web-vitals.enabled`

## Feature flag conventions

Feature flags are extracted from the loaded config snapshot using:

1. `FeatureManagement:<id>` with string boolean values (`true`, `false`, `1`, `0`, `yes`, `no`, `on`, `off`)
2. `.appconfig.featureflag/<id>` with JSON containing an `enabled` boolean

Convention 1 wins when both forms are present. If the winning value is unreadable, exp logs a warning and returns `false` without trying the
other form. A flag that is not stored is `false`.

`GET /api/v1/config` does not use these conventions, because it returns the stored string. It reads the bare `<id>` first and
`FeatureManagement:<id>` second, ignores the JSON form, and returns an empty string when neither key exists.

To add a flag, register its bare ID in `feature_ids` in `config/catalog.py`. The `FeatureManagement:` prefix belongs to storage only.

## Error contract

Expected `/api/v1/*` failures share one JSON shape:

```json
{
  "error": "message",
  "deniedKeys": [],
  "invalidKeys": [],
  "missingRequiredKeys": []
}
```

Only relevant arrays are included. `missingRequiredKeys` is the only one populated today; `deniedKeys` and `invalidKeys` are reserved. Admin
routes, `/api/ready`, and unhandled exceptions use their own shapes.

| Status | Meaning under `/api/v1/`                                                                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | A query parameter is missing, malformed, or unknown, or `X-Exp-Target` is required                                                       |
| `401`  | Azure mode: the request carries no caller identity. Local and proxy mode: `X-Exp-Local-Token` does not match the configured shared token |
| `403`  | The caller, or the target named in `X-Exp-Target`, is not allowed for this resource                                                      |
| `500`  | A required key is missing from the store, or `INFRA` is missing or invalid                                                               |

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
  - no caller identity in the Easy Auth headers -> `401`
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
2. Name: `exp-arolariu-ro`. The `az ad app create` command in `infra/Azure/Bicep/main.bicepparam` is the alternative to these portal steps
3. Supported account types: **Single tenant**
4. Redirect URI: platform **Single-page application**, `https://exp.arolariu.ro/admin`. The `/admin` sign-in returns to it; service callers
   need no redirect URI
5. After creation, note the **Application (client) ID** — this is `expEntraAppClientId`

6. Go to **Expose an API**:
   - Set Application ID URI: `api://<client-id>` (e.g., `api://950ac239-5c2c-4759-bd83-911e68f6a8c9`)
   - Callers request the `api://<client-id>/.default` scope (`ExpScope` in the API, `EXP_SERVICE_TOKEN_SCOPE` in the website,
     `EXP_TOKEN_SCOPE` in `scripts/commands/generate/env.ts`). When the client ID changes, search the repository for the old value and
     replace it everywhere, including the tests

7. Set the access token version to `2`, as described under [Token version](#token-version-critical)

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

The template does not set `EXP_ENVIRONMENT`, so requests that send no label use `DEVELOPMENT`. The deployment workflow adds `COMMIT_SHA`.

Set `expEntraAppClientId` in `infra/Azure/Bicep/main.bicepparam`, then deploy with:

```bash
az deployment sub create \
  --location francecentral \
  --template-file infra/Azure/Bicep/main.bicep \
  --parameters infra/Azure/Bicep/main.bicepparam
```

This is the command for a first deployment. Most resource names derive from `resourceDeploymentDate`, so every later deployment must also
pass the value of the resource group's `deploymentDate` tag. See the [deployment guide](../../infra/Azure/Bicep/DEPLOYMENT_GUIDE.md).

### Step 3 — Deploy the exp container

Pushes to `main` that change `sites/exp.arolariu.ro/` deploy to `production` automatically. For a manual deployment, dispatch the workflow
from `main`; any other branch is rejected:

1. Go to **Actions → official-exp-trigger → Run workflow**
2. Select branch: `main`
3. Commit SHA: blank, or a full SHA from `main` history
4. Environment: `production`
5. Infrastructure: `azure` (`local` uploads a Docker image archive instead of deploying)

Or via CLI:

```bash
gh workflow run official-exp-trigger.yml --ref main \
  -f environment=production -f infrastructure=azure
```

### Step 4 — Verify

Run these from a host that the access restrictions from step 2 admit. The token must belong to a managed identity allow-listed for the
`website` target (frontend or infrastructure).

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

A rejection with a JSON `error` field comes from exp: check the `EXP_CALLER_*_IDS` settings. Any other `401` or `403` comes from App
Service: check the token version, the identities in the template, and the access restrictions.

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
        EasyAuth-->>Caller: Rejected (never reaches exp)
    end

    EasyAuth->>Exp: Forward request + X-MS-CLIENT-PRINCIPAL headers
    Exp->>Exp: Resolve the targets that own the key
    Exp->>Authz: authorize_config_request(request, targets)
    Authz->>Authz: Decode X-MS-CLIENT-PRINCIPAL (base64 JSON)
    Authz->>Authz: Extract caller OID / app ID
    Authz->>Authz: Match against EXP_CALLER_*_IDS → resolve target

    alt Caller not in EXP_CALLER_*_IDS
        Authz-->>Caller: 403 Forbidden (known but wrong target)
    end

    Authz-->>Exp: Authorized for target
    Exp->>Exp: Read the value from the snapshot
    Exp-->>Caller: 200 + config value
```

### Two layers of authorization

| Layer                 | Enforces                                                 | Rejects with                                                       |
| --------------------- | -------------------------------------------------------- | ------------------------------------------------------------------ |
| **Easy Auth (Azure)** | JWT validity + caller in `allowedPrincipals` list        | `401` without a valid token; rejected callers never reach exp code |
| **security/authz.py** | Caller-to-target mapping via `EXP_CALLER_*_IDS` env vars | `403` — caller known but not authorized for this target            |

This double gate means even if a UAMI is in the `allowedPrincipals` Bicep list, it still needs to be in the correct `EXP_CALLER_*_IDS` env
var to access target-scoped config. The Infrastructure UAMI is merged into both `api` and `website` targets, so infrastructure tooling can
fetch config for any target (no workflow does so today).

Both lists hold the **principal (object) IDs** of the identities, not their client IDs. To add or replace a caller, change both lists in
`infra/Azure/Bicep/sites/exp-arolariu-ro.bicep` and deploy the template again.

### Excluded paths

`/api/health`, `/api/ready`, `/admin`, and `/admin/*` are excluded from Easy Auth so:

- Container orchestrators can probe liveness without authentication
- The admin UI handles its own MSAL popup login for human operators

## Entra ID App Registration cheatsheet

The exp service uses an Entra ID App Registration for Easy Auth v2. Here are common operations for troubleshooting and maintenance. The
commands, token notes, and `401` notes describe Azure and Azure CLI behavior, which nothing in this repository verifies.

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

# Set the SPA redirect URIs (replaces the list, so include every URI to keep)
az rest --method PATCH \
  --url "https://graph.microsoft.com/v1.0/applications/<OBJECT-ID>" \
  --headers "Content-Type=application/json" \
  --body '{"spa":{"redirectUris":["https://exp.arolariu.ro/admin"]}}'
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

The next template deployment overwrites manual changes. For a lasting change, edit `infra/Azure/Bicep/sites/exp-arolariu-ro.bicep`.

### Troubleshooting 401 errors

| Symptom                   | Cause                                     | Fix                                                    |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------ |
| 401 with valid token      | `accessTokenAcceptedVersion` is null (v1) | Set to `2` via Graph API                               |
| 401 after Easy Auth PUT   | PUT replaced `allowedPrincipals`          | Re-apply full config with all principal IDs            |
| 401 for specific UAMI     | Principal ID not in `allowedPrincipals`   | Add the UAMI's **principal/object ID** (not client ID) |
| 401 in CI but not runtime | CI uses different identity than runtime   | Check which `AZURE_CLIENT_ID` the workflow sets        |

## Configuration sources

### Local

- Source: `config.json`
- Override path: `EXP_LOCAL_CONFIG_PATH`
- Fallback: `config.template.json`
- Docker Compose mounts `config.docker.json`, whose endpoint values must use Docker DNS names such as `http://cosmosdb:8081/`; containerized
  callers reach exp through `EXP_PROXY_URL=http://exp:8080`
- Aspire writes `config.aspire.json` from `config.docker.json`. It replaces the SQL, Cosmos, Blob storage, and API endpoints and keeps every
  other value
- When the file does not exist, exp logs a warning and loads the fallback. When the file is not valid JSON, exp logs an error and starts
  with no keys
- Git ignores `config.json`, `config.docker.json`, and `config.aspire.json`

### Azure

- Source: Azure App Configuration plus Key Vault references
- Required setting: `AZURE_APPCONFIG_ENDPOINT`; exp does not start without it
- Identity: `DefaultAzureCredential` with optional `AZURE_CLIENT_ID`
- Optional selector: `EXP_ENVIRONMENT`

## Snapshot lifecycle

```mermaid
flowchart TD
    Startup[App startup] --> Prime[main.py lifespan calls load_config()]
    Prime --> Snapshot[(In-memory snapshot)]
    Snapshot --> Request[Request needs config]
    Request --> Refresh{Loaded and refresh due?}
    Refresh -->|no| Serve[Serve detached copy]
    Refresh -->|yes| Reload[Reload from local JSON or Azure App Configuration]
    Reload --> Snapshot
    Serve --> Consumer[Endpoint builds typed response]
```

The first request after the interval triggers the reload. Each `label` has its own snapshot on the same interval. Nothing reloads the
configuration on demand: wait for the interval, or restart the process.

## OpenTelemetry runtime

- Local and proxy mode export traces and metrics to the console.
- Azure mode exports traces, metrics, and logs directly to Azure Monitor / Application Insights when `APPLICATIONINSIGHTS_CONNECTION_STRING`
  is set.
- When `OTEL_EXPORTER_OTLP_ENDPOINT` is set (Aspire sets it to the dashboard endpoint), traces, metrics, and logs are also exported via
  OTLP/HTTP to that endpoint.
- Azure exporters use `APPLICATIONINSIGHTS_CONNECTION_STRING` plus `DefaultAzureCredential`, honoring `AZURE_CLIENT_ID` when a user-assigned
  managed identity is configured.
- Python logs stay correlated with the active trace/span IDs.
- Azure Monitor offline storage is disabled so telemetry export does not create retry files on disk and the microservice remains stateless.
- `traceparent` remains the primary cross-service correlation mechanism.
- `X-Request-Id` is preserved when supplied by upstream callers and generated only when missing.
- Logs and span attributes expose both trace-level identifiers and the supplemental request ID so operators can pivot cleanly between
  website, API, and exp traffic.

```mermaid
flowchart LR
    Request[Incoming HTTP request] --> HttpSpan[FastAPIInstrumentor HTTP span]
    HttpSpan --> Manual[Manual spans in config/loader.py and security/authz.py]
    Manual --> EndpointAttrs[Endpoint span attributes in api/*]
    Manual --> Meter[Custom counters, histograms, and observable gauges]
    HttpSpan --> Logs[Correlated Python logs]

    subgraph Local[Local and proxy mode]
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

| Name                                  | Required       | Description                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `INFRA`                               | Yes            | `azure`, `local`, or `proxy`. When it is missing, exp loads the local file but answers valid `/api/v1/*` requests with `500`                                                                                                                                                                                                                           |
| `AZURE_APPCONFIG_ENDPOINT`            | Azure only     | Azure App Configuration endpoint (e.g., `https://<name>.azconfig.io`); exp does not start without it                                                                                                                                                                                                                                                   |
| `AZURE_CLIENT_ID`                     | Azure only     | User-assigned managed identity client ID for App Config + Key Vault access and telemetry export                                                                                                                                                                                                                                                        |
| `EXP_CALLER_API_IDS`                  | Azure only     | Comma-separated principal IDs allowed as `api` target                                                                                                                                                                                                                                                                                                  |
| `EXP_CALLER_WEBSITE_IDS`              | Azure only     | Comma-separated principal IDs allowed as `website` target                                                                                                                                                                                                                                                                                              |
| `EXP_CALLER_INFRA_IDS`                | Azure only     | Comma-separated principal IDs for Infrastructure UAMI (merged into both targets). Alternative: append the infra ID to both `API_IDS` and `WEBSITE_IDS`                                                                                                                                                                                                 |
| `EXP_CONFIG_REFRESH_INTERVAL_SECONDS` | Optional       | Snapshot refresh interval in seconds (default `300`; `0` disables automatic refresh; invalid or negative values fall back to `300`)                                                                                                                                                                                                                    |
| `EXP_LOCAL_SHARED_TOKEN`              | Optional       | Shared token for local/proxy mode                                                                                                                                                                                                                                                                                                                      |
| `EXP_LOCAL_CONFIG_PATH`               | Optional       | Path (absolute, or relative to the working directory) to an alternate local config JSON (Aspire: `config.aspire.json`; selfhost: `/app/config.docker.json`)                                                                                                                                                                                            |
| `EXP_ENVIRONMENT`                     | Optional       | Azure App Configuration label for the default snapshot (requests without an honored `label`): `Production` (exact case) selects `PRODUCTION`; any other value, or unset, selects `DEVELOPMENT`. Falls back to `AZURE_FUNCTIONS_ENVIRONMENT`, then `ENVIRONMENT`. Also used as the telemetry deployment environment. The Bicep template does not set it |
| `EXP_ENTRA_APP_CLIENT_ID`             | Azure admin UI | Entra ID app registration client ID used by the `/admin` sign-in; falls back to `MICROSOFT_PROVIDER_AUTHENTICATION_CLIENT_ID`                                                                                                                                                                                                                          |
| `AZURE_TENANT_ID`                     | Azure admin UI | Tenant ID for the `/admin` tenant check; falls back to `WEBSITE_AUTH_AAD_ALLOWED_TENANTS`                                                                                                                                                                                                                                                              |
| `COMMIT_SHA` / `EXP_SERVICE_VERSION`  | Optional       | Telemetry `service.version` (defaults to the `pyproject.toml` version); `COMMIT_SHA` is also shown on the `/admin` page, and the deployment workflow sets it                                                                                                                                                                                           |

### Telemetry settings

| Name                                      | Required        | Description                                                                                                                                                |
| ----------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APPLICATIONINSIGHTS_CONNECTION_STRING`   | Azure telemetry | Application Insights connection string for Azure Monitor OTel exporters                                                                                    |
| `EXP_OTEL_ENABLED`                        | Optional        | Enables or disables OpenTelemetry bootstrap (defaults to `true`)                                                                                           |
| `EXP_OTEL_EXCLUDED_URLS`                  | Optional        | Comma-delimited regexes, matched against the full request URL, excluded from FastAPI traces and HTTP metrics; replaces the default health-probe patterns   |
| `EXP_OTEL_TRACE_SAMPLE_RATIO`             | Optional        | Trace sampling ratio between `0.0` and `1.0` (default `1.0`)                                                                                               |
| `EXP_OTEL_METRIC_EXPORT_INTERVAL_SECONDS` | Optional        | Export cadence for the console, Azure, and OTLP metric readers (default `60`)                                                                              |
| `EXP_OTEL_LOG_LEVEL`                      | Optional        | Root Python log level used when telemetry bootstraps logging correlation (default `INFO`)                                                                  |
| `EXP_OTEL_CONSOLE_TRACE_EXPORT_ENABLED`   | Optional        | Enables local console trace export; defaults to `true` outside Azure                                                                                       |
| `EXP_OTEL_CONSOLE_METRIC_EXPORT_ENABLED`  | Optional        | Enables local console metric export; defaults to `true` outside Azure                                                                                      |
| `EXP_OTEL_CONSOLE_LOG_EXPORT_ENABLED`     | Optional        | Enables OTel log export to the local console; defaults to `false` to avoid duplicate local log lines                                                       |
| `OTEL_EXPORTER_OTLP_ENDPOINT`             | Optional        | Enables OTLP/HTTP export of traces, metrics, and logs to this endpoint (Aspire sets it to the dashboard)                                                   |
| `OTEL_SUPPRESS_HEALTH_TELEMETRY`          | Optional        | Keeps `/health`, `/api/health`, and `/api/ready` probe traffic out of request logs, traces, and HTTP metrics. Enabled when unset; only `false` disables it |

### Azure platform settings (managed by App Service / Easy Auth)

App Service reads these settings. The Bicep template sets only `WEBSITES_PORT`; the others exist only when the platform or an operator adds
them. exp code does **not** consume them directly, except where noted:

| Name                                          | Purpose                                                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `WEBSITES_PORT`                               | Port that App Service forwards requests to (`8080`)                                                                                     |
| `DOCKER_REGISTRY_SERVER_URL`                  | ACR endpoint for image pulls with a password. Not needed: `acrUseManagedIdentityCreds` makes App Service pull with the managed identity |
| `DOCKER_REGISTRY_SERVER_USERNAME`             | ACR pull credential username. Not needed, for the same reason                                                                           |
| `DOCKER_REGISTRY_SERVER_PASSWORD`             | ACR pull credential password. Not needed, for the same reason                                                                           |
| `MICROSOFT_PROVIDER_AUTHENTICATION_SECRET`    | Easy Auth v2 app registration client secret. The template configures none                                                               |
| `MICROSOFT_PROVIDER_AUTHENTICATION_CLIENT_ID` | Client ID of the Easy Auth provider; `api/admin.py` reads it when `EXP_ENTRA_APP_CLIENT_ID` is empty                                    |
| `WEBSITE_AUTH_AAD_ALLOWED_TENANTS`            | Entra ID tenant restriction for Easy Auth; `api/admin.py` also reads it as the fallback tenant for the admin check                      |
| `WEBSITES_ENABLE_APP_SERVICE_STORAGE`         | Persistent storage mount. Not needed: exp is stateless                                                                                  |
| `ApplicationInsightsAgent_EXTENSION_VERSION`  | App Insights agent version. Not needed: exp exports its own telemetry                                                                   |
| `XDT_MicrosoftApplicationInsights_Mode`       | App Insights instrumentation mode. Not needed, for the same reason                                                                      |

## Local development

### Run with Docker Compose

Aspire is the default local mode: `npm run dev -- --engine rancher` (or `--engine podman`) runs exp natively on `http://localhost:5002` with
`INFRA=local` and a `config.aspire.json` generated from `config.docker.json`. For container parity, use
`npm run dev:selfhost -- --engine rancher` (or `--engine podman`). See the [local-environment runbook](../../infra/Local/readme.md).

Both modes read the gitignored `config.docker.json`. Create it from the template and fill in your values first:

```powershell
cp sites/exp.arolariu.ro/config.template.json sites/exp.arolariu.ro/config.docker.json
```

In the new file:

- Replace the Clerk and JWT placeholders.
- Set `Endpoints:Observability:Telemetry` to an empty string. The API reads any other value as an Azure Monitor connection string, and it
  stops at startup when the value is not one.
- For selfhost, point the `Endpoints:*` values at the Compose network, as the runbook explains. Aspire replaces those endpoints itself.

To start only the exp container:

```powershell
docker network create arolariu-network
docker compose -f infra/Local/Storage/docker-compose.yml up -d exp
```

The [container guide](../../infra/containers/README.md) shows how to build and run the image without Compose.

Smoke checks:

```powershell
Invoke-WebRequest -Uri "http://localhost:5002/api/health"
Invoke-WebRequest -Uri "http://localhost:5002/api/ready"   # keysLoaded must not be 0
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/build-time?for=website" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/config?name=Endpoints:Service:Api" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/config?name=Auth:JWT:Secret" -Headers @{ "X-Exp-Target" = "website" }
Invoke-WebRequest -Uri "http://localhost:5002/api/v1/run-time?for=website" -Headers @{ "X-Exp-Target" = "website" }
```

### Run tests

```powershell
cd sites/exp.arolariu.ro
python -m pytest -q
python -m ruff check .
```

From the repository root, `npm run test:exp` (installs `requirements-dev.txt`, then runs pytest) and `npm run lint:exp` (runs `ruff check`)
cover the same checks. Both use the tools on your `PATH`: if `npm run setup` prepared Python, activate `sites/exp.arolariu.ro/.venv` first.

The deployment workflow also runs a security scan and a coverage gate:

```powershell
python -m bandit -q -r . --exclude "./*test*"
python -m pytest --cov=. --cov-fail-under=85
```

### Run directly

```powershell
cd sites/exp.arolariu.ro
$env:INFRA = "local"
python -m uvicorn main:app --host 127.0.0.1 --port 5002
```

On POSIX shells, use `INFRA=local python -m uvicorn main:app --host 127.0.0.1 --port 5002`. Without `INFRA`, valid `/api/v1/*` requests
return `500`. From the repository root, `npm run dev:exp` sets `INFRA=local` and starts exp with reload on port 5002. Both ways read
`config.json`, or `config.template.json` when that file does not exist.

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

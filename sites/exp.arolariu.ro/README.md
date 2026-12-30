# exp.arolariu.ro

`exp` is the configuration service for arolariu.ro. The API and the website server read their settings, secrets and feature flags from it
over HTTP. It stores nothing itself: in Azure it reads Azure App Configuration and Key Vault, and locally it reads a JSON file.

> **Server-only.** Responses contain secrets. Call exp only from the API and from website server code: Server Components, Server Actions,
> route handlers and `server-only` modules. Never call it from browser code.

- `config/catalog.py` defines which keys and flags each target may read, and which keys are required.
- `models.py` defines every response.

## Consumers

| Consumer                                  | Request                                   | When                                                |
| ----------------------------------------- | ----------------------------------------- | --------------------------------------------------- |
| API                                       | `/config`, once for each of its keys      | At startup, then every five minutes                 |
| Website server                            | `/run-time?for=website`                   | Once at startup, so a changed value needs a restart |
| Website server                            | `/config`, for keys such as feature flags | When it needs the value. It caches the answer       |
| `npm run generate:env` with `INFRA=azure` | `/build-time?for=website`                 | When you run it                                     |

They find exp through `EXP_PROXY_URL`. Without it, they use `https://exp.arolariu.ro` in Azure and `http://exp` elsewhere.

## Routes

| Route                                 | Returns                                                                       | Status codes                      |
| ------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------- |
| `GET /api/health`                     | Liveness, plus counters for this process that reset on restart                | `200`                             |
| `GET /api/ready`                      | Whether the configuration snapshot can be read                                | `200`, `503`                      |
| `GET /api/v1/build-time?for=<target>` | The target's build-time document                                              | `200`, `400`, `401`, `403`, `500` |
| `GET /api/v1/run-time?for=<target>`   | The target's run-time document and feature flags                              | `200`, `400`, `401`, `403`, `500` |
| `GET /api/v1/config?name=<key>`       | One value, with the targets and documents that use it                         | `200`, `400`, `401`, `403`, `500` |
| `GET /admin`                          | Operator page for viewing and editing configuration, served by `api/admin.py` | `200`                             |

The targets are `api` and `website`. Responses under `/api/v1/` are sent with `Cache-Control: no-store`.

| Status | Meaning under `/api/v1/`                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | A query parameter is missing, malformed or unknown, or `X-Exp-Target` is required                                                   |
| `401`  | In Azure, the request carries no caller identity. Locally, the shared token is configured and `X-Exp-Local-Token` does not match it |
| `403`  | The caller, or the target named in `X-Exp-Target`, is not allowed for this resource                                                 |
| `500`  | A required key is missing from the store, or `INFRA` is missing or invalid                                                          |

`name` is a key such as `Endpoints:Service:Api` or a feature flag ID such as `website.commander.enabled`.

No consumer requests the `api` documents, and they currently fail with `500`: the response model requires `Endpoints:AI:OpenAI`, which the
catalog does not list.

### Choose a target

A key can belong to both targets. The header `X-Exp-Target: api` or `X-Exp-Target: website` says which one you act for.

- On `/config`, send it when the key is shared. Without it, local and proxy mode return `400`. Azure returns `400` only when your identity
  may read more than one of the key's targets.
- On `/build-time` and `/run-time` it is optional, because `for` already names the target.
- Naming a target that the resource does not belong to returns `403`.

### Choose a label

`label=PRODUCTION` or `label=DEVELOPMENT` selects an Azure App Configuration label for one request. Letter case does not matter. Other
values are ignored, and so is every label outside Azure mode; those requests use the default snapshot, which `EXP_ENVIRONMENT` selects.

The API always sends `PRODUCTION`. The website derives its label from `SITE_ENV`.

### Errors

Handled failures under `/api/v1/` return `{"error": "<message>"}`. When required keys are missing from the store, the body also lists them
in `missingRequiredKeys`. The model reserves `deniedKeys` and `invalidKeys`, which nothing sets yet.

## Feature flags

Store a flag as `FeatureManagement:<id>` with a boolean string: `true`/`false`, `1`/`0`, `yes`/`no` or `on`/`off`. Register its bare ID in
`feature_ids` in `config/catalog.py`.

exp also accepts the Azure App Configuration form, `.appconfig.featureflag/<id>` with JSON that contains `enabled`. The two routes resolve
flags differently:

- `/run-time` returns a boolean. It reads `FeatureManagement:<id>` first and the JSON form second. The first one present decides the result:
  if its value is unreadable, exp logs a warning and returns `false`. A flag that is not stored is `false`.
- `/config` returns the stored string. It reads the bare `<id>` first and `FeatureManagement:<id>` second. It ignores the JSON form and
  returns an empty string when neither key exists.

## Configuration sources

`INFRA` selects the source:

- `azure`: Azure App Configuration at `AZURE_APPCONFIG_ENDPOINT`, including the Key Vault secrets it references. exp signs in with
  `DefaultAzureCredential`.
- `local` or `proxy`: the JSON file at `EXP_LOCAL_CONFIG_PATH`, or `config.json` when that is not set. If the file does not exist, exp logs
  a warning and loads `config.template.json`. If the file is not valid JSON, exp logs an error and starts with no keys.

| Local file             | Created by                         | Read by                                    |
| ---------------------- | ---------------------------------- | ------------------------------------------ |
| `config.template.json` | Committed, with placeholder values | exp, as the fallback                       |
| `config.docker.json`   | You, from the template             | The exp container, and Aspire as its input |
| `config.aspire.json`   | Aspire, from `config.docker.json`  | exp under Aspire                           |
| `config.json`          | You, optional                      | `npm run dev:exp` and direct runs          |

Git ignores every file except the template. The [local environment runbook](../../infra/Local/readme.md) explains which values
`config.docker.json` needs.

exp loads its snapshot at startup. After `EXP_CONFIG_REFRESH_INTERVAL_SECONDS`, the next request that needs configuration reloads it. Each
`label` has its own snapshot on the same interval.

In Azure, the `/admin` page saves an edit to App Configuration under the selected label. Any other edit changes only the running process and
is lost at the next reload or restart.

## Environment variables

### Application

| Variable                                     | Used in      | Purpose                                                                                                                                                                                                                                |
| -------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INFRA`                                      | Every mode   | `azure`, `local` or `proxy`. Always set it: without it, exp loads the local file but answers valid `/api/v1/` requests with `500`                                                                                                      |
| `AZURE_APPCONFIG_ENDPOINT`                   | Azure        | App Configuration endpoint. exp does not start without it                                                                                                                                                                              |
| `AZURE_CLIENT_ID`                            | Azure        | Client ID of the managed identity that reads App Configuration and Key Vault and exports telemetry                                                                                                                                     |
| `EXP_CALLER_API_IDS`                         | Azure        | Comma-separated principal IDs that may read the `api` target                                                                                                                                                                           |
| `EXP_CALLER_WEBSITE_IDS`                     | Azure        | Comma-separated principal IDs that may read the `website` target                                                                                                                                                                       |
| `EXP_CALLER_INFRA_IDS`                       | Azure        | Comma-separated principal IDs that may read both targets                                                                                                                                                                               |
| `EXP_ENVIRONMENT`                            | Azure        | Default label. `Production`, in exactly this case, selects `PRODUCTION`; anything else selects `DEVELOPMENT`. Falls back to `AZURE_FUNCTIONS_ENVIRONMENT`, then `ENVIRONMENT`. Telemetry also reports it as the deployment environment |
| `EXP_ENTRA_APP_CLIENT_ID`, `AZURE_TENANT_ID` | Azure        | App registration and tenant for the `/admin` sign-in                                                                                                                                                                                   |
| `EXP_CONFIG_REFRESH_INTERVAL_SECONDS`        | Every mode   | Default `300`. `0` turns automatic reloads off. Invalid and negative values use the default                                                                                                                                            |
| `EXP_LOCAL_CONFIG_PATH`                      | Local, proxy | Path to the JSON file, absolute or relative to the working directory                                                                                                                                                                   |
| `EXP_LOCAL_SHARED_TOKEN`                     | Local, proxy | When set, `/api/v1/` requests must send the same value in `X-Exp-Local-Token`                                                                                                                                                          |
| `COMMIT_SHA`, `EXP_SERVICE_VERSION`          | Every mode   | Version reported in telemetry. Defaults to the version in `pyproject.toml`                                                                                                                                                             |

[`exp-arolariu-ro.bicep`](../../infra/Azure/Bicep/sites/exp-arolariu-ro.bicep) sets the Azure values except `EXP_ENVIRONMENT`. The
deployment workflow sets `COMMIT_SHA`.

### Telemetry

Outside Azure, exp prints traces and metrics to the console. In Azure, it sends traces, metrics and logs to Azure Monitor. It also sends all
three to an OTLP endpoint when one is set.

Responses carry `X-Request-Id`. exp keeps the caller's value or creates one, and logs it with the trace ID.

| Variable                                  | Default                | Purpose                                                                                                                              |
| ----------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `APPLICATIONINSIGHTS_CONNECTION_STRING`   | Not set                | Turns on Azure Monitor export in Azure mode                                                                                          |
| `OTEL_EXPORTER_OTLP_ENDPOINT`             | Not set                | Turns on OTLP/HTTP export of traces, metrics and logs. Aspire sets it                                                                |
| `EXP_OTEL_ENABLED`                        | `true`                 | Turns telemetry on or off                                                                                                            |
| `EXP_OTEL_TRACE_SAMPLE_RATIO`             | `1.0`                  | Share of traces to keep, from `0.0` to `1.0`                                                                                         |
| `EXP_OTEL_METRIC_EXPORT_INTERVAL_SECONDS` | `60`                   | Time between metric exports, for every exporter                                                                                      |
| `EXP_OTEL_LOG_LEVEL`                      | `INFO`                 | Root log level                                                                                                                       |
| `EXP_OTEL_CONSOLE_TRACE_EXPORT_ENABLED`   | `true` outside Azure   | Prints traces to the console                                                                                                         |
| `EXP_OTEL_CONSOLE_METRIC_EXPORT_ENABLED`  | `true` outside Azure   | Prints metrics to the console                                                                                                        |
| `EXP_OTEL_CONSOLE_LOG_EXPORT_ENABLED`     | `false`                | Prints OpenTelemetry log records in addition to the normal log lines                                                                 |
| `OTEL_SUPPRESS_HEALTH_TELEMETRY`          | On                     | Keeps health probes out of request logs, traces and HTTP metrics. Only `false` turns it off                                          |
| `EXP_OTEL_EXCLUDED_URLS`                  | The health probe paths | Comma-separated regular expressions, matched against the full request URL. Matching requests are left out of traces and HTTP metrics |

## Azure authentication

In Azure, service callers pass two checks:

1. **App Service authentication (Easy Auth)** validates the caller's Microsoft Entra ID token and accepts only the managed identities listed
   in the Bicep template.
2. **`security/authz.py`** takes the identity that Easy Auth forwards and looks up which targets it may read in the `EXP_CALLER_*_IDS`
   settings.

The template sets both lists. They hold managed identity **principal (object) IDs**, not client IDs. To add or replace a caller, change both
lists in the template and deploy it again.

### Create the app registration

You need one registration per tenant.

1. Create it with the command in [`main.bicepparam`](../../infra/Azure/Bicep/main.bicepparam), and set `expEntraAppClientId` in that file to
   its client ID.
2. Set its Application ID URI to `api://<client-id>`. Callers request the scope `api://<client-id>/.default`.
3. Make it issue v2 tokens. Easy Auth is configured with the tenant's `/v2.0` issuer, and a registration without an explicit version issues
   v1 tokens.

   ```bash
   # Prints 2 when the registration issues v2 tokens
   az ad app show --id <client-id> --query "api.requestedAccessTokenVersion"

   # <object-id> is the registration's object ID, not its client ID
   az rest --method PATCH \
     --url "https://graph.microsoft.com/v1.0/applications/<object-id>" \
     --headers "Content-Type=application/json" \
     --body '{"api":{"requestedAccessTokenVersion":2}}'
   ```

4. Add `https://exp.arolariu.ro/admin` as a single-page application redirect URI. The `/admin` sign-in returns to it.
5. Deploy the template as described in the [deployment guide](../../infra/Azure/Bicep/DEPLOYMENT_GUIDE.md).

The callers contain the client ID too. When it changes, search the repository for the old value and replace it: the API, the website,
`scripts/commands/generate/env.ts` and their tests use it.

### Call exp and verify a deployment

A caller requests a token for that scope with its managed identity and sends it as `Authorization: Bearer <token>`. The API and the website
do this in code.

To verify a deployment, use a host that the site's access restrictions admit and an identity that may read the `website` target:

```bash
curl https://exp.arolariu.ro/api/health

TOKEN=$(az account get-access-token --resource "api://<client-id>" --query accessToken -o tsv)
curl -H "Authorization: Bearer $TOKEN" "https://exp.arolariu.ro/api/v1/config?name=Endpoints:Service:Api"
```

- A rejection with a JSON `error` field comes from exp: check the `EXP_CALLER_*_IDS` settings.
- Any other `401` or `403` comes from App Service: check the token version, the identities in the template and the access restrictions.

Nothing in this repository tests these Azure CLI commands.

## Run and check

From the repository root:

```bash
npm run dev:exp    # exp only, on http://localhost:5002, reloading on change
npm run lint:exp   # Ruff
npm run test:exp   # pytest
```

`dev:exp` and `test:exp` use the `python` on your `PATH`. If `npm run setup` prepared Python for you, activate `sites/exp.arolariu.ro/.venv`
first.

`npm run dev` starts exp together with the other services; the [development guide](../../DEVELOPMENT.md) covers setup. To run only the
container, see the [container guide](../../infra/containers/README.md).

Local and proxy mode are for development on your own machine. Never expose the exp port to other machines.

To run exp without the repository scripts, start it from `sites/exp.arolariu.ro`:

```powershell
python -m pip install -r requirements-dev.txt
$env:INFRA = "local"
python -m uvicorn main:app --reload --host 127.0.0.1 --port 5002
```

Then check it:

```bash
curl http://localhost:5002/api/health
curl -H "X-Exp-Target: website" "http://localhost:5002/api/v1/config?name=Auth:JWT:Issuer"
```

The deployment workflow also runs a security scan and a coverage gate. Run them from the same folder:

```bash
python -m bandit -q -r . --exclude "./*test*"
python -m pytest --cov=. --cov-fail-under=85
```

## Deploy

Pushes to `main` that change this folder run [`official-exp-trigger.yml`](../../.github/workflows/official-exp-trigger.yml), which checks,
tests, builds and deploys the image. Start manual runs from `main`; `infrastructure=local` uploads the image as a build artifact instead of
deploying it.

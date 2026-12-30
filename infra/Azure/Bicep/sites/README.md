# Sites

This module creates the App Services and Static Web Apps that run the platform.

| Resource           | Hostname                         | Runs on          | Identity | Deployed by                    |
| ------------------ | -------------------------------- | ---------------- | -------- | ------------------------------ |
| `www-arolariu-ro`  | `arolariu.ro`, `www.arolariu.ro` | Production plan  | Frontend | `official-website-release.yml` |
| `api-arolariu-ro`  | `api.arolariu.ro`                | Production plan  | Backend  | `official-api-trigger.yml`     |
| `dev-arolariu-ro`  | `dev.arolariu.ro`                | Development plan | Frontend | `official-website-release.yml` |
| `exp-arolariu-ro`  | `exp.arolariu.ro`                | Development plan | Backend  | `official-exp-trigger.yml`     |
| `docs-arolariu-ro` | `docs.arolariu.ro`               | Static Web App   | None     | `official-docs-trigger.yml`    |
| `cv-arolariu-ro`   | `cv.arolariu.ro`                 | Static Web App   | None     | `official-cv-trigger.yml`      |

## Container images

The App Services run containers. Bicep sets only a starting runtime in `linuxFxVersion`, and the workflows replace it with an image from the
container registry. Every template deployment puts the starting runtime back, so
[deploy the applications](../DEPLOYMENT_GUIDE.md#deploy-the-applications) again afterwards.

## exp

exp is the configuration service for the website and the API.

### Access

- The App Service access restrictions reject calls from outside Azure. A call from your own machine gets a 403.
- For the configuration API, Easy Auth then accepts the frontend, backend and infrastructure identities.

The [exp README](../../../../sites/exp.arolariu.ro/README.md) explains the App Registration, the sign-in checks, and how to add a caller.

### Settings

| Setting                                 | Value                                       |
| --------------------------------------- | ------------------------------------------- |
| `WEBSITES_PORT`                         | `8080`                                      |
| `INFRA`                                 | `azure`                                     |
| `AZURE_CLIENT_ID`                       | Client ID of the backend identity           |
| `AZURE_TENANT_ID`                       | Tenant of the deployment                    |
| `AZURE_APPCONFIG_ENDPOINT`              | URL of the App Configuration store          |
| `APPLICATIONINSIGHTS_CONNECTION_STRING` | Connection string from `observability`      |
| `EXP_ENTRA_APP_CLIENT_ID`               | Client ID of the exp App Registration       |
| `EXP_CALLER_API_IDS`                    | Principal ID of the backend identity        |
| `EXP_CALLER_WEBSITE_IDS`                | Principal ID of the frontend identity       |
| `EXP_CALLER_INFRA_IDS`                  | Principal ID of the infrastructure identity |
| `EXP_CONFIG_REFRESH_INTERVAL_SECONDS`   | `300`                                       |

- `official-exp-trigger.yml` adds `COMMIT_SHA`. A template deployment removes it.
- Bicep does not set `EXP_ENVIRONMENT`, so a request without a label gets the `DEVELOPMENT` values. The website and the API always send a
  label.
- Always On is off. The first request after a quiet period starts the container, so the website and the API retry when they start.

## Hostnames

Create the `exp.arolariu.ro` hostname by hand. The website and the API call `https://exp.arolariu.ro`, and no template defines it. You need
the same parts that `bindings/api-arolariu-ro-bindings.bicep` creates for the API: a CNAME record, an `asuid` TXT record, a hostname binding
and a managed certificate.

[Front Door](../network/README.md) serves the apex and `www`. The `bindings` module creates the other hostnames.

## Gotchas

- Test the website through `https://arolariu.ro`. Its `azurewebsites.net` name restricts access and answers 403.
- The API sets its CORS policy in code. The CORS settings in Bicep apply only to the website and the dev site.

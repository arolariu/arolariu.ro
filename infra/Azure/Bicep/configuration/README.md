# Configuration

This module creates the App Configuration store and the Key Vault. exp is the only application that reads App Configuration. The website,
the dev site and the API ask exp for their values.

## Values to fill in

Bicep seeds App Configuration with plain key-values under the `DEVELOPMENT` and `PRODUCTION` labels. Site metadata, the JWT issuer and
audience, the API URL and the feature flags are ready to use. The other values are empty. Fill these in after the first deployment:

| Key                                        | Value                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `Endpoints:Database:SQL`                   | SQL connection string                                                  |
| `Endpoints:Database:NoSQL`                 | Cosmos DB account URL, not a connection string with a key              |
| `Endpoints:Storage:Blob`                   | Blob endpoint of the storage account                                   |
| `Endpoints:AI:OCR`, `Endpoints:AI:OCR:Key` | AI Foundry endpoint and account key, for documents and language models |
| `Endpoints:Observability:Telemetry`        | Application Insights connection string for the API                     |
| `Auth:JWT:Secret`, `Auth:Clerk:*`          | Signing secret and Clerk keys                                          |
| `Identity:Tenant:Id`                       | Entra ID tenant                                                        |
| `Communication:Email:ApiKey`               | Resend key; leave it empty to turn email off                           |

The API always asks for the `PRODUCTION` label. The website asks for the label that matches its `SITE_ENV`.

Bicep also creates Key Vault secrets with placeholder values. No application reads them until you replace a value in App Configuration with
a Key Vault reference. exp then resolves the reference with the backend identity.

## When a change takes effect

- **exp** reloads on the first request after five minutes (`EXP_CONFIG_REFRESH_INTERVAL_SECONDS`).
- **The API** asks exp again every five minutes. Clients that it creates once, such as the Azure OpenAI client, keep the old value until a
  restart.
- **The website and the dev site** read their values once, at startup. Restart them.

A changed Key Vault secret reaches the applications only through a reference in App Configuration.

## Limits

- App Configuration runs on the Free tier. It allows 1,000 requests per day and has no soft delete, purge protection or private endpoints.
  The options that `appConfiguration.bicep` turns off are tier limits, not oversights.
- Key Vault uses role assignments only and has no access policies.
- Key Vault has purge protection. A deleted vault stays soft-deleted for 90 days, and nobody can purge it earlier.

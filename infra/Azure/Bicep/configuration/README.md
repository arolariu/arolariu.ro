# ⚙️ Configuration Module

This module deploys the configuration management infrastructure for the arolariu.ro platform, providing centralized configuration and
secrets management through Azure App Configuration and Key Vault.

## 📋 Overview

The configuration infrastructure implements a secure, centralized configuration management system that:

- Separates sensitive secrets (Key Vault) from application configuration (App Configuration)
- Enables secure access through Managed Identities
- Supports environment-specific configurations

## 📁 Module Files

| File                     | Purpose                                  |
| ------------------------ | ---------------------------------------- |
| `deploymentFile.bicep`   | Orchestrates configuration deployments   |
| `keyVault.bicep`         | Azure Key Vault for secrets              |
| `keyVault.json`          | Key Vault secrets data (imported)        |
| `appConfiguration.bicep` | Azure App Configuration store            |
| `appConfiguration.json`  | App Configuration values data (imported) |

## Architecture Diagram

```mermaid
graph TB
    subgraph "Consumers"
        WA_PROD[arolariu.ro]
        WA_DEV[dev.arolariu.ro]
        WA_API[api.arolariu.ro]
        WA_EXP[exp.arolariu.ro]
    end

    subgraph "App Configuration"
        AC[App Configuration Store<br/>Free SKU]
        CONFIG[Key-values<br/>DEVELOPMENT / PRODUCTION labels]
    end

    subgraph "Key Vault"
        KV[Key Vault<br/>Standard SKU]
        SECRETS[Secrets:<br/>DEVELOPMENT-* / PRODUCTION-*<br/>Placeholder values]
        RBAC[RBAC Role Assignments]
    end

    subgraph "Managed Identities"
        MI_INFRA[Infrastructure Identity]
        MI_FRONTEND[Frontend Identity]
        MI_BACKEND[Backend Identity]
    end

    WA_PROD ==>|Asks for values| WA_EXP
    WA_DEV ==>|Asks for values| WA_EXP
    WA_API ==>|Asks for values| WA_EXP
    WA_EXP ==>|Reads Configuration| AC

    AC --> CONFIG

    KV --> SECRETS
    KV --> RBAC

    MI_INFRA --> RBAC
    MI_BACKEND --> RBAC

    MI_INFRA -.->|Data Reader| AC
    MI_FRONTEND -.->|Data Reader| AC
    MI_BACKEND -.->|Data Reader + Contributor| AC

    classDef consumer fill:#bbf,stroke:#333,stroke-width:2px
    classDef config fill:#fbf,stroke:#333,stroke-width:2px
    classDef vault fill:#f66,stroke:#333,stroke-width:2px
    classDef identity fill:#f9f,stroke:#333,stroke-width:2px

    class WA_PROD,WA_DEV,WA_API,WA_EXP consumer
    class AC,CONFIG config
    class KV,SECRETS,RBAC vault
    class MI_INFRA,MI_FRONTEND,MI_BACKEND identity
```

## Components

### Azure Key Vault

The Key Vault serves as the secure secrets store for all sensitive configuration values.

#### Specifications

- **SKU**: Standard
- **Soft Delete**: Enabled (90 days retention)
- **Purge Protection**: Enabled; a deleted vault stays soft-deleted for 90 days, and nobody can purge it earlier
- **Access Model**: Azure RBAC (`enableRbacAuthorization: true`; no access policies) — role assignments in `rbac/key-vault-rbac.bicep`

#### Stored Secrets

The template creates 20 secrets from [`keyVault.json`](keyVault.json). Each base name below exists as `DEVELOPMENT-<name>` and
`PRODUCTION-<name>`, is seeded with a placeholder value, and must be replaced after deployment. No application reads these secrets until an
App Configuration value refers to them (see [Key Vault References](#key-vault-references)).

| Group          | Secret base names                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Authentication | `JWT-SECRET`, `ClerkPublishableKey`, `ClerkSecretKey`                                                                                      |
| Communication  | `ResendKey`                                                                                                                                |
| Endpoints      | `NoSqlServerEndpoint`, `SQLServerEndpoint`, `CacheEndpoint`, `CognitiveServicesEndpoint`, `StorageEndpoint`, `ApplicationInsightsEndpoint` |

### Azure App Configuration

The App Configuration service provides centralized configuration management with versioning and feature flags.

#### Specifications

- **SKU**: Free (1000 requests/day, 10MB storage), without soft delete, purge protection or private endpoints; the options that
  `appConfiguration.bicep` turns off are tier limits, not oversights
- **Authentication**: Local authentication disabled (`disableLocalAuth: true`); Entra ID / managed identity only

#### Configuration Types

##### Seeded Key-Values

App Configuration is seeded with 21 plain key-values × `DEVELOPMENT`/`PRODUCTION` labels from
[`appConfiguration.json`](appConfiguration.json) (some intentionally empty), under the `Identity:`, `Site:`, `Auth:`, `Endpoints:`,
`Communication:` and `FeatureManagement:` key prefixes.

Site metadata, the JWT issuer and audience, the API URL and the feature flags are ready to use. Fill in the empty values after the first
deployment:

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

`Identity:Subscription:Id` is seeded as well, but no application reads it.

##### Key Vault References

The template creates no Key Vault references. If they are added post-deployment, exp's App Configuration provider resolves them with the
backend managed identity.

### Managed Identities

Three managed identities provide secure, passwordless access. Their role assignments are defined in `rbac/key-vault-rbac.bicep` and
`rbac/app-configuration-rbac.bicep` (see [rbac/README.md](../rbac/README.md)):

#### Infrastructure Identity

- **Purpose**: GitHub Actions CI/CD
- **Access**: Key Vault Secrets User + Key Vault Reader; App Configuration Data Reader
- **Usage**: Image pushes and App Service deployments; it holds no role that can deploy these templates

#### Frontend Identity

- **Purpose**: Frontend application access
- **Access**: No Key Vault role; App Configuration Data Reader
- **Usage**: Web applications (arolariu.ro, dev.arolariu.ro)

#### Backend Identity

- **Purpose**: Backend services and APIs
- **Access**: Key Vault Secrets User (read secrets); App Configuration Data Reader + App Configuration Contributor (management only;
  constant `appConfigurationDataOwner`)
- **Usage**: API services (api.arolariu.ro, exp.arolariu.ro)

## Security Model

### Access Control

1. **Scoped Key Vault access**: Only the backend identity (used by api and exp) and the infrastructure identity can read secrets; the
   frontend identity has no Key Vault role
2. **Managed Identity authentication**: exp reads both stores with a managed identity; no store password or key is needed
3. **Scoped roles**: Roles are assigned on the individual vault and store, not on the resource group
4. **Network restrictions**: None; both resources allow public network access. Private endpoints for App Configuration need a paid tier

### Secret Rotation

- Rotating a Key Vault secret reaches the applications only if App Configuration references it; otherwise update the App Configuration value
- exp reloads its configuration on the first request after 300 seconds (`EXP_CONFIG_REFRESH_INTERVAL_SECONDS`), and the API polls exp every
  300 seconds; API clients created once, such as the Azure OpenAI client, keep the old value until the API restarts
- The website reads its runtime configuration once at startup, so restart `www-arolariu-ro` and `dev-arolariu-ro` after rotating a value
  they use

## Configuration Flow

1. **Secret Storage**: Secrets are created in Key Vault with placeholder values and replaced after deployment
2. **Configuration Seeding**: App Configuration is seeded with plain key-values for the `DEVELOPMENT` and `PRODUCTION` labels
3. **Application Request**: exp loads App Configuration with the backend managed identity; the website, dev site and API request their
   values from exp with their own identities. The API always asks for the `PRODUCTION` label, and the website asks for the label that
   matches its `SITE_ENV`
4. **Secret Resolution**: exp resolves Key Vault references, if any were added post-deployment

## Best Practices

1. **Environment Separation**: Use `DEVELOPMENT-`/`PRODUCTION-` secret-name prefixes in Key Vault and `DEVELOPMENT`/`PRODUCTION` labels in
   App Configuration
2. **Secret Rotation**: Regularly rotate secrets and API keys
3. **Access Auditing**: Add a diagnostic setting to collect Key Vault access logs (Bicep deploys none)
4. **Minimal Permissions**: Grant only required permissions to each identity

## 🔧 Parameters

| Parameter                  | Type   | Required | Description                                                                         |
| -------------------------- | ------ | -------- | ----------------------------------------------------------------------------------- |
| `resourceConventionPrefix` | string | ✅       | Prefix for resource names                                                           |
| `resourceLocation`         | string | ✅       | Azure region for deployment (francecentral, northeurope, westeurope, swedencentral) |
| `resourceDeploymentDate`   | string | ✅       | Deployment timestamp                                                                |

## 📤 Outputs

| Output                 | Type   | Description                                                                                                         |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| `keyVaultName`         | string | Key Vault name (`{prefix}kv`, dashes removed), used by `rbac/key-vault-rbac.bicep`                                  |
| `appConfigurationName` | string | App Configuration name (`{prefix}appconfig`, dashes removed), used by Sites and `rbac/app-configuration-rbac.bicep` |

## 🛠️ Usage Example

```bicep
module configurationDeployment 'configuration/deploymentFile.bicep' = {
  name: 'configurationDeployment-${resourceDeploymentDate}'
  params: {
    resourceLocation: resourceLocation
    resourceDeploymentDate: resourceDeploymentDate
    resourceConventionPrefix: resourceConventionPrefix
  }
}
```

## 🔄 Dependencies

### **Required Dependencies**

- **None** — deployed first alongside Identity (no inputs from other modules)

### **Dependent Modules**

- **Sites** (App Configuration name for exp), **RBAC** (both resource names) and **Observability** (ordering only)

## 📊 Deployment Flow

1. **Identity** and **Configuration** modules deploy independently
2. **Observability** and **Sites** modules deploy after Configuration
3. **RBAC** modules grant identities access to Key Vault and App Configuration

## 🚨 Troubleshooting

| Issue                       | Symptoms                                               | Solution                                                                          |
| --------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Key Vault access denied** | Configuration load failures                            | Check the identity's Key Vault RBAC role assignment (`rbac/key-vault-rbac.bicep`) |
| **App Config not found**    | Service discovery failures                             | Verify App Configuration deployment                                               |
| **Secret not found**        | Application startup failures                           | Check secret exists in Key Vault                                                  |
| **Empty required value**    | The website stops at startup and names the missing key | Fill in the value under the label that matches `SITE_ENV`, then restart the site  |
| **Permission errors**       | RBAC assignment failures                               | Verify identity permissions and principal IDs                                     |

## Deployment Considerations

- RBAC role assignments (`rbac/key-vault-rbac.bicep`, `rbac/app-configuration-rbac.bicep`) are created after both identities and
  configuration exist
- Load the real secrets and configuration values after each deployment: a deployment that reuses the same resource names writes the values
  checked into `keyVault.json` and `appConfiguration.json` again.
  [Save the live values](../DEPLOYMENT_GUIDE.md#5-save-the-live-values-existing-environments) before you deploy
- Deployment slots (for zero-downtime configuration updates) require Standard (S1+) plans; the current plans are Basic

## 📚 References

- [Azure Key Vault Documentation](https://docs.microsoft.com/en-us/azure/key-vault/)
- [Azure App Configuration Documentation](https://docs.microsoft.com/en-us/azure/azure-app-configuration/)
- [Key Vault References in App Configuration](https://docs.microsoft.com/en-us/azure/azure-app-configuration/use-key-vault-references)
- [Managed Identity Authentication](https://docs.microsoft.com/en-us/azure/active-directory/managed-identities-azure-resources/)

---

**Module Version**: 2.0.0  
**Last Updated**: December 2026\
**Maintainer**: Alexandru-Razvan Olariu

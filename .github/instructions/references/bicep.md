# Azure Bicep Reference Catalog

Owner: `.github/instructions/bicep.instructions.md`. This catalog holds the patterns, constraints and anti-patterns for changing
`infra/Azure/Bicep`. It authorizes no change: every infrastructure mutation still needs the approval that the Infrastructure Expert agent
describes.

Facts about the deployed system live next to the templates. Read them there:

| Question                                                              | Document                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Module order, names, regions, tags, linting, cost                     | [`README.md`](../../../infra/Azure/Bicep/README.md)                             |
| First deployment, update, overwritten values, manual steps, roll back | [`DEPLOYMENT_GUIDE.md`](../../../infra/Azure/Bicep/DEPLOYMENT_GUIDE.md)         |
| Identity order, GitHub federation, security groups                    | [`identity/README.md`](../../../infra/Azure/Bicep/identity/README.md)           |
| Role matrix, role IDs that need care, SQL users                       | [`rbac/README.md`](../../../infra/Azure/Bicep/rbac/README.md)                   |
| App Configuration and Key Vault values, refresh timing, tier limits   | [`configuration/README.md`](../../../infra/Azure/Bicep/configuration/README.md) |
| Storage lifecycle, CORS, SQL and Cosmos DB constraints                | [`storage/README.md`](../../../infra/Azure/Bicep/storage/README.md)             |
| Which app runs where, exp access and settings, hostnames              | [`sites/README.md`](../../../infra/Azure/Bicep/sites/README.md)                 |
| Front Door, DNS records, cache purge                                  | [`network/README.md`](../../../infra/Azure/Bicep/network/README.md)             |
| Telemetry sampling, caps and retention                                | [`observability/README.md`](../../../infra/Azure/Bicep/observability/README.md) |

## Module composition

`main.bicep` stays small: it creates the resource group and calls `facade.bicep`. Each module folder has a `deploymentFile.bicep` that wires
its files and re-exports only the outputs that the facade needs. `rbac` is the exception. The facade calls each of its files directly.

An output reference creates the dependency:

```bicep
// infra/Azure/Bicep/facade.bicep
module networkDeployment 'network/deploymentFile.bicep' = {
  name: 'networkDeployment-${resourceDeploymentDate}'
  params: {
    resourceLocation: resourceLocation
    resourceDeploymentDate: resourceDeploymentDate
    resourceConventionPrefix: resourceConventionPrefix
    mainWebsiteHostname: websiteDeployment.outputs.mainWebsiteUrl // network now waits for sites
  }
}
```

- Add `dependsOn` only when a module needs ordering but consumes no output. The linter reports the unnecessary ones.
- Read the order from the code, not from the numbered comments in `facade.bicep`. They list a Configuration dependency for `ai` that does
  not exist.
- The facade computes `resourceConventionPrefix` once and passes it on. The `sites` module does not take it, because its resources have
  fixed names that the deployment workflows and the applications rely on.

### Identities are selected by position

```bicep
// infra/Azure/Bicep/facade.bicep
managedIdentityFrontendClientId: identitiesDeployment.outputs.managedIdentitiesList[0].clientId
managedIdentityBackendClientId: identitiesDeployment.outputs.managedIdentitiesList[1].clientId
managedIdentityInfrastructurePrincipalId: identitiesDeployment.outputs.managedIdentitiesList[2].principalId
```

The [identity README](../../../infra/Azure/Bicep/identity/README.md#managed-identities) explains this contract. When you change the
`identities` array in `identity/userAssignedIdentity.bicep`, update `facade.bicep` and `identity/deploymentFile.bicep` in the same commit.

## Types and tags

```bicep
// infra/Azure/Bicep/types/common.type.bicep (descriptions omitted)
@export()
type resourceTags = {
  environment: 'DEVELOPMENT' | 'PRODUCTION'
  deploymentType: 'Bicep' | 'ARM' | 'Terraform'
  deploymentDate: string
  deploymentAuthor: string
  module: string
  costCenter: string
  project: string
  version: string
}
```

The unions are closed. A new environment needs a wider type, not just another string.

```bicep
// infra/Azure/Bicep/storage/storageAccount.bicep
import { createTags } from '../constants/tags.bicep'
var commonTags = createTags('storage', storageAccountDeploymentDate)

// on the resource:
tags: union(commonTags, {
  displayName: 'Secure Storage Account'
})
```

`identity/userAssignedIdentity.bicep` and the api and dev bindings still declare `commonTags` inline. Leave them alone unless the change is
about tags.

## Role assignments

```bicep
// infra/Azure/Bicep/rbac/storage-rbac.bicep
resource storageAccount 'Microsoft.Storage/storageAccounts@<current-api-version>' existing = {
  name: storageAccountName
}

resource frontendBlobContributor 'Microsoft.Authorization/roleAssignments@<current-api-version>' = {
  scope: storageAccount
  name: guid(storageAccount.id, frontendPrincipalId, storageBlobDataContributor)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', storageBlobDataContributor)
    principalId: frontendPrincipalId
    principalType: 'ServicePrincipal'
    description: 'Frontend: contribute blob data to storage account'
  }
}
```

- Scope every assignment to the resource. Never use the resource group or the subscription.
- Keep the `guid(<resource>.id, <principalId>, <roleId>)` name, so that a second run updates the same assignment.
- Import the role ID from `constants/roles.bicep`, and check it against
  [the notes on role IDs](../../../infra/Azure/Bicep/rbac/README.md#role-ids-that-differ-from-their-constant-names) first.
- The identities hold different roles on purpose. Giving one of them more access is a security decision that needs approval, even when the
  edit looks mechanical.
- Azure roles manage a SQL server or a Cosmos DB account. They do not open the data. Data access needs a SQL user or a Cosmos DB role
  assignment, and Bicep creates neither.

## GitHub federation

```bicep
// infra/Azure/Bicep/identity/federatedCredentials.bicep
@batchSize(1)
resource federatedCredentialsForInfrastructureIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@<current-api-version>' = [
  for credential in federatedCredentials: {
    parent: managedIdentity
    name: credential.name
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: credential.subject // repo:arolariu/arolariu.ro:environment:<environment>
      audiences: ['api://AzureADTokenExchange']
    }
  }
]
```

The [identity README](../../../infra/Azure/Bicep/identity/README.md#github-actions-sign-in) explains which jobs need a subject and why
`@batchSize(1)` must stay.

## Secrets

- `keyVault.json` and `appConfiguration.json` contain placeholders and empty values. Never replace them with real secrets in the repository,
  and never read a placeholder as a credential. Operators fill in the real values after a deployment.
- Mark every secret input with `@secure()`, as `storage/sqlServer.bicep` does for the administrator login and password.
- `bicepconfig.json` turns the secret-handling rules into errors. The rules do not catch a literal that is passed to a `@secure()`
  parameter, so check module calls for that by hand. Pass secrets from Key Vault or a deployment parameter instead.
- Never return a secret from an `output`.
- Key Vault accepts role assignments only. Do not add access policies.
- App Configuration, the storage account and Cosmos DB have key sign-in turned off. Do not turn it on again to fix an access problem; assign
  the missing role.

A change to SQL access can touch two files: `rbac/sql-server-rbac.bicep` for the Azure role and `rbac/sql-rbac-uami.sql` for the database
users.

## Networking

The data and configuration services use public endpoints and rely on Entra ID roles instead of network isolation. That is a deliberate
baseline. A private endpoint, a firewall rule, a CORS method or a wider origin changes exposure, so ask before you change one in either
direction.

- The storage account has separate CORS rules for the websites, the API and local development. Look for the caller before you change a
  method in any of them. [Storage](../../../infra/Azure/Bicep/storage/README.md#storage-account) explains why the websites need `PUT`.
- Managed WAF rule sets need the Premium SKU of Front Door. Present that choice as a cost question and a security question together. See
  [Network](../../../infra/Azure/Bicep/network/README.md#front-door).

## Diagnostics

No template deploys a `Microsoft.Insights/diagnosticSettings` resource, so do not assume that resource logs reach the workspace. Adding one
is a new resource with ingestion cost. Ask first, then use this shape:

```bicep
resource appServiceDiagnostics 'Microsoft.Insights/diagnosticSettings@<current-api-version>' = {
  scope: appService
  name: 'diagnostics'
  properties: {
    workspaceId: logAnalyticsWorkspace.id
    logs: [
      { category: 'AppServiceHTTPLogs', enabled: true }
    ]
  }
}
```

## API versions

Read the version from the live module, and check that the resource type supports it. Do not take one from memory or from a suggestion in the
editor. `bicepconfig.json` sets how old a version may be.

Parent and child resources do not always share a version. `storage/sqlServer.bicep` keeps `auditingPolicies` on an older version than the
server, because that child type offers no newer one. Check each nested type on its own.

## Cost and tiers

A change to any SKU or tier is a cost decision, even when it is a one-line edit. Some settings look like mistakes but follow from a tier or
a service limit, so do not correct them as a cleanup:

- [Options that are turned off in App Configuration](../../../infra/Azure/Bicep/configuration/README.md#limits)
- [The `dependsOn` lists in `sqlServer.bicep`](../../../infra/Azure/Bicep/storage/README.md#databases)
- [Single-instance App Service plans](../../../infra/Azure/Bicep/README.md#modules)

## Validation

`az bicep lint` and `az bicep build` run locally and need no approval. `az deployment sub what-if` reads the live subscription, so it needs
the same approval as the change itself. The [deployment guide](../../../infra/Azure/Bicep/DEPLOYMENT_GUIDE.md) has the commands. Always pass
the stored `resourceDeploymentDate` when you preview a change to the existing environment. Without it, the preview shows a second set of
resources instead of your change.

## Anti-patterns

| Anti-pattern                                                     | Why it fails                                                      | Do this instead                                                |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------- |
| Reordering the `identities` array                                | Consumers use positions; roles and settings move without an error | Update every `[N]` consumer in the same commit                 |
| Writing a role ID inside a module                                | It hides the ID from the shared list and its checks               | Export it from `constants/roles.bicep`                         |
| Trusting the name of a role constant                             | Azure applies the ID, not the name                                | Compare the ID with Microsoft's list                           |
| Declaring `commonTags` in a new module                           | Tags drift apart                                                  | Call `createTags()`                                            |
| Removing `@batchSize(1)` from the federated credentials          | Azure rejects parallel creation                                   | Keep the decorator                                             |
| Aligning all API versions in one file                            | Some child types support only an older version                    | Check each type on its own                                     |
| Changing public network access as a cleanup                      | It changes exposure                                               | Ask first                                                      |
| Deploying without the stored `resourceDeploymentDate`            | The run creates a second set of resources                         | Pass the value of the resource group's `deploymentDate` tag    |
| Setting app settings or other template-owned values by hand only | The next deployment removes them                                  | Change the template, or list the value in the deployment guide |

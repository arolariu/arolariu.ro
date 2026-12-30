# Azure infrastructure

These Bicep templates create the Azure resources behind arolariu.ro. `main.bicep` runs at subscription scope. It creates the resource group
and hands everything else to `facade.bicep`, which connects the modules.

Deployments are manual; no GitHub workflow runs these templates. Read the [deployment guide](./DEPLOYMENT_GUIDE.md) before you run one,
because a deployment overwrites some live values.

## Modules

| Module                                       | Creates                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`identity`](./identity/README.md)           | Managed identities, GitHub federation and the Entra ID security groups               |
| [`configuration`](./configuration/README.md) | App Configuration and Key Vault                                                      |
| [`observability`](./observability/README.md) | Log Analytics workspace and Application Insights                                     |
| [`storage`](./storage/README.md)             | Storage account, Azure SQL, Cosmos DB and container registry                         |
| [`compute`](./compute/)                      | Production and development App Service plans                                         |
| [`sites`](./sites/README.md)                 | App Services for the website, dev site, API and exp; Static Web Apps for docs and CV |
| [`network`](./network/README.md)             | Front Door with its WAF policy, and the `arolariu.ro` DNS zone                       |
| [`bindings`](./bindings/)                    | Custom domains for api, dev, docs and cv                                             |
| [`ai`](./ai/)                                | Azure AI Foundry account and project                                                 |
| [`rbac`](./rbac/README.md)                   | All role assignments, each scoped to one resource                                    |

`compute`, `bindings` and `ai` have no README. This is what you need to know about them:

- **`compute`**: The production plan runs the website and the API. The development plan runs the dev site and exp. Both plans are Basic:
  they run one instance and offer no autoscale and no deployment slots.
- **`bindings`**: App Services bind in two steps. The first binding has no TLS. Once the managed certificate exists, a nested module binds
  the hostname again with SNI. Static Web Apps need only the CNAME record. Front Door serves the apex and `www`, so they are not here.
- **`ai`**: The account serves both Azure OpenAI and Document Intelligence. The templates deploy no model, so you
  [create it by hand](./DEPLOYMENT_GUIDE.md#finish-by-hand).

The `status-arolariu-ro*` templates in `sites` and `bindings` are not connected to `facade.bicep`. The live status site runs on a Static Web
App that these templates do not manage.

## Order

```mermaid
graph LR
    identity & configuration --> observability
    identity --> storage & compute
    identity & configuration & observability & storage & compute --> sites
    sites --> network
    sites & network & compute --> bindings
    identity & configuration & observability & storage & sites & ai --> rbac
```

Bicep derives this order from `dependsOn` and from the outputs that `facade.bicep` passes between modules. The numbered comments in
`facade.bicep` are only a reading order.

## Names and regions

Each deployment computes one name prefix: `q` plus five characters derived from `resourceDeploymentDate`. That parameter defaults to the
current time, so a run without a fixed value gets a new prefix and creates new resources. See
[Choose the deployment date](./DEPLOYMENT_GUIDE.md#choose-the-deployment-date).

- **`<prefix>-<suffix>`**: App Service plans (`production`, `development`), identities (`uami-frontend`, `uami-backend`,
  `uami-infrastructure`), SQL server (`sqlserver`), Cosmos DB (`nosqlserver`), Front Door (`afd`), AI Foundry (`ai-foundry`), Log Analytics
  (`workspace`) and Application Insights (`insights`)
- **`<prefix><suffix>`**, without a hyphen: Key Vault (`kv`), App Configuration (`appconfig`), storage account (`sacc`) and container
  registry (`acrprod`)
- **Fixed name**: the sites (`<site>-arolariu-ro`), the DNS zone (`arolariu.ro`) and the WAF policy (`productionWAF`)

Do not rename a site. The workflows deploy to it by name, and a new name creates a new, empty resource.

Most resources deploy to `resourceGroupLocation`, which `main.bicepparam` sets to France Central. AI Foundry always deploys to Sweden
Central and the Static Web Apps to West Europe. Front Door and DNS are global.

## Conventions

- **Tags**: Build tags with `createTags(moduleName, deploymentDate)` from `constants/tags.bicep`, and add resource-specific ones with
  `union()`. The identity module and the api and dev bindings still build theirs inline.
- **Types**: `types/` holds the shared types. `resourceTags` accepts only `DEVELOPMENT` or `PRODUCTION` as the environment. `identity`
  describes a managed identity that one module passes to another.
- **Role IDs**: Import them from `constants/roles.bicep`. Some names there are misleading; see
  [the list](./rbac/README.md#role-ids-that-differ-from-their-constant-names) first.
- **Linting**: `bicepconfig.json` sets the rules. Violations of the secret-handling rules are errors.

```bash
az bicep lint --file main.bicep
az bicep build --file main.bicep --stdout > /dev/null
```

Both commands run locally and do not touch a subscription. `--stdout` keeps the compiled template out of this folder.

[`infra/Azure/ARM`](../ARM/) holds an older compiled copy of these templates. Nothing deploys it and nothing keeps it up to date, so always
work from the Bicep files.

The [reference catalog](../../../.github/instructions/references/bicep.md) shows the patterns to follow when you change a template.

## Cost

These figures are estimates from mid-2025 for Sweden Central. They have not been checked against current prices, and the templates deploy to
France Central.

| Resource                                                              | Tier                    | Estimate per month          |
| --------------------------------------------------------------------- | ----------------------- | --------------------------- |
| Production App Service plan                                           | Basic B2                | €23-24                      |
| Development App Service plan                                          | Basic B1                | €11-12                      |
| Front Door                                                            | Standard                | €20-50, depending on use    |
| Primary SQL database, container registry                              | Standard, Basic         | Fixed charge, not estimated |
| Log Analytics, storage, AI Foundry, DNS, Key Vault                    | Usage-based             | Not estimated               |
| Cosmos DB, App Configuration, Static Web Apps, secondary SQL database | Free tier or free offer | €0 within the free limits   |

Two constraints limit what you can save:

- Reservations do not cover Basic plans. They start at Premium v3.
- The development plan cannot be stopped. It also hosts exp, which the production website and API need. A plan is billed even while its apps
  are stopped.

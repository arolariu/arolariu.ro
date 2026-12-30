# Deployment guide

Use this runbook to create the Azure environment or to update it. A deployment changes live resources, so get approval for the change and
its target first. Run the commands from `infra/Azure/Bicep`.

## What a deployment overwrites

Every run writes the values below, also when you update an existing environment. Save the live values first and put them back afterwards.

| Live value                                   | What the run writes                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| App Configuration key-values                 | The contents of `configuration/appConfiguration.json`, where secrets and most endpoints are empty |
| Key Vault secrets                            | The placeholders in `configuration/keyVault.json`                                                 |
| DNS records for Clerk mail and Resend        | The placeholders in `network/dnsZone.bicep`, unless you replace them first                        |
| App Service container images                 | The starting runtimes in `sites/*.bicep`                                                          |
| App Service settings, including `COMMIT_SHA` | Only the settings in `sites/*.bicep`; settings added by hand are removed                          |
| exp sign-in settings (Easy Auth)             | The settings in `sites/exp-arolariu-ro.bicep`                                                     |
| SQL administrator password                   | The deployment's value; set a new one afterwards                                                  |

Any other property that a template sets also returns to the template's value. Data stays. So do resources that no template defines, such as
SQL firewall rules and users, the Cosmos DB data role, the AI model and the exp hostname.

## Before you start

1. Install Azure CLI 2.53 or later, which `.bicepparam` files need, and run `az bicep upgrade`.
2. Sign in with `az login`, then select the subscription with `az account set --subscription "<subscription-id>"`.
3. Check that you hold these roles:

| Scope              | Role                                                               | Needed to                                                    |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------ |
| Subscription       | Owner, or Contributor plus Role Based Access Control Administrator | Create the resource group, the resources and the assignments |
| Subscription       | App Configuration Data Owner                                       | Write key-values; the store accepts only Entra ID sign-in    |
| Microsoft Entra ID | A role that can create groups, such as Groups Administrator        | Create the security groups                                   |
| Key Vault          | Key Vault Secrets Officer, once the vault exists                   | Replace the placeholder secrets                              |

On a new subscription, register the resource providers:

```bash
for name in Web Storage KeyVault ManagedIdentity Insights OperationalInsights Cdn AppConfiguration Network \
  ContainerRegistry Sql DocumentDB CognitiveServices; do
  az provider register --namespace "Microsoft.$name"
done
```

## Choose the deployment date

`resourceDeploymentDate` decides which resources a run touches, because the name prefix is derived from it.

- **New environment**: Leave it unset. The run creates a new set of prefixed resources.
- **Existing environment**: Pass the value of the resource group's `deploymentDate` tag. Without it, the run creates a second set next to
  the first and moves the sites to it. The old set stays and keeps costing money.

Read the tag before you deploy, because every run replaces it:

```bash
az group show --name arolariu-rg --query "tags.deploymentDate" --output tsv
```

## First deployment

### Prepare

1. Create the exp App Registration and set its client ID as `expEntraAppClientId` in `main.bicepparam`. The
   [exp README](../../../sites/exp.arolariu.ro/README.md) has the steps, and lists the code that needs the new ID.
2. Replace the placeholders in `network/dnsZone.bicep`. [DNS](./network/README.md#dns) lists the affected records.
3. Lint the templates and preview the change. `what-if` reads the live subscription, so it needs the same approval as the deployment.

```bash
az bicep lint --file main.bicep
az deployment sub what-if \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam
```

### Deploy

```bash
az deployment sub create \
  --name "arolariu-infra-$(date +%Y%m%d-%H%M%S)" \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam
```

Azure checks the api, dev, docs and cv hostnames through public DNS. If the run stops in the `bindings` module, delegate the domain first
(the next step). Then run it again with the `deploymentDate` tag value.

### Finish by hand

Bicep does not cover these steps. Do them in this order:

1. **Domain**: Delegate `arolariu.ro` to the zone's name servers and add the DS record. See [DNS](./network/README.md#dns).
2. **exp hostname**: Create the DNS records, binding and certificate for `exp.arolariu.ro`. See [Hostnames](./sites/README.md#hostnames).
3. **Databases**: Set up the SQL firewall, administrator password and users, and the Cosmos DB data role. See
   [Storage](./storage/README.md#manual-steps).
4. **AI model**: Create a deployment named `model-router` in the AI Foundry account. The API calls the model by that name.
5. **Configuration**: Fill in the empty App Configuration values. See [Values to fill in](./configuration/README.md#values-to-fill-in).
6. **GitHub secrets**: Update the environment secrets that point to the new resources. These are `AZURE_CLIENT_ID` (the infrastructure
   identity), `AZURE_FRONTEND_MANAGED_IDENTITY_CLIENT_ID`, `AZURE_BACKEND_MANAGED_IDENTITY_CLIENT_ID`, `AZURE_CONTAINER_REGISTRY_ADDRESS`
   and the `AZURE_STATIC_WEB_APPS_*_TOKEN` secrets. In a new subscription, also update `AZURE_SUBSCRIPTION_ID` and `AZURE_TENANT_ID`.

### Deploy the applications

Run the workflows in this order. The website and the API load their configuration from exp when they start, and they do not start without
it.

1. `official-exp-trigger.yml`
2. `official-api-trigger.yml`
3. `official-website-build.yml`, then `official-website-release.yml`. For production, run both from the same commit, because the release
   deploys the image tagged with its own commit.
4. `official-docs-trigger.yml` and `official-cv-trigger.yml`

## Update an existing environment

1. Save the live values listed [above](#what-a-deployment-overwrites).
2. Set `expEntraAppClientId` and replace the DNS placeholders, as in [Prepare](#prepare).
3. Preview the change with the stored date. The preview must not create prefixed resources.

   ```bash
   stored_date=$(az group show --name arolariu-rg --query "tags.deploymentDate" --output tsv)

   az deployment sub what-if \
     --location francecentral \
     --template-file main.bicep \
     --parameters main.bicepparam \
     --parameters resourceDeploymentDate="$stored_date"
   ```

4. Run `az deployment sub create` with the same arguments.
5. Put the saved values back and set a new SQL administrator password.
6. [Deploy](#deploy-the-applications) exp, the API and the website again, in that order.

## Check the result

```bash
az deployment sub show --name "<deployment-name>" --query "properties.{state:provisioningState, error:error}"
curl --head https://arolariu.ro
curl --head https://api.arolariu.ro/health
```

The API's `/health` endpoint also checks SQL, storage and exp. The `azurewebsites.net` names of the website and exp restrict access, so a
403 from them is expected.

## Roll back

Check out the last good commit and deploy it as an [update](#update-an-existing-environment). It overwrites the same values.

Never delete the resource group to roll back. That deletes all SQL, Cosmos DB and storage data. The Key Vault has purge protection, so it
stays soft-deleted for 90 days.

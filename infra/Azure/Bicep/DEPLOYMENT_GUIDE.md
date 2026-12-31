# 🚀 Deployment Guide

## 🗺️ **Deployment Process Overview**

```mermaid
flowchart TD
    A[Pre-Deployment Setup] --> B[Validate Templates]
    B --> C[Choose Deployment Method]
    C --> D[Deploy Infrastructure]
    D --> E[Validate Deployment]
    E --> F[Post-Deployment Configuration]
    F --> G[Monitoring Setup]
    G --> H[Ongoing Maintenance]
```

A comprehensive guide for deploying the Azure Bicep infrastructure, from prerequisites to post-deployment validation. A deployment changes
live resources, so get approval for the change and its target first. Run the commands from `infra/Azure/Bicep`.

## 📋 **Table of Contents**

- [📋 Prerequisites](#-prerequisites)
- [🔧 Pre-Deployment Setup](#-pre-deployment-setup)
- [🚀 Deployment Methods](#-deployment-methods)
- [📊 Deployment Validation](#-deployment-validation)
- [🔄 Post-Deployment Configuration](#-post-deployment-configuration)
- [📈 Monitoring Setup](#-monitoring-setup)
- [🚨 Troubleshooting](#-troubleshooting)
- [📞 Support](#-support)

## 📋 **Prerequisites**

### **Required Tools**

| Tool       | Version                     | Purpose                                                                       |
| ---------- | --------------------------- | ----------------------------------------------------------------------------- |
| Azure CLI  | ≥2.53.0                     | Azure resource management (minimum for deploying `.bicepparam` files)         |
| Bicep CLI  | latest (`az bicep upgrade`) | Template compilation and deployment (Graph extension, user-defined functions) |
| PowerShell | ≥7.0                        | Script execution (optional)                                                   |
| Git        | ≥2.30.0                     | Source code management                                                        |

### **Azure Requirements**

- **Azure Subscription** with appropriate permissions
- **Resource Provider Registration** for required services
- **Service Principal** or **User Account** with sufficient RBAC
- **Network Access** to Azure endpoints

### **Permission Requirements**

The deploying identity needs the following capabilities. The built-in roles are examples only.

| Scope                                              | Capability needed                                                                                                   | Example built-in roles                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Subscription                                       | Create the resource group, deploy resources and register resource providers                                         | For example, Owner or Contributor                                                           |
| Subscription (inherited by the deployed resources) | Create role assignments (`Microsoft.Authorization/roleAssignments/write`) on the resources the deployment creates   | For example, Owner, or Contributor plus Role Based Access Control Administrator             |
| Microsoft Entra ID                                 | Create the `arolariu-JIT-Users` and `arolariu-JIT-Apps` security groups through the Microsoft Graph Bicep extension | For example, Groups Administrator, unless tenant settings let users create security groups  |
| App Configuration (during deployment)              | Write the seeded key-values: the store uses pass-through authentication with local authentication disabled          | For example, App Configuration Data Owner, assigned at subscription or resource group scope |
| Key Vault (after deployment)                       | Replace the placeholder secret values (the vault uses RBAC authorization)                                           | For example, Key Vault Secrets Officer                                                      |

## 🔧 **Pre-Deployment Setup**

### **1. Install Required Tools**

```bash
# Install Azure CLI (Windows)
winget install Microsoft.AzureCLI

# Install Azure CLI (macOS)
brew install azure-cli

# Install Azure CLI (Linux)
curl -sL https://aka.ms/InstallAzureCLIDeb | sudo bash

# Install Bicep CLI
az bicep install

# Verify installations
az --version
az bicep version
```

### **2. Azure Authentication**

```bash
# Login to Azure
az login

# Set subscription (if you have multiple)
az account set --subscription "your-subscription-id"

# Verify current subscription
az account show --output table
```

### **3. Register Resource Providers**

```bash
# Register required resource providers
az provider register --namespace Microsoft.Web
az provider register --namespace Microsoft.Storage
az provider register --namespace Microsoft.KeyVault
az provider register --namespace Microsoft.ManagedIdentity
az provider register --namespace Microsoft.Insights
az provider register --namespace Microsoft.OperationalInsights
az provider register --namespace Microsoft.Cdn
az provider register --namespace Microsoft.AppConfiguration
az provider register --namespace Microsoft.Network
az provider register --namespace Microsoft.ContainerRegistry
az provider register --namespace Microsoft.Sql
az provider register --namespace Microsoft.DocumentDB
az provider register --namespace Microsoft.CognitiveServices

# Check registration status
az provider list --query "[?namespace=='Microsoft.Web'].registrationState" --output table
```

### **4. Validate Bicep Templates**

```bash
# Clone the repository
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro/infra/Azure/Bicep

# Validate main template (--stdout keeps the compiled main.json out of the repository)
az bicep build --file main.bicep --stdout > /dev/null

# Run linting
az bicep lint --file main.bicep

# Check for errors
echo $? # Should return 0 if successful
```

Then preview the change. `what-if` reads the live subscription, so it needs the same approval as the deployment. For an existing
environment, pass the stored date as described under [Basic Deployment](#basic-deployment); otherwise the preview shows a second set of
resources instead of your change.

```bash
# Preview the change
az deployment sub what-if \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam
```

### **5. Save the Live Values (Existing Environments)**

Every deployment writes the values below again, also when it updates an existing environment. Save the live values first and put them back
afterwards.

| Live value                                   | What the deployment writes                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| App Configuration key-values                 | The contents of `configuration/appConfiguration.json`, where secrets and most endpoints are empty |
| Key Vault secrets                            | The placeholders in `configuration/keyVault.json`                                                 |
| DNS records for Clerk mail and Resend        | The placeholders in `network/dnsZone.bicep`, unless you replace them first                        |
| App Service container images                 | The starting runtimes in `sites/*.bicep`                                                          |
| App Service settings, including `COMMIT_SHA` | Only the settings in `sites/*.bicep`; settings added by hand are removed                          |
| exp sign-in settings (Easy Auth)             | The settings in `sites/exp-arolariu-ro.bicep`                                                     |
| SQL administrator password                   | The deployment's value; set a new one afterwards                                                  |

Every other property that a template sets also returns to the template's value. Data stays. So do resources that no template defines, such
as SQL firewall rules and users, the Cosmos DB data role, the AI model and the exp hostname.

## 🚀 **Deployment Methods**

### **Method 1: Azure CLI (Recommended)**

#### **Basic Deployment**

```bash
# Deploy with the canonical parameters file (set expEntraAppClientId in main.bicepparam first)
az deployment sub create \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam \
  --name "arolariu-infra-$(date +%Y%m%d-%H%M%S)"
```

Without a fixed `resourceDeploymentDate` this command creates a new set of prefixed resources and moves the sites to it. The old set stays
and keeps costing money. The same applies to every method below.

To update an existing environment, pass the value of the resource group's `deploymentDate` tag, which reproduces the prefix used by the last
deployment. Read the tag first, because a deployment without the stored value overwrites it.

```bash
# Update an existing environment
stored_date=$(az group show --name arolariu-rg --query "tags.deploymentDate" --output tsv)

az deployment sub create \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam \
  --parameters resourceDeploymentDate="$stored_date" \
  --name "arolariu-infra-$(date +%Y%m%d-%H%M%S)"
```

#### **Custom Parameters**

```bash
# Deploy with custom parameters
az deployment sub create \
  --location francecentral \
  --template-file main.bicep \
  --parameters \
    resourceGroupName="arolariu-rg" \
    resourceGroupLocation="francecentral" \
    resourceGroupAuthor="Your Name <your.email@domain.com>" \
    expEntraAppClientId="<app-registration-client-id>" \
  --name "arolariu-infra-$(date +%Y%m%d-%H%M%S)"
```

#### **Parameters File (`main.bicepparam`)**

`main.bicepparam` is the canonical, checked-in parameters file. It sets `resourceGroupName = 'arolariu-rg'`,
`resourceGroupLocation = 'francecentral'` and `resourceGroupAuthor`. Before deploying, replace the `expEntraAppClientId` placeholder with
the client ID of the exp.arolariu.ro App Registration; the file shows the `az ad app create` command that creates the registration, and the
[exp README](../../../sites/exp.arolariu.ro/README.md) describes how to finish it. The website (`src/lib/config/configProxy.ts`) and the API
(`WebApplicationBuilderExtensions.cs`) request tokens for this client ID, so change it there too when you create a new registration. The
legacy `main.parameters.json` lacks `expEntraAppClientId` and is not a working alternative.

Deploy with parameters file:

```bash
az deployment sub create \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam \
  --name "arolariu-infra-$(date +%Y%m%d-%H%M%S)"
```

### **Method 2: Azure PowerShell**

```powershell
# Connect to Azure
Connect-AzAccount

# Set subscription
Set-AzContext -SubscriptionId "your-subscription-id"

# Deploy template
New-AzSubscriptionDeployment `
  -Location "francecentral" `
  -TemplateFile "main.bicep" `
  -TemplateParameterFile "main.bicepparam" `
  -Name "arolariu-infra-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
```

### **Method 3: GitHub Actions (CI/CD)**

No infrastructure deployment workflow exists in this repository; infrastructure is deployed manually. The following is an illustrative
template only. It uses OIDC authentication instead of stored credentials and deploys `main.bicepparam`, so set `expEntraAppClientId` in that
file first. The infrastructure identity has no role that allows this deployment, so it would first need the permissions listed above. The
live workflows also pin every action to a full commit SHA.

```yaml
name: Deploy Azure Infrastructure

on:
  push:
    branches: [main]
    paths: ["infra/Azure/Bicep/**"]
  workflow_dispatch:

permissions:
  id-token: write # Required for OIDC authentication with Azure
  contents: read

concurrency:
  group: infra-deploy
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production # Must match a federated credential subject
    steps:
      - uses: actions/checkout@v7

      - name: Azure Login
        uses: Azure/login@v3
        with:
          client-id: ${{ secrets.AZURE_CLIENT_ID }}
          tenant-id: ${{ secrets.AZURE_TENANT_ID }}
          subscription-id: ${{ secrets.AZURE_SUBSCRIPTION_ID }}

      - name: Deploy Bicep Template
        run: |
          # Reuse the stored date; without it, every push creates a new set of resources
          stored_date=$(az group show --name arolariu-rg --query "tags.deploymentDate" --output tsv)
          az deployment sub create \
            --location francecentral \
            --template-file infra/Azure/Bicep/main.bicep \
            --parameters infra/Azure/Bicep/main.bicepparam \
            --parameters resourceDeploymentDate="$stored_date"
```

## 📊 **Deployment Validation**

### **1. Check Deployment Status**

```bash
# List recent deployments
az deployment sub list \
  --query "[?contains(name, 'arolariu-infra')].{Name:name, State:properties.provisioningState, Timestamp:properties.timestamp}" \
  --output table

# Get deployment details
az deployment sub show \
  --name "your-deployment-name" \
  --query "properties.{State:provisioningState, Duration:duration}"
```

### **2. Validate Resources**

```bash
# List all resources in the resource group
az resource list \
  --resource-group "arolariu-rg" \
  --output table

# Check specific resource types
az appservice plan list \
  --resource-group "arolariu-rg" \
  --output table

az webapp list \
  --resource-group "arolariu-rg" \
  --output table
```

### **3. Test Connectivity**

```bash
# Test web application endpoints (www-arolariu-ro and exp-arolariu-ro reject direct requests from outside Azure)
curl -I https://api-arolariu-ro.azurewebsites.net/health
curl -I https://arolariu.ro

# Check SSL certificate
openssl s_client -connect api-arolariu-ro.azurewebsites.net:443 -servername api-arolariu-ro.azurewebsites.net
```

The API's `/health` endpoint also checks SQL, storage and exp, so it fails until the manual steps below are done. A 403 from the
`azurewebsites.net` names of the website and exp is expected.

## 🔄 **Post-Deployment Configuration**

### **1. DNS Configuration**

Custom domains and managed certificates are provisioned by `bindings/` (api, dev, cv, docs) and `network/azureFrontDoor.bicep` (apex, www).
These steps are manual:

- Delegate `arolariu.ro` to the zone's name servers at the registrar, and add the zone's DS record there to complete DNSSEC
- Replace the `<your-…>` Clerk and Resend placeholders in `network/dnsZone.bicep` before deploying; a deployment writes them to the zone
- Create the DNS records (CNAME and `asuid` TXT), the hostname binding and the managed certificate for `exp.arolariu.ro`; Bicep defines none
  of them, and the website and API call that hostname

```bash
# Show the name servers for the delegation at the registrar
az network dns zone show \
  --resource-group "arolariu-rg" \
  --name "arolariu.ro" \
  --query nameServers

# Show the DS record for the registrar
az network dns zone show \
  --resource-group "arolariu-rg" \
  --name "arolariu.ro" \
  | jq '.signingKeys[] | select(.delegationSignerInfo != null) | .delegationSignerInfo'

# List the records in the arolariu.ro DNS zone
az network dns record-set list \
  --resource-group "arolariu-rg" \
  --zone-name "arolariu.ro" \
  --output table
```

### **2. Application Settings**

Each web app's settings are defined in `sites/*.bicep`, including `APPLICATIONINSIGHTS_CONNECTION_STRING` for the www, api and exp apps. A
template deployment replaces the app settings, so settings added manually are overwritten on redeploy, including the `COMMIT_SHA` that the
exp workflow sets; add persistent settings to the site's Bicep module instead. It also resets each app's `linuxFxVersion`, which holds the
deployed container image, so [deploy the applications](#5-deploy-the-applications) again afterwards.

```bash
# Configure application settings (overwritten by the next template deployment)
az webapp config appsettings set \
  --name "your-webapp-name" \
  --resource-group "arolariu-rg" \
  --settings \
    "ENVIRONMENT=Production"
```

### **3. Scaling Configuration**

Not applicable to the current Basic (B1/B2) plans; autoscale requires Standard (S1+).

```bash
# Configure auto-scaling (if using Standard/Premium plans)
az monitor autoscale create \
  --resource-group "arolariu-rg" \
  --resource "your-app-service-plan" \
  --resource-type Microsoft.Web/serverfarms \
  --name "autoscale-rules" \
  --min-count 1 \
  --max-count 5 \
  --count 2
```

### **4. Manual Steps Outside Bicep**

Bicep does not cover these steps. After a first deployment, set up the domain and the exp hostname (see
[DNS Configuration](#1-dns-configuration)), and then do them in this order:

1. **Databases**: Add an SQL firewall rule for each client that connects, including the API. Set a new SQL administrator password, create
   the [database users](./rbac/README.md#sql-database-users) and give the backend identity a Cosmos DB data role. See
   [Access Control](./storage/README.md#access-control).
2. **AI model**: Create a deployment named `model-router` in the AI Foundry account. The API calls the model by that name.
3. **Configuration**: Fill in the empty App Configuration values. See [Seeded Key-Values](./configuration/README.md#seeded-key-values).
4. **GitHub secrets**: Update the environment secrets that point to the new resources: `AZURE_CLIENT_ID` (the infrastructure identity),
   `AZURE_FRONTEND_MANAGED_IDENTITY_CLIENT_ID`, `AZURE_BACKEND_MANAGED_IDENTITY_CLIENT_ID`, `AZURE_CONTAINER_REGISTRY_ADDRESS` and the
   `AZURE_STATIC_WEB_APPS_*_TOKEN` secrets. In a new subscription, also update `AZURE_SUBSCRIPTION_ID` and `AZURE_TENANT_ID`.

After an update, put the [saved values](#5-save-the-live-values-existing-environments) back and set a new SQL administrator password.

### **5. Deploy the Applications**

Run the workflows in this order. The website and the API load their configuration from exp when they start, and they do not start without
it.

1. `official-exp-trigger.yml`
2. `official-api-trigger.yml`
3. `official-website-build.yml`, then `official-website-release.yml`. For production, run both from the same commit, because the release
   deploys the image tagged with its own commit SHA.
4. `official-docs-trigger.yml` and `official-cv-trigger.yml`

## 📈 **Monitoring Setup**

### **1. Configure Alerts**

```bash
# Create resource health alert for the resource group
az monitor activity-log alert create \
  --resource-group "arolariu-rg" \
  --name "webapp-health-alert" \
  --condition category=ResourceHealth

# Create metric alert for high CPU
az monitor metrics alert create \
  --name "high-cpu-alert" \
  --resource-group "arolariu-rg" \
  --scopes "/subscriptions/your-sub-id/resourceGroups/arolariu-rg/providers/Microsoft.Web/serverfarms/your-plan" \
  --condition "avg CpuPercentage > 80" \
  --description "High CPU usage alert"
```

### **2. Enable Diagnostics**

Bicep deploys no diagnostic settings. Each one is a new resource with its own ingestion cost, so get approval before you add it.

```bash
# Enable diagnostics for App Service
az monitor diagnostic-settings create \
  --name "webapp-diagnostics" \
  --resource "/subscriptions/your-sub-id/resourceGroups/arolariu-rg/providers/Microsoft.Web/sites/your-webapp" \
  --workspace "/subscriptions/your-sub-id/resourceGroups/arolariu-rg/providers/Microsoft.OperationalInsights/workspaces/your-workspace" \
  --logs '[{"category":"AppServiceHTTPLogs","enabled":true}]' \
  --metrics '[{"category":"AllMetrics","enabled":true}]'
```

## 🚨 **Troubleshooting**

### **Troubleshooting & Rollback Flow**

```mermaid
flowchart TD
    A[Deployment Issue Detected] --> B{Type of Issue}
    B -->|Resource Provider| C[Register Provider]
    B -->|Permissions| D[Check RBAC]
    B -->|Name Conflict| E[Use Unique Names]
    B -->|Location| F[Check Allowed Regions]
    B -->|Validation| G[Run Lint & Fix]
    B -->|Other| H[Check Logs]
    C --> I[Retry Deployment]
    D --> I
    E --> I
    F --> I
    G --> I
    H --> I
    I --> J{Resolved?}
    J -->|Yes| K[Continue]
    J -->|No| L[Rollback]
    L --> N[Redeploy Previous Version]
    L -.->|Only if all data may be lost| M[Delete Resource Group]
    M --> N
```

### **Common Deployment Issues**

| Issue                                | Symptoms                                                              | Solution                                                                                                                       |
| ------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Resource Provider Not Registered** | `The subscription is not registered to use namespace 'Microsoft.Web'` | Run `az provider register --namespace Microsoft.Web`                                                                           |
| **Insufficient Permissions**         | `Authorization failed`                                                | Verify RBAC permissions at subscription/resource group level                                                                   |
| **Resource Name Conflicts**          | `Resource name already exists`                                        | Use unique resource names or delete existing resources                                                                         |
| **Location Constraints**             | `Location not available for subscription`                             | Use allowed regions: francecentral, northeurope, westeurope, swedencentral                                                     |
| **Template Validation Errors**       | `Template validation failed`                                          | Run `az bicep lint` and fix syntax errors                                                                                      |
| **App Configuration Write Denied**   | Deployment fails on the seeded key-values                             | Assign App Configuration Data Owner to the deploying identity, then deploy again with the stored `resourceDeploymentDate`      |
| **Hostname Validation Fails**        | Deployment stops in the `bindings` module                             | Azure checks the hostnames through public DNS: delegate the domain, then deploy again with the stored `resourceDeploymentDate` |

### **Debugging Commands**

```bash
# Get detailed error information
az deployment sub show \
  --name "failed-deployment-name" \
  --query "properties.error"

# Check activity log
az monitor activity-log list \
  --resource-group "arolariu-rg" \
  --offset 7d \
  --query "[?level=='Error']"

# Validate specific resource
az resource show \
  --resource-group "arolariu-rg" \
  --name "resource-name" \
  --resource-type "Microsoft.Web/sites"
```

### **Performance Troubleshooting**

```bash
# Check App Service Plan metrics
az monitor metrics list \
  --resource "/subscriptions/your-sub-id/resourceGroups/arolariu-rg/providers/Microsoft.Web/serverfarms/your-plan" \
  --metric "CpuPercentage"

# View application logs
az webapp log tail \
  --name "your-webapp-name" \
  --resource-group "arolariu-rg"
```

### **Rollback Procedures**

If deployment fails or causes issues, deploy the last good commit as an update. It writes the same values as every other deployment, so
[save them](#5-save-the-live-values-existing-environments) first.

```bash
# Redeploy previous version (the stored date keeps the resource names)
git checkout previous-commit
stored_date=$(az group show --name arolariu-rg --query "tags.deploymentDate" --output tsv)
az deployment sub create \
  --location francecentral \
  --template-file main.bicep \
  --parameters main.bicepparam \
  --parameters resourceDeploymentDate="$stored_date"
```

Do not delete the resource group to roll back. Delete it only to discard the whole environment together with its data:

```bash
# Delete the resource group: this removes every resource and all SQL, Cosmos DB and storage data.
# The purge-protected Key Vault name stays reserved for 90 days.
az group delete \
  --name "arolariu-rg" \
  --yes \
  --no-wait
```

## 📞 **Support**

### **Getting Help**

1. **Documentation**: Check module-specific README files
2. **Issues**: Create GitHub issues for bugs or feature requests
3. **Community**: Azure Bicep community forums
4. **Microsoft Support**: For Azure-specific issues

### **Useful Resources**

- [Azure Bicep Documentation](https://docs.microsoft.com/en-us/azure/azure-resource-manager/bicep/)
- [Azure CLI Reference](https://docs.microsoft.com/en-us/cli/azure/)
- [Azure Resource Manager Templates](https://docs.microsoft.com/en-us/azure/azure-resource-manager/templates/)

---

---

**Last Updated**: December 2026\
**Version**: 2.1.0  
**Maintainer**: Alexandru-Razvan Olariu

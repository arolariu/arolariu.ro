namespace AppHost.Infrastructure;

using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Azure;

/// <summary>Contains the native infrastructure handles consumed by application slices.</summary>
internal sealed record LocalInfrastructure(
  IResourceBuilder<SqlServerDatabaseResource> SqlDatabase,
  IResourceBuilder<AzureCosmosDBResource> Cosmos,
  IResourceBuilder<AzureCosmosDBDatabaseResource> CosmosDatabase,
  IResourceBuilder<AzureCosmosDBContainerResource> CosmosInvoices,
  IResourceBuilder<AzureCosmosDBContainerResource> CosmosMerchants,
  IResourceBuilder<AzureStorageResource> Storage,
  IResourceBuilder<AzureBlobStorageResource> Blobs,
  IResourceBuilder<AzureQueueStorageResource> Queues,
  IResourceBuilder<AzureTableStorageResource> Tables,
  IResourceBuilder<AzureAppConfigurationResource> Configuration);

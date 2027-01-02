namespace AppHost.Infrastructure.Storage;

using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Azure;

/// <summary>Contains storage handles used by local scenario and application resources.</summary>
internal sealed record LocalStorageResources(
  IResourceBuilder<AzureStorageResource> Storage,
  IResourceBuilder<AzureBlobStorageResource> Blobs,
  IResourceBuilder<AzureQueueStorageResource> Queues,
  IResourceBuilder<AzureTableStorageResource> Tables);

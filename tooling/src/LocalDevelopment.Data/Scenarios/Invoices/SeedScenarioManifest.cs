namespace LocalDevelopment.Data.Scenarios.Invoices;

/// <summary>
/// Root logical fixture loaded by the local development bootstrap.
/// </summary>
internal sealed record SeedScenarioManifest(
  string Version,
  IReadOnlyList<SeedPersonaDefinition> Personas,
  IReadOnlyList<SeedMerchantDefinition> Merchants,
  IReadOnlyList<SeedInvoiceDefinition> Invoices,
  IReadOnlyList<SeedBlobDefinition> Blobs)
{
  internal const string CurrentVersion = "v4";
}

namespace LocalDevelopment.Data.Scenarios.Invoices;

internal sealed record MaterializedSeedBlob(
  string Key,
  string ContentType,
  byte[] Content);

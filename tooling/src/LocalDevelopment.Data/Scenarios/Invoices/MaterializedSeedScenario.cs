namespace LocalDevelopment.Data.Scenarios.Invoices;

using arolariu.Backend.Domain.Invoices.DDD.AggregatorRoots.Invoices;
using arolariu.Backend.Domain.Invoices.DDD.Entities.Merchants;

internal sealed record MaterializedSeedScenario(
  IReadOnlyList<Merchant> Merchants,
  IReadOnlyList<Invoice> Invoices,
  IReadOnlyList<MaterializedSeedBlob> Blobs);

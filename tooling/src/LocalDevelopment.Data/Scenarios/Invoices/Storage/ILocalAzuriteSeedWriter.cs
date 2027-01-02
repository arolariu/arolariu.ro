namespace LocalDevelopment.Data.Scenarios.Invoices.Storage;

internal interface ILocalAzuriteSeedWriter
{
  Task EnsureSeedAsync(
    MaterializedSeedScenario scenario,
    CancellationToken cancellationToken);
}

namespace LocalDevelopment.Data.Scenarios.Invoices.Storage;

internal interface ILocalCosmosSeedStore
{
  Task<SeedInitializationState> ReadOrCreateInitializationAsync(
    string manifestVersion,
    DateOnly proposedAnchorUtc,
    CancellationToken cancellationToken);

  Task WriteMissingAsync(
    MaterializedSeedScenario scenario,
    CancellationToken cancellationToken);

  Task CompleteInitializationAsync(
    SeedInitializationState state,
    CancellationToken cancellationToken);
}

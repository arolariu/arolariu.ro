namespace AppHost.LocalDevelopment.Reset;

/// <summary>Contains this reset's fixed external I/O boundaries.</summary>
internal sealed record LocalDataResetOperations(
  Func<CancellationToken, Task> ValidateTargets,
  Func<CancellationToken, Task> StopWriters,
  Func<CancellationToken, Task> VerifyWritersStopped,
  Func<CancellationToken, Task> ClearCosmos,
  Func<CancellationToken, Task> ClearStorage,
  Func<CancellationToken, Task> ClearSql,
  Func<CancellationToken, Task> ClearConfiguration,
  Func<CancellationToken, Task> Provision,
  Func<CancellationToken, Task> Initialize,
  Func<CancellationToken, Task> Resume);

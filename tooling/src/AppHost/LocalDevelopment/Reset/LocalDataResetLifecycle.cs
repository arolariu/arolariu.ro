namespace AppHost.LocalDevelopment.Reset;

using Aspire.Hosting.ApplicationModel;
using Microsoft.Extensions.Diagnostics.HealthChecks;

/// <summary>Controls owned application executions using public native Aspire commands and snapshots.</summary>
internal sealed class LocalDataResetLifecycle(
  LocalDataResetResources resources,
  Func<IResource, string, CancellationToken, Task<ExecuteCommandResult>> executeCommand,
  Func<string, ResourceEvent?> currentState,
  Func<string, Func<ResourceEvent, bool>, CancellationToken, Task<ResourceEvent>> waitForState,
  Func<IResource, CancellationToken, Task> waitForDependencies)
{
  // The execution each writer had when shutdown was confirmed. A writer that launched and already finished leaves a stopped
  // state, so the check compares executions, not only states.
  private Dictionary<string, (DateTime? Start, string? ResourceId)>? confirmedStopped;

  private IEnumerable<IResource> Writers => new[] { resources.Applications.Website, resources.Applications.Api,
    resources.Helpers.Bootstrap.Resource, resources.Applications.Exp, resources.Helpers.Identity.Resource };

  internal async Task StopWritersAsync(CancellationToken cancellationToken)
  {
    // exp owns the configuration store and Identity reads its JWT settings from exp; both restart after the store is cleared and re-seeded.
    using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    timeout.CancelAfter(TimeSpan.FromSeconds(30));
    Task stopped = Task.WhenAll(Writers.Select(resource => StopWriterAsync(resource, timeout.Token)));
    try { await stopped.ConfigureAwait(false); }
    catch (Exception) when (stopped.Exception is not null)
    {
      throw new AggregateException("Shutdown could not be confirmed for every native writer.", stopped.Exception.InnerExceptions);
    }

    confirmedStopped = Writers.ToDictionary(writer => writer.Name, writer =>
    {
      ResourceEvent current = currentState(writer.Name)
        ?? throw new InvalidOperationException("Cannot prove the current state of a local writer.");
      return (current.Snapshot.StartTimeStamp, (string?)current.ResourceId);
    }, StringComparer.Ordinal);
  }

  private async Task StopWriterAsync(IResource resource, CancellationToken cancellationToken)
  {
    cancellationToken.ThrowIfCancellationRequested();
    ResourceEvent current = currentState(resource.Name)
      ?? throw new InvalidOperationException("Cannot prove the current state of a local writer.");
    if (IsStopped(current.Snapshot.State?.Text)) { return; }
    // A Waiting resource has not launched and Aspire offers no stop for it, so a stuck start-up must not fail the reset that
    // repairs it. One that is blocked only by infrastructure can still launch mid-reset; VerifyWritersStoppedAsync catches that
    // before every destructive phase.
    if (current.Snapshot.State?.Text == KnownResourceStates.Waiting) { return; }
    ExecuteCommandResult result = await executeCommand(resource, KnownResourceCommands.StopCommand, cancellationToken)
      .ConfigureAwait(false);
    if (!result.Success) { throw new InvalidOperationException("A native writer stop command failed."); }
    await waitForState(resource.Name, change => IsStopped(change.Snapshot.State?.Text), cancellationToken)
      .ConfigureAwait(false);
  }

  /// <summary>
  /// Refuses to continue when a writer launched itself after <see cref="StopWritersAsync"/> confirmed shutdown, whether it is
  /// still running or has already finished.
  /// </summary>
  internal Task VerifyWritersStoppedAsync(CancellationToken cancellationToken)
  {
    foreach (IResource writer in Writers)
    {
      cancellationToken.ThrowIfCancellationRequested();
      ResourceEvent current = currentState(writer.Name)
        ?? throw new InvalidOperationException("Cannot prove the current state of a local writer.");
      string? state = current.Snapshot.State?.Text;
      bool launched = confirmedStopped is not null
        && (!confirmedStopped.TryGetValue(writer.Name, out var baseline)
          || baseline.Start != current.Snapshot.StartTimeStamp || baseline.ResourceId != current.ResourceId);
      if ((!IsStopped(state) && state != KnownResourceStates.Waiting) || launched)
      {
        throw new InvalidOperationException("A native writer launched while the reset was clearing data.");
      }
    }
    return Task.CompletedTask;
  }

  internal async Task RunBootstrapAsync(CancellationToken cancellationToken)
  {
    ResourceEvent completed = await StartAndObserveAsync(resources.Helpers.Bootstrap.Resource,
      change => IsStopped(change.Snapshot.State?.Text), cancellationToken).ConfigureAwait(false);
    if (completed.Snapshot.ExitCode != 0)
    {
      throw new InvalidOperationException("The new local scenario initializer did not exit successfully.");
    }
  }

  internal async Task ResumeApplicationsAsync(CancellationToken cancellationToken)
  {
    foreach (IResource dependency in new[] { resources.Applications.Exp, resources.Helpers.Identity.Resource })
    {
      ResourceEvent current = currentState(dependency.Name)
        ?? throw new InvalidOperationException("Cannot prove the current state of a local application dependency.");
      if (IsFreshHealthy(current, dependency)) { continue; }
      await StopWriterAsync(dependency, cancellationToken).ConfigureAwait(false);
      await waitForDependencies(dependency, cancellationToken).ConfigureAwait(false);
      await StartAndObserveAsync(dependency, change => IsFreshHealthy(change, dependency), cancellationToken).ConfigureAwait(false);
    }

    foreach (IResource resource in new[] { resources.Applications.Api, resources.Applications.Website })
    {
      await waitForDependencies(resource, cancellationToken).ConfigureAwait(false);
      await StartAndObserveAsync(resource, change => IsFreshHealthy(change, resource), cancellationToken).ConfigureAwait(false);
    }
  }

  private async Task<ResourceEvent> StartAndObserveAsync(
    IResource resource, Func<ResourceEvent, bool> completed, CancellationToken cancellationToken)
  {
    ResourceEvent? previous = currentState(resource.Name);
    // A Waiting, Starting, or Running resource launches by itself once its dependencies are ready, and Aspire offers no start
    // command for it, so it is observed instead of started. The last VerifyWritersStoppedAsync ran after every clear, so any
    // execution seen here began after the stores were cleared and is not a stale pre-reset one.
    bool launching = previous?.Snapshot.State?.Text == KnownResourceStates.Waiting
      || previous?.Snapshot.State?.Text == KnownResourceStates.Starting
      || previous?.Snapshot.State?.Text == KnownResourceStates.Running;
    using var observer = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    observer.CancelAfter(TimeSpan.FromMinutes(2));
    Task<ResourceEvent> wait = waitForState(resource.Name, change =>
    {
      bool fresh = launching || (change.Snapshot.StartTimeStamp is not null
        && (change.Snapshot.StartTimeStamp != previous?.Snapshot.StartTimeStamp || change.ResourceId != previous?.ResourceId));
      bool failed = change.Snapshot.State?.Text == KnownResourceStates.FailedToStart
        && !ReferenceEquals(change.Snapshot, previous?.Snapshot);
      return failed || (fresh && (completed(change) || IsStopped(change.Snapshot.State?.Text)));
    }, observer.Token);
    try
    {
      if (!launching)
      {
        ExecuteCommandResult result = await executeCommand(resource, KnownResourceCommands.StartCommand, observer.Token)
          .ConfigureAwait(false);
        if (!result.Success) { throw new InvalidOperationException("A native resource start command failed."); }
      }
      ResourceEvent outcome = await wait.ConfigureAwait(false);
      if (outcome.Snapshot.State?.Text == KnownResourceStates.FailedToStart
        || (IsStopped(outcome.Snapshot.State?.Text) && outcome.Snapshot.ExitCode is not 0)
        || !completed(outcome))
      {
        throw new InvalidOperationException("A newly requested local execution failed.");
      }
      return outcome;
    }
    catch
    {
      observer.Cancel();
      try { await wait.ConfigureAwait(false); }
      catch (Exception) { }
      throw;
    }
  }

  private static bool IsFreshHealthy(ResourceEvent change, IResource resource)
  {
    CustomResourceSnapshot snapshot = change.Snapshot;
    if (snapshot.State?.Text != KnownResourceStates.Running || snapshot.HealthStatus != HealthStatus.Healthy)
    {
      return false;
    }
    if (!resource.Annotations.OfType<HealthCheckAnnotation>().Any()) { return true; }
    return snapshot.HealthReports.Length > 0 && snapshot.HealthReports.All(report =>
      report.Status == HealthStatus.Healthy && report.LastRunAt is DateTime checkedAt
      && snapshot.StartTimeStamp is DateTime startedAt && checkedAt >= startedAt);
  }

  private static bool IsStopped(string? state) =>
    state == KnownResourceStates.NotStarted || state == KnownResourceStates.Exited
    || state == KnownResourceStates.Finished || state == KnownResourceStates.FailedToStart;
}

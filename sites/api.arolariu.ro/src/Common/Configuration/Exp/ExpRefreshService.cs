namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Frozen;
using System.Collections.Generic;
using System.Diagnostics;
using System.Diagnostics.CodeAnalysis;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Options;
using arolariu.Backend.Common.Telemetry.Tracing;

using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

/// <summary>
/// Keeps the running API's configuration current: reads the run-time document on the interval exp publishes and
/// swaps the live <see cref="AzureOptions"/>; reports, but never applies, a build-time change.
/// </summary>
/// <remarks>
/// <para>
/// One cycle is two requests (run-time and build-time), not one per key. A failed or incomplete read keeps the last
/// known good values, is counted, and shortens the next delay so recovery is prompt; repeated failures degrade the
/// exp health check. Logs name keys, never values.
/// </para>
/// </remarks>
/// <param name="client">Reads the exp documents.</param>
/// <param name="optionsMonitor">Supplies the options currently in effect.</param>
/// <param name="optionsCache">The cache whose entry is cleared so the options are rebuilt from the published values.</param>
/// <param name="liveValues">The values the live options are built from; a changed run-time document is published here.</param>
/// <param name="state">Where the cycle records its outcome for the health check.</param>
/// <param name="startupValues">The values read at startup, which build-time documents are compared against.</param>
/// <param name="logger">The logger for refresh events.</param>
internal sealed class ExpRefreshService(
  IExpConfigClient client,
  IOptionsMonitor<AzureOptions> optionsMonitor,
  IOptionsMonitorCache<AzureOptions> optionsCache,
  ExpLiveValues liveValues,
  ExpRefreshState state,
  IReadOnlyDictionary<string, string> startupValues,
  ILogger<ExpRefreshService> logger) : BackgroundService
{
  private const int MinIntervalSeconds = 30;
  private const int MaxIntervalSeconds = 3600;
  private const double JitterFraction = 0.10;

  /// <summary>Computes how long to wait before the next poll: the published interval, kept in [30 s, 1 h], spread by plus or minus 10 percent.</summary>
  /// <param name="refreshIntervalSeconds">The interval exp published.</param>
  /// <param name="jitter">A random sample in [0, 1); 0.5 applies no spread.</param>
  /// <returns>The delay to wait.</returns>
  internal static TimeSpan ComputeDelay(int refreshIntervalSeconds, double jitter)
  {
    var seconds = Math.Clamp(refreshIntervalSeconds, MinIntervalSeconds, MaxIntervalSeconds);
    var spread = 1 + (JitterFraction * ((2 * jitter) - 1));
    return TimeSpan.FromMilliseconds(Math.Round(seconds * 1000.0 * spread));
  }

  /// <summary>Computes the delay before the next cycle: the normal interval, or after failures a backoff that doubles from 30 s and stops at the interval.</summary>
  /// <param name="interval">The interval exp published.</param>
  /// <param name="consecutiveFailures">How many cycles in a row have failed.</param>
  /// <param name="jitter">A random sample in [0, 1).</param>
  /// <returns>The delay to wait.</returns>
  internal static TimeSpan NextDelay(TimeSpan interval, int consecutiveFailures, double jitter)
  {
    if (consecutiveFailures <= 0)
    {
      return ComputeDelay((int)interval.TotalSeconds, jitter);
    }

    var backoff = MinIntervalSeconds * Math.Pow(2, Math.Min(consecutiveFailures - 1, 10));
    return ComputeDelay((int)Math.Min(interval.TotalSeconds, backoff), jitter);
  }

  /// <inheritdoc />
  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    // The API read everything at startup, so the first cycle waits one full interval.
    while (!stoppingToken.IsCancellationRequested)
    {
      try
      {
        await Task.Delay(NextDelay(state.Interval, state.ConsecutiveFailures, ExpRetry.NextJitter()), stoppingToken).ConfigureAwait(false);
        await RefreshOnceAsync(stoppingToken).ConfigureAwait(false);
      }
      catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
      {
        break;
      }
    }
  }

  /// <summary>Runs one refresh cycle; never throws except for cancellation.</summary>
  /// <param name="ct">Cancels the cycle.</param>
  /// <returns>A task that completes when the cycle has been applied or recorded as failed.</returns>
  [SuppressMessage("Design", "CA1031:Do not catch general exception types",
    Justification = "A BackgroundService that throws stops the host; an unexpected failure is logged, counted, and the last known good values keep serving.")]
  internal async Task RefreshOnceAsync(CancellationToken ct)
  {
    var stopwatch = Stopwatch.StartNew();
    using var activity = ActivityGenerators.CommonPackageTracing.StartActivity("exp.config.refresh-cycle");
    try
    {
      var runTime = await client.GetRunTimeAsync(ExpConfigurationExtensions.Label, ct).ConfigureAwait(false);
      if (runTime.Outcome != ExpReadOutcome.Ok)
      {
        RecordFailure(runTime.Outcome.ToString(), activity);
        return;
      }

      ApplyRunTime(runTime, activity);

      // The run-time values are already live; an unreadable build-time document only blinds restart detection, but it
      // still counts as a failed cycle so health, metrics, and the retry backoff show it. The interval exp published
      // in the run-time document is valid either way, so it is adopted.
      var interval = TimeSpan.FromSeconds(runTime.RefreshIntervalSeconds);
      var buildTimeOutcome = await ReportBuildTimeChangesAsync(ct).ConfigureAwait(false);
      if (buildTimeOutcome != ExpReadOutcome.Ok)
      {
        RecordFailure($"BuildTime:{buildTimeOutcome}", activity, interval);
        return;
      }

      state.RecordSuccess(TimeProvider.System.GetUtcNow(), interval);
      CommonMetrics.ConfigRefreshSuccess.Add(1);
    }
    catch (Exception ex) when (ex is not OperationCanceledException)
    {
      logger.LogExpRefreshCrashed(ex);
      RecordFailure("Exception", activity);
    }
    finally
    {
      CommonMetrics.ConfigRefreshDuration.Record(stopwatch.Elapsed.TotalMilliseconds);
    }
  }

  private void ApplyRunTime(ExpDocument runTime, Activity? activity)
  {
    var current = optionsMonitor.CurrentValue;
    var changed = ExpKeys.Diff(current, runTime.Config);
    activity?.SetTag("config.changed.count", changed.Count);
    if (changed.Count == 0)
    {
      return;
    }

    var published = new Dictionary<string, string>(liveValues.Current, StringComparer.Ordinal);
    foreach (var (key, value) in runTime.Config)
    {
      published[key] = value;
    }

    // Publish first, then clear: whoever rebuilds the options from now on reads the new values, so no reader can be
    // handed the old ones again (a remove-then-add of a prebuilt instance left a window for exactly that).
    liveValues.Publish(published.ToFrozenDictionary(StringComparer.Ordinal));
    optionsCache.TryRemove(Options.DefaultName);

    if (logger.IsEnabled(LogLevel.Information))
    {
      logger.LogExpRefreshApplied(string.Join(", ", changed));
    }
  }

  private async Task<ExpReadOutcome> ReportBuildTimeChangesAsync(CancellationToken ct)
  {
    var buildTime = await client.GetBuildTimeAsync(ExpConfigurationExtensions.Label, ct).ConfigureAwait(false);
    if (buildTime.Outcome != ExpReadOutcome.Ok)
    {
      // The client already logged why; the restart-required set is left as it was.
      return buildTime.Outcome;
    }

    var pending = ExpKeys.BuildTime
      .Where(key => buildTime.Config.TryGetValue(key, out var value)
        && startupValues.TryGetValue(key, out var started)
        && !string.Equals(value, started, StringComparison.Ordinal))
      .Order(StringComparer.Ordinal)
      .ToArray();

    var previous = state.RestartRequiredKeys;
    state.SetRestartRequired(pending);
    if (pending.Length > 0 && !pending.SequenceEqual(previous, StringComparer.Ordinal))
    {
      logger.LogExpRestartRequired(string.Join(", ", pending));
    }

    return ExpReadOutcome.Ok;
  }

  private void RecordFailure(string outcome, Activity? activity, TimeSpan? interval = null)
  {
    state.RecordFailure(interval);
    CommonMetrics.ConfigRefreshFailure.Add(1);
    activity?.SetStatus(ActivityStatusCode.Error, outcome);
    logger.LogExpRefreshFailed(outcome, state.ConsecutiveFailures);
  }
}

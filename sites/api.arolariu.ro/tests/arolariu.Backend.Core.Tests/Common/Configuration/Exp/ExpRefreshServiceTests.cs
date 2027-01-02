namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies one refresh cycle: what it applies, what it keeps, and what it only reports.</summary>
[TestClass]
public sealed class ExpRefreshServiceTests
{
  private static ExpRefreshService NewService(
    FakeExpClient client,
    OptionsHarness options,
    ExpRefreshState state,
    ListLogger<ExpRefreshService>? logger = null) =>
    new(client, options.Monitor, options.Cache, options.Live, state, ExpTestData.StartupValues(), logger ?? new ListLogger<ExpRefreshService>());

  /// <summary>A rotated run-time value reaches the live options, and the log names the key, never the value.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_ChangedRuntimeValue_SwapsOptionsAndLogsKeyNameOnly()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var logger = new ListLogger<ExpRefreshService>();
    var values = ExpTestData.RunTimeValues();
    values["Auth:JWT:Secret"] = "rotated-secret";
    var client = new FakeExpClient { RunTime = ExpTestData.Document(values) };
    using var service = NewService(client, options, state, logger);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual("rotated-secret", options.Monitor.CurrentValue.JwtSecret);
    Assert.AreEqual("issuer", options.Monitor.CurrentValue.JwtIssuer);
    var text = string.Join("\n", logger.Messages);
    Assert.Contains("Auth:JWT:Secret", text, StringComparison.Ordinal);
    Assert.DoesNotContain("rotated-secret", text, StringComparison.Ordinal);
    Assert.DoesNotContain("old-secret", text, StringComparison.Ordinal);
  }

  /// <summary>
  /// A rebuild of the options after a refresh (a configuration reload clears the cache entry) still yields the rotated
  /// value, so a reader can never be served the startup secret again.
  /// </summary>
  [TestMethod]
  public async Task RefreshOnceAsync_AfterRotation_RebuildFromTheFactoryKeepsTheRotatedValue()
  {
    using var options = new OptionsHarness();
    var values = ExpTestData.RunTimeValues();
    values["Auth:JWT:Secret"] = "rotated-secret";
    var client = new FakeExpClient { RunTime = ExpTestData.Document(values) };
    using var service = NewService(client, options, new ExpRefreshState());
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    options.Cache.TryRemove(Microsoft.Extensions.Options.Options.DefaultName);

    Assert.AreEqual("rotated-secret", options.Monitor.CurrentValue.JwtSecret);
  }

  /// <summary>The rotated values are published before the options cache is cleared, so a reader that rebuilds in between cannot re-cache the old ones.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_ChangedRuntimeValue_PublishesBeforeClearingTheCache()
  {
    using var options = new OptionsHarness();
    var cache = new SpyCache(options.Cache, options.Live);
    var client = new FakeExpClient
    {
      RunTime = ExpTestData.Document(new Dictionary<string, string>(ExpTestData.RunTimeValues()) { ["Auth:JWT:Secret"] = "rotated-secret" }),
    };
    using var service = new ExpRefreshService(
      client, options.Monitor, cache, options.Live, new ExpRefreshState(), ExpTestData.StartupValues(), new ListLogger<ExpRefreshService>());

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.HasCount(1, cache.SecretSeenAtRemoval);
    Assert.AreEqual("rotated-secret", cache.SecretSeenAtRemoval[0]);
  }

  /// <summary>Records the published secret at the moment the cache entry is removed.</summary>
  private sealed class SpyCache(IOptionsMonitorCache<AzureOptions> inner, ExpLiveValues live) : IOptionsMonitorCache<AzureOptions>
  {
    internal List<string> SecretSeenAtRemoval { get; } = [];

    public void Clear() => inner.Clear();

    public AzureOptions GetOrAdd(string? name, Func<AzureOptions> createOptions) => inner.GetOrAdd(name, createOptions);

    public bool TryAdd(string? name, AzureOptions options) => inner.TryAdd(name, options);

    public bool TryRemove(string? name)
    {
      SecretSeenAtRemoval.Add(live.Current["Auth:JWT:Secret"]);
      return inner.TryRemove(name);
    }
  }

  /// <summary>An unchanged document does not churn the options instance consumers hold.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_NothingChanged_DoesNotSwapTheCache()
  {
    using var options = new OptionsHarness();
    var before = options.Monitor.CurrentValue;
    using var service = NewService(new FakeExpClient(), options, new ExpRefreshState());

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreSame(before, options.Monitor.CurrentValue);
  }

  /// <summary>exp reporting missing keys keeps the last known good values and is counted as a failure.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_MissingKeys_KeepsLastKnownGoodAndCountsFailure()
  {
    using var options = new OptionsHarness();
    var before = options.Monitor.CurrentValue;
    var state = new ExpRefreshState();
    var client = new FakeExpClient { RunTime = ExpDocument.Failed(ExpReadOutcome.MissingKeys, "HTTP 500") };
    using var service = NewService(client, options, state);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreSame(before, options.Monitor.CurrentValue);
    Assert.AreEqual(1, state.ConsecutiveFailures);
  }

  /// <summary>Failures accumulate, and the first success clears them.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_SuccessAfterFailures_ResetsTheFailureCount()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var client = new FakeExpClient { RunTime = ExpDocument.Failed(ExpReadOutcome.Unavailable, "timeout") };
    using var service = NewService(client, options, state);
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);
    Assert.AreEqual(2, state.ConsecutiveFailures);

    client.RunTime = ExpTestData.Document(ExpTestData.RunTimeValues());
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(0, state.ConsecutiveFailures);
    Assert.IsNotNull(state.LastSuccessAt);
  }

  /// <summary>The interval exp publishes replaces the one the service started with.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_AdoptsTheIntervalExpPublishes()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var client = new FakeExpClient { RunTime = ExpTestData.Document(ExpTestData.RunTimeValues(), intervalSeconds: 120) };
    using var service = NewService(client, options, state);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(TimeSpan.FromSeconds(120), state.Interval);
  }

  /// <summary>A build-time change cannot be applied live, so it is reported and left unapplied.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_ChangedBuildTimeValue_MarksRestartRequiredNotApplied()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var logger = new ListLogger<ExpRefreshService>();
    var client = new FakeExpClient
    {
      BuildTime = ExpTestData.Document(new Dictionary<string, string> { ["Endpoints:Observability:Telemetry"] = "https://new-telemetry" }),
    };
    using var service = NewService(client, options, state, logger);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    CollectionAssert.Contains(state.RestartRequiredKeys.ToList(), "Endpoints:Observability:Telemetry");
    Assert.AreEqual("telemetry", options.Monitor.CurrentValue.ApplicationInsightsEndpoint);
    var text = string.Join("\n", logger.Messages);
    Assert.Contains("Endpoints:Observability:Telemetry", text, StringComparison.Ordinal);
    Assert.DoesNotContain("new-telemetry", text, StringComparison.Ordinal);
  }

  /// <summary>Putting the value back removes the pending-restart marker.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_BuildTimeValueRevertedToStartup_ClearsRestartRequired()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var client = new FakeExpClient
    {
      BuildTime = ExpTestData.Document(new Dictionary<string, string> { ["Endpoints:Observability:Telemetry"] = "https://new-telemetry" }),
    };
    using var service = NewService(client, options, state);
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    client.BuildTime = ExpTestData.Document(ExpTestData.BuildTimeValues());
    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(0, state.RestartRequiredKeys.Count);
  }

  /// <summary>When exp cannot answer the build-time read, the run-time values still apply but the cycle is counted as failed, so health shows it.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_BuildTimeUnavailable_AppliesRunTimeButCountsFailure()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var values = ExpTestData.RunTimeValues();
    values["Auth:JWT:Secret"] = "rotated-secret";
    var client = new FakeExpClient
    {
      RunTime = ExpTestData.Document(values),
      BuildTime = ExpDocument.Failed(ExpReadOutcome.Unavailable, "HTTP 503"),
    };
    using var service = NewService(client, options, state);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual("rotated-secret", options.Monitor.CurrentValue.JwtSecret);
    Assert.AreEqual(1, state.ConsecutiveFailures);
    Assert.IsNull(state.LastSuccessAt);
  }

  /// <summary>The interval exp publishes is adopted even when the build-time read fails, so the retry cadence still follows exp.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_BuildTimeUnavailable_StillAdoptsThePublishedInterval()
  {
    using var options = new OptionsHarness();
    var state = new ExpRefreshState();
    var client = new FakeExpClient
    {
      RunTime = ExpTestData.Document(ExpTestData.RunTimeValues(), intervalSeconds: 120),
      BuildTime = ExpDocument.Failed(ExpReadOutcome.Unavailable, "HTTP 503"),
    };
    using var service = NewService(client, options, state);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(TimeSpan.FromSeconds(120), state.Interval);
    Assert.AreEqual(1, state.ConsecutiveFailures);
  }

  /// <summary>An unexpected failure inside a cycle is logged and counted, never thrown into the hosted service.</summary>
  [TestMethod]
  public async Task RefreshOnceAsync_ClientThrows_CountsFailureAndKeepsServing()
  {
    using var options = new OptionsHarness();
    var before = options.Monitor.CurrentValue;
    var state = new ExpRefreshState();
    var logger = new ListLogger<ExpRefreshService>();
    var client = new FakeExpClient { Throw = new InvalidOperationException("boom") };
    using var service = NewService(client, options, state, logger);

    await service.RefreshOnceAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreSame(before, options.Monitor.CurrentValue);
    Assert.AreEqual(1, state.ConsecutiveFailures);
    Assert.IsTrue(logger.Messages.Count > 0);
  }

  /// <summary>The poll delay follows the document interval, kept within 30 seconds and one hour, with plus or minus 10 percent jitter.</summary>
  /// <param name="intervalSeconds">The interval exp published.</param>
  /// <param name="jitterSample">The random sample in [0, 1).</param>
  /// <param name="expectedSeconds">The expected delay.</param>
  [TestMethod]
  [DataRow(300, 0.5, 300.0)]
  [DataRow(5, 0.5, 30.0)]
  [DataRow(99999, 0.5, 3600.0)]
  [DataRow(300, 1.0, 330.0)]
  [DataRow(300, 0.0, 270.0)]
  public void ComputeDelay_HonorsDocumentIntervalClampedTo30And3600Seconds(int intervalSeconds, double jitterSample, double expectedSeconds)
  {
    var delay = ExpRefreshService.ComputeDelay(intervalSeconds, jitterSample);

    Assert.AreEqual(TimeSpan.FromSeconds(expectedSeconds), delay);
  }

  /// <summary>After a failure the next attempt comes sooner, doubling from 30 seconds and never beyond the normal interval.</summary>
  /// <param name="failures">Consecutive failures so far.</param>
  /// <param name="expectedSeconds">The expected delay with neutral jitter.</param>
  [TestMethod]
  [DataRow(0, 300.0)]
  [DataRow(1, 30.0)]
  [DataRow(2, 60.0)]
  [DataRow(3, 120.0)]
  [DataRow(4, 240.0)]
  [DataRow(5, 300.0)]
  [DataRow(50, 300.0)]
  public void NextDelay_AfterFailures_BacksOffFromThirtySecondsUpToTheInterval(int failures, double expectedSeconds)
  {
    var delay = ExpRefreshService.NextDelay(TimeSpan.FromSeconds(300), failures, 0.5);

    Assert.AreEqual(TimeSpan.FromSeconds(expectedSeconds), delay);
  }
}

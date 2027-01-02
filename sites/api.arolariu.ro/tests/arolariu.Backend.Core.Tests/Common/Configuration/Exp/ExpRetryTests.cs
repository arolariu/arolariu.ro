namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;

using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the bounded, jittered retry that wraps one exp document read.</summary>
[TestClass]
public sealed class ExpRetryTests
{
  private static readonly ExpRetryPolicy Policy = new(MaxAttempts: 3, BaseDelay: TimeSpan.FromSeconds(2), Jitter: 0.25);

  private static ExpDocument Result(ExpReadOutcome outcome) => new(outcome, new Dictionary<string, string>(), 300, [], null);

  /// <summary>An outage is retried until the attempts run out, then the last outcome is returned.</summary>
  [TestMethod]
  public async Task RunAsync_UnavailableEveryTime_StopsAtMaxAttempts()
  {
    var attempts = 0;
    var delays = new List<TimeSpan>();

    var result = await ExpRetry.RunAsync(
      _ =>
      {
        attempts++;
        return Task.FromResult(Result(ExpReadOutcome.Unavailable));
      },
      Policy,
      (delay, _) =>
      {
        delays.Add(delay);
        return Task.CompletedTask;
      },
      () => 0.5,
      CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, result.Outcome);
    Assert.AreEqual(3, attempts);
    Assert.AreEqual(2, delays.Count);
  }

  /// <summary>Outcomes a retry cannot change are returned at once.</summary>
  /// <param name="outcomeName">The name of the outcome the first attempt produced.</param>
  [TestMethod]
  [DataRow("Ok")]
  [DataRow("Unauthorized")]
  [DataRow("NotFound")]
  [DataRow("MissingKeys")]
  [DataRow("Rejected")]
  public async Task RunAsync_NonTransientOutcome_IsNotRetried(string outcomeName)
  {
    var outcome = Enum.Parse<ExpReadOutcome>(outcomeName);
    var attempts = 0;

    var result = await ExpRetry.RunAsync(
      _ =>
      {
        attempts++;
        return Task.FromResult(Result(outcome));
      },
      Policy,
      (_, _) => Task.CompletedTask,
      () => 0.5,
      CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(outcome, result.Outcome);
    Assert.AreEqual(1, attempts);
  }

  /// <summary>A recovery on a later attempt is returned and stops the retrying.</summary>
  [TestMethod]
  public async Task RunAsync_UnavailableThenOk_ReturnsOk()
  {
    var attempts = 0;

    var result = await ExpRetry.RunAsync(
      _ => Task.FromResult(Result(++attempts < 2 ? ExpReadOutcome.Unavailable : ExpReadOutcome.Ok)),
      Policy,
      (_, _) => Task.CompletedTask,
      () => 0.5,
      CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Ok, result.Outcome);
    Assert.AreEqual(2, attempts);
  }

  /// <summary>The delay doubles each attempt and the jitter spreads it by plus or minus the configured fraction.</summary>
  /// <param name="jitterSample">The random sample in [0, 1).</param>
  /// <param name="firstSeconds">The expected first delay.</param>
  /// <param name="secondSeconds">The expected second delay.</param>
  [TestMethod]
  [DataRow(0.5, 2.0, 4.0)]
  [DataRow(1.0, 2.5, 5.0)]
  [DataRow(0.0, 1.5, 3.0)]
  public async Task RunAsync_DelayGrowsExponentiallyWithJitterApplied(double jitterSample, double firstSeconds, double secondSeconds)
  {
    var delays = new List<TimeSpan>();

    await ExpRetry.RunAsync(
      _ => Task.FromResult(Result(ExpReadOutcome.Unavailable)),
      Policy,
      (delay, _) =>
      {
        delays.Add(delay);
        return Task.CompletedTask;
      },
      () => jitterSample,
      CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(TimeSpan.FromSeconds(firstSeconds), delays[0]);
    Assert.AreEqual(TimeSpan.FromSeconds(secondSeconds), delays[1]);
  }
}

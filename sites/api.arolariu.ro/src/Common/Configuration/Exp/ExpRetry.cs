namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Diagnostics.CodeAnalysis;
using System.Threading;
using System.Threading.Tasks;

/// <summary>Retries one exp document read with exponential, jittered backoff.</summary>
internal static class ExpRetry
{
  /// <summary>Returns a random sample in [0, 1) that spreads retry and poll timing.</summary>
  /// <returns>The sample.</returns>
  [SuppressMessage("Security", "CA5394:Do not use insecure randomness", Justification = "Jitter only spreads timing across callers; it is not a security decision.")]
  internal static double NextJitter() => Random.Shared.NextDouble();

  /// <summary>
  /// Runs <paramref name="attempt"/> until it ends in anything other than <see cref="ExpReadOutcome.Unavailable"/>
  /// or the policy's attempts are used up.
  /// </summary>
  /// <param name="attempt">One read of the document.</param>
  /// <param name="policy">The attempt and delay bounds.</param>
  /// <param name="delay">Waits for the given time; injected so tests run without sleeping.</param>
  /// <param name="nextJitter">Returns a random sample in [0, 1); injected so tests are deterministic.</param>
  /// <param name="ct">Cancels the retrying.</param>
  /// <returns>The first non-transient document, or the last one once the attempts are exhausted.</returns>
  internal static async Task<ExpDocument> RunAsync(
    Func<CancellationToken, Task<ExpDocument>> attempt,
    ExpRetryPolicy policy,
    Func<TimeSpan, CancellationToken, Task> delay,
    Func<double> nextJitter,
    CancellationToken ct)
  {
    ArgumentNullException.ThrowIfNull(attempt);
    ArgumentNullException.ThrowIfNull(policy);
    ArgumentNullException.ThrowIfNull(delay);
    ArgumentNullException.ThrowIfNull(nextJitter);
    ArgumentOutOfRangeException.ThrowIfLessThan(policy.MaxAttempts, 1);

    var number = 1;
    while (true)
    {
      var document = await attempt(ct).ConfigureAwait(false);
      if (document.Outcome != ExpReadOutcome.Unavailable || number >= policy.MaxAttempts)
      {
        return document;
      }

      await delay(DelayBefore(number + 1, policy, nextJitter()), ct).ConfigureAwait(false);
      number++;
    }
  }

  /// <summary>The pause before attempt <paramref name="nextAttempt"/>: the base delay doubled per retry, spread by the jitter.</summary>
  private static TimeSpan DelayBefore(int nextAttempt, ExpRetryPolicy policy, double sample)
  {
    var spread = 1 + (policy.Jitter * ((2 * sample) - 1));
    return policy.BaseDelay * (Math.Pow(2, nextAttempt - 2) * spread);
  }
}

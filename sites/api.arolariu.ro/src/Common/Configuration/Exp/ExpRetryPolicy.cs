namespace arolariu.Backend.Common.Configuration.Exp;

using System;

/// <summary>Bounds how many times, and how far apart, a failed exp read is retried.</summary>
/// <param name="MaxAttempts">The total number of attempts, including the first.</param>
/// <param name="BaseDelay">The pause before the second attempt; each later pause doubles.</param>
/// <param name="Jitter">The fraction (0 to 1) each pause may shrink or grow by, so callers do not retry in lockstep.</param>
internal sealed record ExpRetryPolicy(int MaxAttempts, TimeSpan BaseDelay, double Jitter)
{
  /// <summary>Three attempts, two seconds apart at first, with 25 percent jitter: enough for exp to finish starting.</summary>
  internal static ExpRetryPolicy Startup { get; } = new(MaxAttempts: 3, BaseDelay: TimeSpan.FromSeconds(2), Jitter: 0.25);
}

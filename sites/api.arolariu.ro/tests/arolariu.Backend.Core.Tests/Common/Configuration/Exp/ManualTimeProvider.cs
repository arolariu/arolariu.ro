namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;

/// <summary>A clock the test moves by hand; timers still run on real time.</summary>
internal sealed class ManualTimeProvider : TimeProvider
{
  private DateTimeOffset _now = new(2027, 1, 2, 0, 0, 0, TimeSpan.Zero);

  public override DateTimeOffset GetUtcNow() => _now;

  internal void Advance(TimeSpan by) => _now += by;
}

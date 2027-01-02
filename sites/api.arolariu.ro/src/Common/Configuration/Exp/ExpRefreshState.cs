namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;

/// <summary>
/// What the refresh loop knows about exp right now: the last good read, the failure streak, the poll interval, and
/// the build-time keys that changed but cannot be applied without a restart.
/// </summary>
/// <remarks>The refresh service is the only writer; the health check reads. Every member is safe across threads.</remarks>
internal sealed class ExpRefreshState
{
  private readonly Lock _gate = new();
  private DateTimeOffset? _lastSuccessAt;
  private int _consecutiveFailures;
  private string[] _restartRequiredKeys = [];
  private TimeSpan _interval = TimeSpan.FromSeconds(ExpDocument.DefaultRefreshIntervalSeconds);

  /// <summary>Gets when exp last answered a refresh with a usable document, or <see langword="null"/> before the first.</summary>
  internal DateTimeOffset? LastSuccessAt
  {
    get { lock (_gate) { return _lastSuccessAt; } }
  }

  /// <summary>Gets how many refreshes in a row have failed; zero after any success.</summary>
  internal int ConsecutiveFailures
  {
    get { lock (_gate) { return _consecutiveFailures; } }
  }

  /// <summary>Gets the build-time keys whose value in exp differs from the one this process started with, sorted.</summary>
  internal IReadOnlyCollection<string> RestartRequiredKeys
  {
    get { lock (_gate) { return _restartRequiredKeys; } }
  }

  /// <summary>Gets the refresh interval exp last published.</summary>
  internal TimeSpan Interval
  {
    get { lock (_gate) { return _interval; } }
  }

  /// <summary>Records a usable refresh, which clears the failure streak.</summary>
  /// <param name="at">When the refresh completed.</param>
  /// <param name="interval">The refresh interval exp published in that document.</param>
  internal void RecordSuccess(DateTimeOffset at, TimeSpan interval)
  {
    lock (_gate)
    {
      _lastSuccessAt = at;
      _consecutiveFailures = 0;
      _interval = interval;
    }
  }

  /// <summary>Records a refresh that did not produce a usable document.</summary>
  /// <param name="interval">The refresh interval exp published, when a document was read before the cycle failed.</param>
  internal void RecordFailure(TimeSpan? interval = null)
  {
    lock (_gate)
    {
      _consecutiveFailures++;
      _interval = interval ?? _interval;
    }
  }

  /// <summary>Replaces the set of build-time keys that are waiting for a restart.</summary>
  /// <param name="keys">The key names; duplicates are ignored.</param>
  internal void SetRestartRequired(IEnumerable<string> keys)
  {
    ArgumentNullException.ThrowIfNull(keys);

    var sorted = keys.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
    lock (_gate)
    {
      _restartRequiredKeys = sorted;
    }
  }
}

namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Generic;

/// <summary>
/// The run-time values the live <c>AzureOptions</c> are built from, so that any rebuild of the options (a refresh, or a
/// configuration reload that clears the options cache) yields the newest values rather than the ones read at startup.
/// </summary>
/// <remarks>
/// Publishing a new set and then removing the cached options entry replaces the old swap of a pre-built instance, which
/// left a window where a reader could rebuild the startup values, including a rotated-out JWT secret, and keep them
/// until the next refresh.
/// </remarks>
/// <param name="initial">The merged run-time and build-time values read at startup.</param>
internal sealed class ExpLiveValues(IReadOnlyDictionary<string, string> initial)
{
  private volatile IReadOnlyDictionary<string, string> _current = initial ?? throw new ArgumentNullException(nameof(initial));

  /// <summary>Gets the values the options are currently built from.</summary>
  internal IReadOnlyDictionary<string, string> Current => _current;

  /// <summary>Publishes a newer set of values; readers that rebuild the options after this call see it.</summary>
  /// <param name="values">The complete set to build the options from.</param>
  internal void Publish(IReadOnlyDictionary<string, string> values)
  {
    ArgumentNullException.ThrowIfNull(values);
    _current = values;
  }
}

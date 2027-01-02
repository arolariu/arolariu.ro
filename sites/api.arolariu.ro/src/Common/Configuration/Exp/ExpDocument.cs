namespace arolariu.Backend.Common.Configuration.Exp;

using System.Collections.Frozen;
using System.Collections.Generic;

/// <summary>How one read of an exp configuration document ended.</summary>
internal enum ExpReadOutcome
{
  /// <summary>exp answered with a well-formed document.</summary>
  Ok,

  /// <summary>exp refused the caller (HTTP 401 or 403); retrying will not help until the identity is fixed.</summary>
  Unauthorized,

  /// <summary>exp has no such endpoint (HTTP 404), which means the address is wrong rather than the service down.</summary>
  NotFound,

  /// <summary>exp rejected the request as malformed (another HTTP 4xx); retrying the same request cannot succeed.</summary>
  Rejected,

  /// <summary>exp is healthy but its store lacks required keys (HTTP 500 with <c>missingRequiredKeys</c>).</summary>
  MissingKeys,

  /// <summary>exp could not be reached, timed out, answered a transient error, or sent an unreadable body.</summary>
  Unavailable,
}

/// <summary>
/// The typed result of reading one exp configuration document.
/// </summary>
/// <param name="Outcome">How the read ended.</param>
/// <param name="Config">The configuration values; empty unless <paramref name="Outcome"/> is <see cref="ExpReadOutcome.Ok"/>.</param>
/// <param name="RefreshIntervalSeconds">How often exp asks clients to refresh, from the document itself.</param>
/// <param name="MissingKeys">The required key names exp reported missing; empty otherwise.</param>
/// <param name="Detail">A short, value-free reason for a failed read, suitable for logs.</param>
internal sealed record ExpDocument(
  ExpReadOutcome Outcome,
  IReadOnlyDictionary<string, string> Config,
  int RefreshIntervalSeconds,
  IReadOnlyList<string> MissingKeys,
  string? Detail)
{
  /// <summary>The interval exp publishes when a document does not state one.</summary>
  internal const int DefaultRefreshIntervalSeconds = 300;

  /// <summary>Builds a document that carries no values because the read failed.</summary>
  /// <param name="outcome">The failure outcome.</param>
  /// <param name="detail">A short, value-free reason.</param>
  /// <returns>An empty document with the given outcome.</returns>
  internal static ExpDocument Failed(ExpReadOutcome outcome, string? detail = null) =>
    new(outcome, FrozenDictionary<string, string>.Empty, DefaultRefreshIntervalSeconds, [], detail);
}

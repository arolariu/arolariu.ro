namespace arolariu.Backend.Common.Configuration.Exp;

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

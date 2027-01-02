namespace arolariu.Backend.Common.Configuration.Exp;

using System.Threading;
using System.Threading.Tasks;

/// <summary>Reads configuration documents from exp and reports whether exp is reachable.</summary>
internal interface IExpConfigClient
{
  /// <summary>Reads the run-time document for the API: the values a running API applies live.</summary>
  /// <param name="label">The App Configuration label to read, for example <c>PRODUCTION</c>.</param>
  /// <param name="ct">Cancels the read.</param>
  /// <returns>The typed outcome; never throws for an exp outage.</returns>
  Task<ExpDocument> GetRunTimeAsync(string label, CancellationToken ct);

  /// <summary>Reads the build-time document for the API: the values that take effect only on restart.</summary>
  /// <param name="label">The App Configuration label to read, for example <c>PRODUCTION</c>.</param>
  /// <param name="ct">Cancels the read.</param>
  /// <returns>The typed outcome; never throws for an exp outage.</returns>
  Task<ExpDocument> GetBuildTimeAsync(string label, CancellationToken ct);

  /// <summary>Probes <c>GET /api/ready</c> over the same transport and handler chain as the document reads.</summary>
  /// <param name="ct">Cancels the probe.</param>
  /// <returns><see langword="true"/> for an HTTP 2xx answer; <see langword="false"/> for anything else.</returns>
  Task<bool> PingAsync(CancellationToken ct);
}

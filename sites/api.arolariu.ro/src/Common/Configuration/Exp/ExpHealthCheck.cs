namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Diagnostics.CodeAnalysis;
using System.Threading;
using System.Threading.Tasks;

using Microsoft.Extensions.Diagnostics.HealthChecks;

/// <summary>
/// Reports whether exp is reachable and whether this process is still in step with it.
/// </summary>
/// <remarks>
/// Unhealthy when exp does not answer its readiness probe. Degraded when exp answers but a build-time key changed
/// (a restart is needed) or the last three refreshes failed (values may be stale). Probing goes through the same
/// <see cref="IExpConfigClient"/> handler chain as the document reads, so it inherits the bearer token and dev-certificate trust.
/// </remarks>
/// <param name="client">The exp client whose readiness probe is used.</param>
/// <param name="state">The refresh record the degraded states are read from.</param>
[SuppressMessage("Performance", "CA1812:Avoid uninstantiated internal classes",
  Justification = "Instantiated by the health-checks framework through AddCheck<T>().")]
internal sealed class ExpHealthCheck(IExpConfigClient client, ExpRefreshState state) : IHealthCheck
{
  private const int DegradedAfterFailures = 3;

  /// <inheritdoc />
  [SuppressMessage("Design", "CA1031:Do not catch general exception types",
    Justification = "Health checks must report Unhealthy for any failure rather than propagate it.")]
  public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default)
  {
    try
    {
      if (!await client.PingAsync(cancellationToken).ConfigureAwait(false))
      {
        return HealthCheckResult.Unhealthy("exp /api/ready did not return a 2xx status.");
      }

      var pending = state.RestartRequiredKeys;
      if (pending.Count > 0)
      {
        return HealthCheckResult.Degraded($"exp is reachable, but a restart is required to apply build-time keys: {string.Join(", ", pending)}.");
      }

      var failures = state.ConsecutiveFailures;
      if (failures >= DegradedAfterFailures)
      {
        return HealthCheckResult.Degraded($"exp is reachable, but the last {failures} configuration refreshes failed; serving the last known good values.");
      }

      return HealthCheckResult.Healthy("exp responded 2xx at /api/ready.");
    }
    catch (Exception ex)
    {
      return HealthCheckResult.Unhealthy($"exp unreachable: {ex.GetType().Name}");
    }
  }
}

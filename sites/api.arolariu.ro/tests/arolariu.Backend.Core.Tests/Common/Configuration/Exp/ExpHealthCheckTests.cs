namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;

using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the health check reports reachability, pending restarts, and repeated refresh failures.</summary>
[TestClass]
public sealed class ExpHealthCheckTests
{
  private static Task<HealthCheckResult> CheckAsync(FakeExpClient client, ExpRefreshState state) =>
    new ExpHealthCheck(client, state).CheckHealthAsync(new HealthCheckContext(), CancellationToken.None);

  /// <summary>A reachable exp with a clean refresh record is healthy.</summary>
  [TestMethod]
  public async Task ExpHealthCheck_PingOk_Healthy()
  {
    var result = await CheckAsync(new FakeExpClient(), new ExpRefreshState()).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Healthy, result.Status);
  }

  /// <summary>A pending build-time change means the running process differs from exp, so health says so.</summary>
  [TestMethod]
  public async Task ExpHealthCheck_PendingRestartKeys_Degraded()
  {
    var state = new ExpRefreshState();
    state.SetRestartRequired(["Endpoints:Observability:Telemetry"]);

    var result = await CheckAsync(new FakeExpClient(), state).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Degraded, result.Status);
    Assert.IsNotNull(result.Description);
    Assert.Contains("Endpoints:Observability:Telemetry", result.Description, System.StringComparison.Ordinal);
  }

  /// <summary>Three failed refreshes in a row mean the values may be stale, so health degrades.</summary>
  [TestMethod]
  public async Task ExpHealthCheck_ThreeConsecutiveFailures_Degraded()
  {
    var state = new ExpRefreshState();
    state.RecordFailure();
    state.RecordFailure();
    state.RecordFailure();

    var result = await CheckAsync(new FakeExpClient(), state).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Degraded, result.Status);
  }

  /// <summary>An exp that does not answer its readiness probe is unhealthy.</summary>
  [TestMethod]
  public async Task ExpHealthCheck_PingFails_Unhealthy()
  {
    var result = await CheckAsync(new FakeExpClient { PingResult = false }, new ExpRefreshState()).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Unhealthy, result.Status);
  }

  /// <summary>An unexpected failure is unhealthy and names only its type, because the health payload is publicly readable.</summary>
  [TestMethod]
  public async Task ExpHealthCheck_PingThrows_UnhealthyWithoutTheExceptionText()
  {
    var client = new FakeExpClient { PingThrow = new System.InvalidOperationException("dial secret-host.invalid:4433 failed") };

    var result = await CheckAsync(client, new ExpRefreshState()).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Unhealthy, result.Status);
    Assert.IsNotNull(result.Description);
    Assert.Contains(nameof(System.InvalidOperationException), result.Description, System.StringComparison.Ordinal);
    Assert.DoesNotContain("secret-host", result.Description, System.StringComparison.Ordinal);
  }
}

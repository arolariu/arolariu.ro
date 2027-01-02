namespace arolariu.Backend.Core.Tests.Core.Domain.General.Extensions;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Core.Domain.General.Extensions;
using arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Tests for <see cref="CosmosDbHealthCheck"/>, which must probe the endpoint the API currently uses, not the one it started with.</summary>
[TestClass]
public sealed class CosmosDbHealthCheckTests
{
  private const string CloudConnection = "AccountEndpoint=https://new-account.documents.azure.com:443/;AccountKey=a2V5;";
  private const string EmulatorConnection = "AccountEndpoint=https://localhost:8081/;AccountKey=a2V5;";

  private static void Switch(OptionsHarness harness, string connection)
  {
    var next = new Dictionary<string, string>(harness.Live.Current, StringComparer.Ordinal) { ["Endpoints:Database:NoSQL"] = connection };
    harness.Live.Publish(next);
    harness.Cache.TryRemove(Options.DefaultName);
  }

  private static Task<HealthCheckResult> Probe(OptionsHarness harness, StubExpHandler handler)
  {
    using var http = new HttpClient(handler, disposeHandler: false);
    return new CosmosDbHealthCheck(harness.Monitor, http).CheckHealthAsync(new HealthCheckContext(), CancellationToken.None);
  }

  /// <summary>After the connection string changes, the next probe goes to the new account.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_AfterTheConnectionStringChanges_ProbesTheNewEndpoint()
  {
    using var harness = new OptionsHarness();
    Switch(harness, "AccountEndpoint=https://old-account.documents.azure.com:443/;AccountKey=a2V5;");
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, "{}");
    _ = await Probe(harness, handler).ConfigureAwait(false);

    Switch(harness, CloudConnection);
    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Healthy, result.Status);
    Assert.AreEqual("new-account.documents.azure.com", handler.Requests[1].Uri?.Host);
  }

  /// <summary>An Azure account that answers with an error is degraded, as before.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_CloudAccountAnswersWithAnError_IsDegraded()
  {
    using var harness = new OptionsHarness();
    Switch(harness, CloudConnection);
    using var handler = StubExpHandler.Responding(HttpStatusCode.ServiceUnavailable, string.Empty);

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Degraded, result.Status);
  }

  /// <summary>The local emulator keeps the stricter rule the URL probe applied: any non-success is unhealthy.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_EmulatorAnswersWithAnError_IsUnhealthy()
  {
    using var harness = new OptionsHarness();
    Switch(harness, EmulatorConnection);
    using var handler = StubExpHandler.Responding(HttpStatusCode.ServiceUnavailable, string.Empty);

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Unhealthy, result.Status);
  }

  /// <summary>A transport failure is reported as unhealthy, never thrown into the health pipeline.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_EndpointUnreachable_IsUnhealthy()
  {
    using var harness = new OptionsHarness();
    Switch(harness, CloudConnection);
    using var handler = new StubExpHandler(_ => throw new HttpRequestException("connection refused"));

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Unhealthy, result.Status);
  }

  /// <summary>The public health payload names the account host, never user-info, a query, or a fragment the configured value may carry.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_EndpointWithUserInfoAndQuery_ReportsOnlyTheAuthority()
  {
    using var harness = new OptionsHarness();
    Switch(harness, "https://svc-user:s3cret-pass@prod-account.documents.azure.com:443/path?key=query-secret#frag-secret");
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, "{}");

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Healthy, result.Status);
    Assert.IsNotNull(result.Description);
    Assert.Contains("prod-account.documents.azure.com", result.Description, StringComparison.Ordinal);
    Assert.DoesNotContain("s3cret-pass", result.Description, StringComparison.Ordinal);
    Assert.DoesNotContain("svc-user", result.Description, StringComparison.Ordinal);
    Assert.DoesNotContain("query-secret", result.Description, StringComparison.Ordinal);
    Assert.DoesNotContain("frag-secret", result.Description, StringComparison.Ordinal);
  }

  /// <summary>A transport exception's text can carry the peer address, so the payload names only the exception type.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_EndpointUnreachable_DescriptionNamesTheTypeNotTheMessage()
  {
    using var harness = new OptionsHarness();
    Switch(harness, CloudConnection);
    using var handler = new StubExpHandler(_ => throw new HttpRequestException("connect to secret-host.invalid:4433 failed"));

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.IsNotNull(result.Description);
    Assert.Contains(nameof(HttpRequestException), result.Description, StringComparison.Ordinal);
    Assert.DoesNotContain("secret-host", result.Description, StringComparison.Ordinal);
  }

  /// <summary>Azure production configures the bare endpoint URI (managed identity, no account key); it is probed, not rejected.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_BareEndpointUri_ProbesThatEndpoint()
  {
    using var harness = new OptionsHarness();
    Switch(harness, "https://prod-account.documents.azure.com:443/");
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, "{}");

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Healthy, result.Status);
    Assert.AreEqual("prod-account.documents.azure.com", handler.Requests[0].Uri?.Host);
  }

  /// <summary>A connection string with no account endpoint cannot be probed and is not silently ignored.</summary>
  [TestMethod]
  public async Task CheckHealthAsync_NoAccountEndpointInTheConnectionString_IsUnhealthy()
  {
    using var harness = new OptionsHarness();
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, "{}");

    var result = await Probe(harness, handler).ConfigureAwait(false);

    Assert.AreEqual(HealthStatus.Unhealthy, result.Status);
    Assert.AreEqual(0, handler.Requests.Count);
  }

  /// <summary>The health pipeline can build the check from the container.</summary>
  [TestMethod]
  public void AddCheck_ResolvesTheCheckFromTheContainer()
  {
    using var harness = new OptionsHarness();
    var services = new ServiceCollection();
    services.AddSingleton(harness.Monitor);
    services.AddHealthChecks().AddCheck<CosmosDbHealthCheck>("cosmosdb");
    using var provider = services.BuildServiceProvider();

    var registration = provider.GetRequiredService<IOptions<HealthCheckServiceOptions>>().Value.Registrations.Single();
    var check = registration.Factory(provider);

    Assert.IsInstanceOfType<CosmosDbHealthCheck>(check);
  }
}

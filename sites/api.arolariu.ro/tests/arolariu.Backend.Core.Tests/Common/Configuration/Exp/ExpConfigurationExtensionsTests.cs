namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Verifies the startup read of exp. Not parallelized: the method reads the process-wide <c>EXP_PROXY_URL</c> and
/// <c>AZURE_CLIENT_ID</c> variables that locate exp.
/// </summary>
[TestClass]
[DoNotParallelize]
public sealed class ExpConfigurationExtensionsTests
{
  private sealed class Scenario : IAsyncDisposable
  {
    private static readonly string[] LocatingVariables = ["EXP_PROXY_URL", "AZURE_CLIENT_ID"];

    private readonly string _contentRoot = Directory.CreateTempSubdirectory("arolariu-api-exp-").FullName;
    private readonly Dictionary<string, string?> _previous = [];
    private WebApplication? _exp;

    internal ConcurrentBag<IReadOnlyDictionary<string, string>> Requests { get; } = [];

    internal string BaseUrl { get; private set; } = string.Empty;

    internal List<TimeSpan> Delays { get; } = [];

    internal async Task StartExpAsync(int runTimeStatus = 200, string? runTimeBody = null, int buildTimeStatus = 200)
    {
      var stubBuilder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = _contentRoot });
      stubBuilder.WebHost.UseUrls("http://127.0.0.1:0");
      _exp = stubBuilder.Build();
      _exp.MapGet("/api/v1/run-time", (HttpContext context) => Answer(context, runTimeStatus, runTimeBody ?? ExpFixtures.Read("run-time.api")));
      _exp.MapGet("/api/v1/build-time", (HttpContext context) => Answer(context, buildTimeStatus, ExpFixtures.Read("build-time.api")));
      await _exp.StartAsync().ConfigureAwait(false);
      BaseUrl = _exp.Urls.First();
    }

    internal void PointAt(string? url, params string[] alsoClear)
    {
      foreach (var name in LocatingVariables.Concat(alsoClear))
      {
        _previous.TryAdd(name, Environment.GetEnvironmentVariable(name));
        Environment.SetEnvironmentVariable(name, null);
      }

      Environment.SetEnvironmentVariable("EXP_PROXY_URL", url);
    }

    internal void SetEnvironment(string name, string value)
    {
      _previous.TryAdd(name, Environment.GetEnvironmentVariable(name));
      Environment.SetEnvironmentVariable(name, value);
    }

    internal WebApplicationBuilder NewBuilder() => WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = _contentRoot });

    internal IReadOnlyDictionary<string, string> Add(WebApplicationBuilder builder) =>
      ExpConfigurationExtensions.AddExpConfiguration(builder, (delay, _) =>
      {
        Delays.Add(delay);
        return Task.CompletedTask;
      }, () => 0.5);

    private IResult Answer(HttpContext context, int status, string body)
    {
      Requests.Add(context.Request.Headers.ToDictionary(header => header.Key, header => header.Value.ToString(), StringComparer.OrdinalIgnoreCase));
      return Results.Text(body, "application/json", Encoding.UTF8, status);
    }

    public async ValueTask DisposeAsync()
    {
      foreach (var (name, value) in _previous)
      {
        Environment.SetEnvironmentVariable(name, value);
      }

      if (_exp is not null)
      {
        await _exp.StopAsync().ConfigureAwait(false);
        await _exp.DisposeAsync().ConfigureAwait(false);
      }

      Directory.Delete(_contentRoot, recursive: true);
    }
  }

  /// <summary>A healthy exp yields the ten startup values, bound to <see cref="AzureOptions"/>, read with the API's identity.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_Success_RegistersOptionsManagerAndBindsAzureOptions()
  {
    await using var scenario = new Scenario();
    await scenario.StartExpAsync().ConfigureAwait(false);
    scenario.PointAt(scenario.BaseUrl);
    var builder = scenario.NewBuilder();

    var values = scenario.Add(builder);

    Assert.AreEqual(10, values.Count);
    Assert.AreEqual("api-secret", builder.Configuration["AzureOptions:JwtSecret"]);
    Assert.AreEqual("https://telemetry.invalid", builder.Configuration["AzureOptions:ApplicationInsightsEndpoint"]);
    Assert.IsTrue(builder.Services.Any(descriptor => descriptor.ServiceType == typeof(IOptionsManager)));
    Assert.AreEqual(2, scenario.Requests.Count);
    Assert.IsTrue(scenario.Requests.All(request => request["X-Exp-Client"] == "api" && request["X-Exp-Target"] == "api"));
  }

  /// <summary>The exp snapshot is added last, so an <c>AzureOptions__*</c> environment variable cannot replace a value exp supplies.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_WithAnAzureOptionsEnvironmentVariable_KeepsTheValuesFromExp()
  {
    await using var scenario = new Scenario();
    await scenario.StartExpAsync().ConfigureAwait(false);
    scenario.PointAt(scenario.BaseUrl);
    scenario.SetEnvironment("AzureOptions__JwtSecret", "masked-by-environment");
    var builder = scenario.NewBuilder();

    scenario.Add(builder);

    Assert.AreEqual("api-secret", builder.Configuration["AzureOptions:JwtSecret"]);
  }

  /// <summary>exp being down is fatal at startup, after bounded retries, with a message that says what to check.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_UnreachableExp_ThrowsAfterRetriesWithActionableMessage()
  {
    await using var scenario = new Scenario();
    scenario.PointAt("http://127.0.0.1:1");
    var builder = scenario.NewBuilder();

    var exception = Assert.ThrowsExactly<InvalidOperationException>(() => scenario.Add(builder));

    Assert.Contains("http://127.0.0.1:1", exception.Message, StringComparison.Ordinal);
    Assert.Contains("3 attempts", exception.Message, StringComparison.Ordinal);
    Assert.Contains("EXP_CALLER_API_IDS", exception.Message, StringComparison.Ordinal);
    Assert.AreEqual(2, scenario.Delays.Count);
  }

  /// <summary>Missing required keys are a configuration error, so startup names them and does not retry.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_MissingKeys_ThrowsNamingKeysWithoutRetry()
  {
    await using var scenario = new Scenario();
    await scenario.StartExpAsync(runTimeStatus: 500, runTimeBody: ExpFixtures.Read("error-missing-keys")).ConfigureAwait(false);
    scenario.PointAt(scenario.BaseUrl);
    var builder = scenario.NewBuilder();

    var exception = Assert.ThrowsExactly<InvalidOperationException>(() => scenario.Add(builder));

    Assert.Contains("Auth:JWT:Secret", exception.Message, StringComparison.Ordinal);
    Assert.Contains("Identity:Tenant:Id", exception.Message, StringComparison.Ordinal);
    Assert.AreEqual(0, scenario.Delays.Count);
    Assert.AreEqual(1, scenario.Requests.Count);
  }

  /// <summary>An exp that refuses the caller is not retried, and the message points at the caller allow-list.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_Unauthorized_ThrowsWithoutRetry()
  {
    await using var scenario = new Scenario();
    await scenario.StartExpAsync(runTimeStatus: 401, runTimeBody: ExpFixtures.Read("error-unauthorized")).ConfigureAwait(false);
    scenario.PointAt(scenario.BaseUrl);
    var builder = scenario.NewBuilder();

    var exception = Assert.ThrowsExactly<InvalidOperationException>(() => scenario.Add(builder));

    Assert.Contains("refused", exception.Message, StringComparison.Ordinal);
    Assert.Contains("EXP_CALLER_API_IDS", exception.Message, StringComparison.Ordinal);
    Assert.AreEqual(0, scenario.Delays.Count);
  }

  /// <summary>Credentials, a query, or a fragment in the exp address never reach a startup failure message.</summary>
  [TestMethod]
  public async Task AddExpConfiguration_AddressWithCredentials_NeverEchoesThem()
  {
    await using var scenario = new Scenario();
    await scenario.StartExpAsync(runTimeStatus: 401, runTimeBody: ExpFixtures.Read("error-unauthorized")).ConfigureAwait(false);
    scenario.PointAt(scenario.BaseUrl.Replace("http://", "http://svc-user:s3cret-pass@", StringComparison.Ordinal) + "/?token=query-secret#frag-secret");
    var builder = scenario.NewBuilder();

    var exception = Assert.ThrowsExactly<InvalidOperationException>(() => scenario.Add(builder));

    Assert.Contains("refused", exception.Message, StringComparison.Ordinal);
    Assert.DoesNotContain("s3cret-pass", exception.Message, StringComparison.Ordinal);
    Assert.DoesNotContain("svc-user", exception.Message, StringComparison.Ordinal);
    Assert.DoesNotContain("query-secret", exception.Message, StringComparison.Ordinal);
    Assert.DoesNotContain("frag-secret", exception.Message, StringComparison.Ordinal);
  }

  /// <summary>A redirect from exp is reported as it is, never followed, so the caller-identity headers cannot be replayed at another host.</summary>
  [TestMethod]
  public async Task CreateHandler_ARedirect_IsNotFollowed()
  {
    var targetHits = 0;
    var targetBuilder = WebApplication.CreateBuilder();
    targetBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var target = targetBuilder.Build();
    target.MapGet("/{**path}", () => Interlocked.Increment(ref targetHits));
    await target.StartAsync().ConfigureAwait(false);

    var redirectorBuilder = WebApplication.CreateBuilder();
    redirectorBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var redirector = redirectorBuilder.Build();
    redirector.MapGet("/{**path}", () => Results.Redirect(target.Urls.First() + "/landed"));
    await redirector.StartAsync().ConfigureAwait(false);

    using var handler = ExpConfigurationExtensions.CreateHandler(new ExpEndpoint(new Uri(redirector.Urls.First()), UseAzureAuth: false));
    using var http = new HttpClient(handler, disposeHandler: false);

    using var response = await http.GetAsync(new Uri(redirector.Urls.First() + "/api/v1/run-time"), CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(System.Net.HttpStatusCode.Redirect, response.StatusCode);
    Assert.AreEqual(0, Volatile.Read(ref targetHits));
  }
}

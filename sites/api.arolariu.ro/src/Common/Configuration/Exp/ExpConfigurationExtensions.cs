namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Frozen;
using System.Collections.Generic;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Azure;
using arolariu.Backend.Common.Options;

using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

/// <summary>Where exp lives and how to authenticate to it, chosen from the bootstrap variables.</summary>
/// <param name="BaseAddress">The exp base address.</param>
/// <param name="UseAzureAuth">Whether requests carry an Entra ID bearer token.</param>
internal sealed record ExpEndpoint(Uri BaseAddress, bool UseAzureAuth)
{
  private const string Azure = "https://exp.arolariu.ro";
  private const string Docker = "http://exp";

  /// <summary>
  /// Gets the address as it may be shown in a message or log: scheme, host, port, and path only, so credentials, a query,
  /// or a fragment accidentally supplied in <c>EXP_PROXY_URL</c> can never be echoed.
  /// </summary>
  internal string Display => BaseAddress.GetComponents(UriComponents.SchemeAndServer | UriComponents.Path, UriFormat.UriEscaped);

  /// <summary>
  /// Picks the endpoint: <c>EXP_PROXY_URL</c> when set (bare-metal development against containerised infrastructure);
  /// otherwise the Azure endpoint when <c>AZURE_CLIENT_ID</c> is present; otherwise the Docker service name.
  /// A bearer token is attached only for the Azure endpoint, so a localhost override never tries Entra ID.
  /// </summary>
  /// <returns>The resolved endpoint.</returns>
  internal static ExpEndpoint FromEnvironment() => Resolve(
    Environment.GetEnvironmentVariable("EXP_PROXY_URL"),
    isAzureEnvironment: !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AZURE_CLIENT_ID")));

  /// <summary>The testable core of <see cref="FromEnvironment"/>.</summary>
  /// <param name="explicitUrl">The <c>EXP_PROXY_URL</c> override, if any.</param>
  /// <param name="isAzureEnvironment">Whether <c>AZURE_CLIENT_ID</c> is present.</param>
  /// <returns>The resolved endpoint.</returns>
  internal static ExpEndpoint Resolve(string? explicitUrl, bool isAzureEnvironment)
  {
    var baseUrl = !string.IsNullOrEmpty(explicitUrl) ? explicitUrl : isAzureEnvironment ? Azure : Docker;
    var address = new Uri(baseUrl);

    return new ExpEndpoint(address, IsAzureOrigin(address));
  }

  // The scheme, host, and port decide, not the spelling, so a trailing slash or upper-case host still authenticates and a
  // look-alike host or plain HTTP never receives a token.
  private static bool IsAzureOrigin(Uri address)
  {
    var azure = new Uri(Azure);
    return string.Equals(address.Scheme, azure.Scheme, StringComparison.OrdinalIgnoreCase)
      && string.Equals(address.Host, azure.Host, StringComparison.OrdinalIgnoreCase)
      && address.Port == azure.Port;
  }
}

/// <summary>
/// The one entry point that makes exp the API's only configuration source.
/// </summary>
public static class ExpConfigurationExtensions
{
  /// <summary>The App Configuration label the API reads.</summary>
  internal const string Label = "PRODUCTION";

  private const string ExpScope = "api://950ac239-5c2c-4759-bd83-911e68f6a8c9/.default";

  /// <summary>
  /// Reads the API's configuration from exp at startup and keeps it current afterwards.
  /// </summary>
  /// <remarks>
  /// <para>
  /// Startup is strict: the run-time and build-time documents are read with three attempts (2 s base, 25 percent
  /// jitter) and the host does not start if exp is unreachable, refuses the API, or reports required keys missing.
  /// The values are bound to <see cref="AzureOptions"/> from the last configuration provider, so no appsettings entry
  /// or <c>AzureOptions__*</c> environment variable can replace one. Only <c>EXP_PROXY_URL</c>, <c>AZURE_CLIENT_ID</c>
  /// and <c>INFRA</c> are read from the environment, to locate exp.
  /// </para>
  /// <para>
  /// After startup a hosted service re-reads the run-time document on the interval exp publishes and applies changes
  /// live; a changed build-time key is reported through the exp health check and applies on restart.
  /// </para>
  /// </remarks>
  /// <param name="builder">The web application builder to configure.</param>
  /// <returns>The merged run-time and build-time values read at startup.</returns>
  /// <exception cref="InvalidOperationException">exp could not supply a complete configuration.</exception>
  public static IReadOnlyDictionary<string, string> AddExpConfiguration(this WebApplicationBuilder builder) =>
    AddExpConfiguration(builder, Task.Delay, ExpRetry.NextJitter);

  /// <summary>The testable core of <see cref="AddExpConfiguration(WebApplicationBuilder)"/>, with the retry delay and jitter injected.</summary>
  /// <param name="builder">The web application builder to configure.</param>
  /// <param name="delay">Waits between startup attempts.</param>
  /// <param name="nextJitter">Returns a random sample in [0, 1).</param>
  /// <returns>The merged run-time and build-time values read at startup.</returns>
  internal static IReadOnlyDictionary<string, string> AddExpConfiguration(
    this WebApplicationBuilder builder,
    Func<TimeSpan, CancellationToken, Task> delay,
    Func<double> nextJitter)
  {
    ArgumentNullException.ThrowIfNull(builder);
    ArgumentNullException.ThrowIfNull(delay);
    ArgumentNullException.ThrowIfNull(nextJitter);

    var services = builder.Services;
    var endpoint = ExpEndpoint.FromEnvironment();
    var identity = ExpClientIdentity.ForApi();

    // The host has not started and no SynchronizationContext exists, so this is the one place blocking is safe.
    var (values, intervalSeconds) = LoadStartupValuesAsync(endpoint, identity, delay, nextJitter).GetAwaiter().GetResult();
    Console.WriteLine($"[exp] Loaded {values.Count} config keys from {endpoint.Display}.");

    var state = new ExpRefreshState();
    state.RecordSuccess(TimeProvider.System.GetUtcNow(), TimeSpan.FromSeconds(intervalSeconds));

    services.AddSingleton(identity);
    services.AddSingleton(state);
    services.AddHttpClient<IExpConfigClient, ExpConfigClient>(http =>
      {
        http.BaseAddress = endpoint.BaseAddress;
        http.Timeout = TimeSpan.FromSeconds(30);
      })
      .ConfigurePrimaryHttpMessageHandler(() => CreateHandler(endpoint));

    services.AddSingleton<IOptionsManager, CloudOptionsManager>();

    // Added last, so the values win over the default providers; an absent key binds as the empty string the options declare.
    builder.Configuration.AddInMemoryCollection(ExpKeys.ToConfigurationEntries(values));
    services.Configure<AzureOptions>(builder.Configuration.GetSection("AzureOptions"));

    // Every build of the options ends by applying the newest published run-time values, so a rebuild (after a refresh or a
    // configuration reload) never serves the values read at startup.
    var liveValues = new ExpLiveValues(values);
    services.AddSingleton(liveValues);
    services.AddOptions<AzureOptions>().Configure<ExpLiveValues>((options, live) => ExpKeys.Apply(options, live.Current));

    services.AddHostedService(provider => new ExpRefreshService(
      provider.GetRequiredService<IExpConfigClient>(),
      provider.GetRequiredService<IOptionsMonitor<AzureOptions>>(),
      provider.GetRequiredService<IOptionsMonitorCache<AzureOptions>>(),
      provider.GetRequiredService<ExpLiveValues>(),
      provider.GetRequiredService<ExpRefreshState>(),
      values,
      provider.GetRequiredService<ILogger<ExpRefreshService>>()));

    services.AddHealthChecks().AddCheck<ExpHealthCheck>("exp", tags: ["config"]);

    return values;
  }

  private static async Task<(IReadOnlyDictionary<string, string> Values, int IntervalSeconds)> LoadStartupValuesAsync(
    ExpEndpoint endpoint,
    ExpClientIdentity identity,
    Func<TimeSpan, CancellationToken, Task> delay,
    Func<double> nextJitter)
  {
#pragma warning disable CA2000 // The handler is disposed with the HttpClient (disposeHandler: true).
    using var http = new HttpClient(CreateHandler(endpoint), disposeHandler: true)
    {
      BaseAddress = endpoint.BaseAddress,
      Timeout = TimeSpan.FromSeconds(30),
    };
#pragma warning restore CA2000
    var client = new ExpConfigClient(http, identity, NullLogger<ExpConfigClient>.Instance);
    var policy = ExpRetryPolicy.Startup;

    async Task Announce(TimeSpan wait, CancellationToken ct)
    {
      Console.WriteLine($"[exp] exp at {endpoint.Display} is not ready; retrying in {wait.TotalSeconds:0.#}s...");
      await delay(wait, ct).ConfigureAwait(false);
    }

    var runTime = Require(
      await ExpRetry.RunAsync(ct => client.GetRunTimeAsync(Label, ct), policy, Announce, nextJitter, CancellationToken.None).ConfigureAwait(false),
      "run-time",
      endpoint,
      policy);
    var buildTime = Require(
      await ExpRetry.RunAsync(ct => client.GetBuildTimeAsync(Label, ct), policy, Announce, nextJitter, CancellationToken.None).ConfigureAwait(false),
      "build-time",
      endpoint,
      policy);

    var merged = new Dictionary<string, string>(runTime.Config, StringComparer.Ordinal);
    foreach (var (key, value) in buildTime.Config)
    {
      merged[key] = value;
    }

    return (merged.ToFrozenDictionary(StringComparer.Ordinal), runTime.RefreshIntervalSeconds);
  }

  private static ExpDocument Require(ExpDocument document, string stage, ExpEndpoint endpoint, ExpRetryPolicy policy)
  {
    var url = endpoint.Display;
    return document.Outcome switch
    {
      ExpReadOutcome.Ok => document,
      ExpReadOutcome.MissingKeys => throw new InvalidOperationException(
        $"exp at {url} reported required {stage} configuration keys missing or blank in its store: {string.Join(", ", document.MissingKeys)}. " +
        "Add real values for them in the exp configuration store, then restart the API."),
      ExpReadOutcome.Unauthorized => throw new InvalidOperationException(
        $"exp at {url} refused the API ({document.Detail}). Verify the API's managed identity is in EXP_CALLER_API_IDS on the exp " +
        "service and that AZURE_CLIENT_ID is set correctly for Azure deployments."),
      ExpReadOutcome.NotFound or ExpReadOutcome.Rejected => throw new InvalidOperationException(
        $"exp at {url} does not serve the {stage} document ({document.Detail}). Verify EXP_PROXY_URL points at an exp instance that supports /api/v1/{stage}."),
      _ => throw new InvalidOperationException(
        $"Unable to read the API {stage} configuration from exp at {url} after {policy.MaxAttempts} attempts ({document.Detail}). " +
        $"Verify: (1) exp is running and healthy at {url}api/health, (2) AZURE_CLIENT_ID is set correctly for Azure deployments, " +
        "(3) the API's managed identity is in EXP_CALLER_API_IDS on the exp service."),
    };
  }

  internal static HttpMessageHandler CreateHandler(ExpEndpoint endpoint)
  {
    // A redirect is never followed: exp answers where it is asked, so a Location header is a misconfiguration (or worse),
    // and following it would replay the caller-identity headers at another host.
    HttpMessageHandler handler = new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(2), AllowAutoRedirect = false };
    if (endpoint.UseAzureAuth)
    {
      handler = new BearerTokenHandler(AzureCredentialFactory.CreateCredential(), ExpScope) { InnerHandler = handler };
    }

    return handler;
  }
}

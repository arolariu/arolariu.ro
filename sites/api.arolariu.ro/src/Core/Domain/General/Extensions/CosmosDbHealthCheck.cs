namespace arolariu.Backend.Core.Domain.General.Extensions;

using System;
using System.Diagnostics.CodeAnalysis;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Options;

using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;

/// <summary>
/// Lightweight health check that verifies Cosmos DB endpoint reachability.
/// </summary>
/// <remarks>
/// The endpoint is read from the live options on every probe, so after a connection string changes in exp the check
/// follows the account the API is actually using. Uses a shared HttpClient to avoid socket exhaustion from repeated checks.
/// An Azure account that answers with an error is degraded; the local emulator must answer successfully to be healthy.
/// The endpoint is the <c>AccountEndpoint</c> of a full connection string (emulator) or the bare endpoint URI (Azure).
/// </remarks>
internal sealed partial class CosmosDbHealthCheck : IHealthCheck
{
  private static readonly HttpClient SharedClient = new() { Timeout = TimeSpan.FromSeconds(10) };

  private readonly IOptionsMonitor<AzureOptions> _options;
  private readonly HttpClient _client;

  /// <summary>Initializes the check over the live options and the shared client.</summary>
  /// <param name="options">The live options that hold the Cosmos connection string.</param>
  public CosmosDbHealthCheck(IOptionsMonitor<AzureOptions> options)
    : this(options, SharedClient)
  {
  }

  /// <summary>Initializes the check with an explicit client, so a test can observe the probe.</summary>
  /// <param name="options">The live options that hold the Cosmos connection string.</param>
  /// <param name="client">The client that sends the probe.</param>
  internal CosmosDbHealthCheck(IOptionsMonitor<AzureOptions> options, HttpClient client)
  {
    ArgumentNullException.ThrowIfNull(options);
    ArgumentNullException.ThrowIfNull(client);

    _options = options;
    _client = client;
  }

  [GeneratedRegex(@"AccountEndpoint=([^;]+)", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
  private static partial Regex AccountEndpointPattern();

  /// <inheritdoc />
  [SuppressMessage("Design", "CA1031:Do not catch general exception types",
      Justification = "Health checks must return Unhealthy for any failure, not propagate exceptions.")]
  public async Task<HealthCheckResult> CheckHealthAsync(
      HealthCheckContext context,
      CancellationToken cancellationToken = default)
  {
    var connectionString = _options.CurrentValue.NoSqlConnectionString;
    var match = AccountEndpointPattern().Match(connectionString);

    // The emulator uses a full connection string; Azure production configures the bare endpoint URI (managed identity).
    var candidate = match.Success ? match.Groups[1].Value : connectionString;
    if (!Uri.TryCreate(candidate, UriKind.Absolute, out var endpoint)
      || (endpoint.Scheme != Uri.UriSchemeHttps && endpoint.Scheme != Uri.UriSchemeHttp))
    {
      return HealthCheckResult.Unhealthy("CosmosDB connection string has no usable endpoint.");
    }

    try
    {
      var response = await _client.GetAsync(endpoint, cancellationToken).ConfigureAwait(false);
      if (response.IsSuccessStatusCode)
      {
        return HealthCheckResult.Healthy($"CosmosDB reachable at {endpoint.GetComponents(UriComponents.SchemeAndServer, UriFormat.UriEscaped)}");
      }

      var isAzureAccount = endpoint.Host.Contains("documents.azure.com", StringComparison.OrdinalIgnoreCase);
      return isAzureAccount
        ? HealthCheckResult.Degraded($"CosmosDB returned {response.StatusCode}")
        : HealthCheckResult.Unhealthy($"CosmosDB emulator returned {response.StatusCode}");
    }
    catch (Exception ex)
    {
      return HealthCheckResult.Unhealthy($"CosmosDB unreachable: {ex.GetType().Name}");
    }
  }
}

namespace arolariu.Backend.Common.Options;

using System;

using Microsoft.Extensions.Options;

/// <summary>
/// Provides the application's configuration values, which the exp configuration service supplies.
/// </summary>
/// <remarks>
/// <para>
/// The exp configuration service is the only source of these values. <c>ExpRefreshService</c> keeps them current: the host
/// reads them from exp at startup and re-reads the run-time document on the interval exp advertises, publishing each
/// change through <see cref="IOptionsMonitor{TOptions}"/>;
/// no Key Vault or Azure App Configuration is read by the API, and the exp snapshot is registered after the default
/// configuration providers, so an appsettings entry or an <c>AzureOptions__*</c> environment variable cannot replace a value
/// exp supplies. The monitor's current value is therefore always the last snapshot exp supplied. What does come from the
/// process environment is the bootstrap that locates exp and names the deployment mode (<c>EXP_PROXY_URL</c>,
/// <c>AZURE_CLIENT_ID</c>, <c>INFRA</c>), not an option value.
/// </para>
/// </remarks>
/// <example>
/// <code>
/// // Registration in dependency injection container
/// services.Configure&lt;AzureOptions&gt;(configuration.GetSection("AzureOptions"));
/// services.AddSingleton&lt;IOptionsManager, CloudOptionsManager&gt;();
///
/// // Usage in application services
/// var options = optionsManager.GetApplicationOptions();
/// var cognitiveEndpoint = options.CognitiveServicesEndpoint;
/// </code>
/// </example>
public class CloudOptionsManager(IOptionsMonitor<AzureOptions> azureOptionsMonitor) : IOptionsManager
{
  /// <summary>
  /// Tracks the <see cref="AzureOptions"/> snapshot that the configuration refresh service publishes.
  /// </summary>
  /// <exception cref="ArgumentNullException">
  /// Thrown when the azureOptionsMonitor parameter is null during construction.
  /// </exception>
  private readonly IOptionsMonitor<AzureOptions> AzureOptionsMonitor =
    azureOptionsMonitor ?? throw new ArgumentNullException(nameof(azureOptionsMonitor));

  /// <inheritdoc/>
  /// <remarks>
  /// The returned object holds the most recent values exp supplied; a value exp did not supply at startup is the default defined
  /// in <see cref="ApplicationOptions"/>, and one missing from a later refresh keeps its previous value. Calls are cheap: they read the in-memory monitor and never reach exp.
  /// </remarks>
  /// <returns>
  /// An <see cref="ApplicationOptions"/> instance containing the current configuration values.
  /// </returns>
  public ApplicationOptions GetApplicationOptions() => AzureOptionsMonitor.CurrentValue;
}
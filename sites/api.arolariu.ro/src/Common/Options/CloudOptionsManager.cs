namespace arolariu.Backend.Common.Options;

using System;

using Microsoft.Extensions.Options;

/// <summary>
/// Provides the application's configuration values, which the exp configuration service supplies.
/// </summary>
/// <remarks>
/// <para>
/// The exp configuration service is the only source of these values. <c>ConfigRefreshHostedService</c> reads them from
/// exp at startup and refreshes them on a timer, publishing each update through <see cref="IOptionsMonitor{TOptions}"/>;
/// no Key Vault, Azure App Configuration, environment variable, appsettings file or other local file is read directly
/// by the API. The monitor's current value is therefore always the last snapshot exp supplied.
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
  /// The returned object holds the most recent values exp supplied; a value exp has not supplied keeps the default defined
  /// in <see cref="ApplicationOptions"/>. Calls are cheap: they read the in-memory monitor and never reach exp.
  /// </remarks>
  /// <returns>
  /// An <see cref="ApplicationOptions"/> instance containing the current configuration values.
  /// </returns>
  public ApplicationOptions GetApplicationOptions() => AzureOptionsMonitor.CurrentValue;
}
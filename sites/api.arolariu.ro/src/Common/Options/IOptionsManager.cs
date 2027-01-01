namespace arolariu.Backend.Common.Options;

using System;

/// <summary>
/// Defines the contract for retrieving and managing application configuration options.
/// This interface abstracts the configuration retrieval mechanism, enabling different implementations
/// for various deployment environments and configuration sources.
/// </summary>
/// <remarks>
/// <para>
/// The IOptionsManager interface provides a unified abstraction for accessing application configuration
/// regardless of the underlying storage mechanism or environment. This design enables:
/// </para>
/// <para>
/// <strong>Configuration Source:</strong>
/// The exp configuration service is the only source of application configuration. Implementations read the values
/// exp supplies and must not substitute environment variables, appsettings files, user secrets or other local files.
/// </para>
/// <para>
/// <strong>Testability:</strong>
/// Tests substitute an in-memory implementation of this interface instead of reaching exp.
/// </para>
/// <para>
/// The interface is designed for dependency injection, allowing consumers to depend on the
/// abstraction rather than concrete configuration implementations. This promotes testability
/// and environment-specific configuration without code changes.
/// </para>
/// </remarks>
/// <example>
/// <code>
/// // Dependency injection registration
/// services.AddSingleton&lt;IOptionsManager, CloudOptionsManager&gt;();
///
/// // Usage in a service
/// public class InvoiceService
/// {
///     private readonly ApplicationOptions _options;
///
///     public InvoiceService(IOptionsManager optionsManager)
///     {
///         _options = optionsManager.GetApplicationOptions();
///     }
///
///     public async Task ProcessInvoiceAsync()
///     {
///         var connectionString = _options.NoSqlConnectionString;
///         // Use configuration for business logic
///     }
/// }
/// </code>
/// </example>
public interface IOptionsManager
{
  /// <summary>
  /// Retrieves the complete application configuration options.
  /// This method provides access to all configuration settings required by the application,
  /// including service endpoints, authentication settings, and operational parameters.
  /// </summary>
  /// <returns>
  /// An <see cref="ApplicationOptions"/> instance containing all application configuration values.
  /// The returned object includes settings for databases, external services, authentication,
  /// and application metadata.
  /// </returns>
  /// <remarks>
  /// <para>
  /// This method returns the most recent values the exp configuration service supplied and reads no other source.
  /// The implementation is responsible for:
  /// </para>
  /// <para>
  /// <strong>Configuration Retrieval:</strong>
  /// - Returning exp-supplied values only, never merging environment variables, appsettings entries, user secrets or other local files
  /// - Never inventing a value exp has not supplied: an absent value stays the default defined in <see cref="ApplicationOptions"/>
  /// </para>
  /// <para>
  /// <strong>Security Considerations:</strong>
  /// - Avoiding exposure of secrets in logs or error messages
  /// </para>
  /// <para>
  /// <strong>Performance Considerations:</strong>
  /// - Serving values from memory; fetching and refreshing them from exp belongs to the configuration refresh service, not to each call
  /// </para>
  /// </remarks>
  /// <example>
  /// <code>
  /// // Basic usage
  /// var options = optionsManager.GetApplicationOptions();
  ///
  /// // Access specific configuration sections
  /// var databaseConnection = options.SqlConnectionString;
  /// var jwtSettings = new
  /// {
  ///     Issuer = options.JwtIssuer,
  ///     Audience = options.JwtAudience,
  ///     Secret = options.JwtSecret
  /// };
  ///
  /// // Use configuration for service initialization
  /// var storageClient = new BlobServiceClient(options.StorageAccountEndpoint);
  /// </code>
  /// </example>
  /// <exception cref="InvalidOperationException">
  /// Thrown when required configuration values are missing or invalid.
  /// </exception>
  ApplicationOptions GetApplicationOptions();
}

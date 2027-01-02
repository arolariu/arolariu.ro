namespace arolariu.Backend.Common;

using System;

using Microsoft.Extensions.Logging;

/// <summary>
/// Provides source-generated, zero-allocation logging methods for the Common package.
/// Covers Key Vault configuration loading and configuration proxy refresh workflows.
/// </summary>
/// <remarks>
/// Event ID scheme for the Common package:
/// <list type="bullet">
///   <item><c>0–99</c> — OTel setup and Key Vault configuration loading</item>
///   <item><c>410_1xx</c> — Configuration proxy refresh lifecycle</item>
///   <item><c>410_2xx</c> — Configuration proxy client errors</item>
///   <item><c>410_3xx</c> — exp configuration client, refresh, and health</item>
/// </list>
/// </remarks>
public static partial class Log
{
  #region Key Vault and Configuration Loading (0–99)

  /// <summary>
  /// Logs a critical error when a required configuration option is missing from both configuration files and Key Vault.
  /// </summary>
  /// <param name="logger">The logger instance to write the message to.</param>
  /// <param name="propertyName">The name of the missing configuration property.</param>
  /// <param name="keyVaultName">The name of the Key Vault that was checked for the missing value.</param>
  [LoggerMessage(0, LogLevel.Critical,
    message: "The option {propertyName} is missing from the configuration file AND from the specified Key Vault: {keyVaultName}")]
  public static partial void LogOptionValueIsCompletelyMissing(this ILogger logger, string propertyName, string keyVaultName);

  /// <summary>
  /// Logs successful retrieval of a configuration option from Azure Key Vault.
  /// </summary>
  /// <param name="logger">The logger instance to write the message to.</param>
  /// <param name="propertyName">The name of the configuration property that was loaded.</param>
  /// <param name="keyVaultName">The name of the Key Vault from which the value was retrieved.</param>
  [LoggerMessage(1, LogLevel.Information, "The option {propertyName} was loaded from a Key Vault: {keyVaultName}.")]
  public static partial void LogOptionValueFromKeyVault(this ILogger logger, string propertyName, string keyVaultName);

  /// <summary>
  /// Logs successful retrieval of a configuration option from local configuration files.
  /// </summary>
  /// <param name="logger">The logger instance to write the message to.</param>
  /// <param name="propertyName">The name of the configuration property that was loaded from files.</param>
  [LoggerMessage(2, LogLevel.Information, "The option {propertyName} was loaded from the configuration file.")]
  public static partial void LogOptionValueFromConfiguration(this ILogger logger, string propertyName);

  #endregion

  #region Configuration Proxy Refresh (410_1xx)

  /// <summary>
  /// Logs successful configuration and feature refresh from the proxy.
  /// </summary>
  /// <param name="logger">The logger instance.</param>
  [LoggerMessage(
    EventId = 410_103,
    Level = LogLevel.Information,
    Message = "Config and features refreshed from proxy.")]
  public static partial void LogRefreshSucceeded(this ILogger logger);

  /// <summary>
  /// Logs refresh failures and next retry interval.
  /// </summary>
  /// <param name="logger">The logger instance.</param>
  /// <param name="exception">The exception encountered during refresh.</param>
  /// <param name="interval">The retry interval.</param>
  [LoggerMessage(
    EventId = 410_104,
    Level = LogLevel.Warning,
    Message = "Config refresh failed. Retrying in {Interval}.")]
  public static partial void LogRefreshFailed(this ILogger logger, Exception exception, TimeSpan interval);

  /// <summary>
  /// Logs when config values are unavailable during a refresh cycle.
  /// The config snapshot is retained from the previous cycle.
  /// </summary>
  /// <param name="logger">The logger instance.</param>
  [LoggerMessage(
    EventId = 410_105,
    Level = LogLevel.Warning,
    Message = "Config refresh returned no config values. Config snapshot unchanged.")]
  public static partial void LogBootstrapMissing(this ILogger logger);

  #endregion

  #region Configuration Proxy Client Errors (410_2xx)

  /// <summary>
  /// Logs a non-success HTTP status code from the exp service for a config key.
  /// </summary>
  [LoggerMessage(
    EventId = 410_201,
    Level = LogLevel.Warning,
    Message = "exp returned HTTP {StatusCode} for config key '{Key}'.")]
  public static partial void LogConfigKeyHttpError(this ILogger logger, int statusCode, string key);

  /// <summary>
  /// Logs a network-level error when the exp service is unreachable.
  /// </summary>
  [LoggerMessage(
    EventId = 410_202,
    Level = LogLevel.Error,
    Message = "Network error fetching config key '{Key}' from exp — service may be unreachable.")]
  public static partial void LogConfigKeyNetworkError(this ILogger logger, Exception exception, string key);

  /// <summary>
  /// Logs a timeout when fetching a config key from the exp service.
  /// </summary>
  [LoggerMessage(
    EventId = 410_203,
    Level = LogLevel.Error,
    Message = "Timeout fetching config key '{Key}' from exp.")]
  public static partial void LogConfigKeyTimeout(this ILogger logger, Exception exception, string key);

  /// <summary>
  /// Logs a JSON deserialization failure for a config key response.
  /// </summary>
  [LoggerMessage(
    EventId = 410_204,
    Level = LogLevel.Error,
    Message = "Failed to deserialize exp response for config key '{Key}' — response may be malformed.")]
  public static partial void LogConfigKeyDeserializationError(this ILogger logger, Exception exception, string key);

  #endregion

  #region exp Configuration Client (410_3xx)

  /// <summary>Logs a document read that ended in something other than a usable document. Carries no configuration values.</summary>
  [LoggerMessage(
    EventId = 410_301,
    Level = LogLevel.Warning,
    Message = "exp {Stage} document read failed: {Outcome} (HTTP {StatusCode}).")]
  public static partial void LogExpReadFailed(this ILogger logger, string stage, string outcome, int statusCode);

  /// <summary>Logs the names of required keys exp reported missing. Names only, never values.</summary>
  [LoggerMessage(
    EventId = 410_302,
    Level = LogLevel.Warning,
    Message = "exp {Stage} document is missing required keys: {Keys}.")]
  public static partial void LogExpMissingKeys(this ILogger logger, string stage, string keys);

  /// <summary>Logs a request that failed before any response arrived (refused, reset, or timed out).</summary>
  [LoggerMessage(
    EventId = 410_303,
    Level = LogLevel.Warning,
    Message = "exp {Stage} request failed before a response arrived: {Reason}.")]
  public static partial void LogExpTransportFailure(this ILogger logger, string stage, string reason);

  /// <summary>Logs the names of run-time keys a refresh changed in the live options. Names only, never values.</summary>
  [LoggerMessage(
    EventId = 410_310,
    Level = LogLevel.Information,
    Message = "exp run-time configuration changed; applied keys: {Keys}.")]
  public static partial void LogExpRefreshApplied(this ILogger logger, string keys);

  /// <summary>Logs build-time keys whose value in exp differs from what this process started with. Names only, never values.</summary>
  [LoggerMessage(
    EventId = 410_311,
    Level = LogLevel.Warning,
    Message = "exp build-time configuration changed for keys {Keys}; restart the API to apply it.")]
  public static partial void LogExpRestartRequired(this ILogger logger, string keys);

  /// <summary>Logs a refresh cycle that kept the last known good configuration because exp did not supply a usable document.</summary>
  [LoggerMessage(
    EventId = 410_312,
    Level = LogLevel.Warning,
    Message = "exp refresh failed ({Outcome}); keeping the last known good configuration. Consecutive failures: {Failures}.")]
  public static partial void LogExpRefreshFailed(this ILogger logger, string outcome, int failures);

  /// <summary>Logs an unexpected exception inside a refresh cycle, which is contained so the host keeps running.</summary>
  [LoggerMessage(
    EventId = 410_313,
    Level = LogLevel.Error,
    Message = "Unexpected failure during an exp refresh cycle; keeping the last known good configuration.")]
  public static partial void LogExpRefreshCrashed(this ILogger logger, Exception exception);

  #endregion
}

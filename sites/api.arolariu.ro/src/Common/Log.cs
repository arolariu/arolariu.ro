namespace arolariu.Backend.Common;

using System;

using Microsoft.Extensions.Logging;

/// <summary>
/// Provides source-generated, zero-allocation logging methods for the Common package.
/// Covers Key Vault configuration loading and the exp configuration client workflows.
/// </summary>
/// <remarks>
/// Event ID scheme for the Common package:
/// <list type="bullet">
///   <item><c>0–99</c> — OTel setup and Key Vault configuration loading</item>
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

  /// <summary>Logs that an SDK client was rebuilt because the configuration it was built from changed. Names the client type only.</summary>
  [LoggerMessage(
    EventId = 410_320,
    Level = LogLevel.Information,
    Message = "{Client} was rebuilt because its configuration changed in exp.")]
  public static partial void LogLiveClientRebuilt(this ILogger logger, string client);

  /// <summary>Logs a rebuild that failed, so the previous client keeps serving. Names the client and exception types only, never values.</summary>
  [LoggerMessage(
    EventId = 410_321,
    Level = LogLevel.Warning,
    Message = "{Client} could not be rebuilt after a configuration change ({Reason}); the previous client keeps serving and the rebuild is retried later.")]
  public static partial void LogLiveClientRebuildFailed(this ILogger logger, string client, string reason);

  /// <summary>Logs a replaced client whose disposal threw, so the failure is observed instead of lost. Names the client and exception types only.</summary>
  [LoggerMessage(
    EventId = 410_322,
    Level = LogLevel.Warning,
    Message = "A replaced {Client} could not be disposed ({Reason}).")]
  public static partial void LogLiveClientDisposeFailed(this ILogger logger, string client, string reason);

  #endregion
}

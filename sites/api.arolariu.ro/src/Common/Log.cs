namespace arolariu.Backend.Common;

using System;

using Microsoft.Extensions.Logging;

/// <summary>
/// Provides source-generated, zero-allocation logging methods for the Common package.
/// Covers the configuration proxy refresh workflow.
/// </summary>
/// <remarks>
/// Event ID scheme for the Common package:
/// <list type="bullet">
///   <item><c>410_1xx</c> — Configuration proxy refresh lifecycle</item>
///   <item><c>410_2xx</c> — Configuration proxy client errors</item>
/// </list>
/// </remarks>
public static partial class Log
{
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
  /// Config and feature snapshots are retained from the previous cycle.
  /// </summary>
  /// <param name="logger">The logger instance.</param>
  [LoggerMessage(
    EventId = 410_105,
    Level = LogLevel.Warning,
    Message = "Config refresh returned no config values. Config and feature snapshots unchanged.")]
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
}

namespace arolariu.Backend.Core;

using Microsoft.Extensions.Logging;

/// <summary>
/// Provides source-generated, zero-allocation logging methods for the Core project.
/// Covers the middleware pipeline and health checks.
/// </summary>
/// <remarks>
/// Event ID scheme for the Core project:
/// <list type="bullet">
///   <item><c>500_2xx</c> — Middleware pipeline and request processing</item>
///   <item><c>500_3xx</c> — Health checks and infrastructure probes</item>
/// </list>
/// </remarks>
internal static partial class Log
{
  #region Middleware Pipeline and Request Processing (500_2xx)

  /// <summary>
  /// Logs that the general application pipeline configuration has started.
  /// </summary>
  [LoggerMessage(
    EventId = 500_200,
    Level = LogLevel.Information,
    Message = "Application pipeline configuration started.")]
  public static partial void LogPipelineConfigurationStarted(this ILogger logger);

  /// <summary>
  /// Logs that the general application pipeline configuration completed.
  /// </summary>
  [LoggerMessage(
    EventId = 500_201,
    Level = LogLevel.Information,
    Message = "Application pipeline configuration completed — CORS, rate limiting, security headers, Swagger all wired.")]
  public static partial void LogPipelineConfigurationCompleted(this ILogger logger);

  #endregion

  #region Health Checks and Infrastructure (500_3xx)

  /// <summary>
  /// Logs that health check endpoints have been registered.
  /// </summary>
  [LoggerMessage(
    EventId = 500_300,
    Level = LogLevel.Information,
    Message = "Health check endpoints registered at '{HealthPath}'.")]
  public static partial void LogHealthChecksRegistered(this ILogger logger, string healthPath);

  /// <summary>
  /// Logs whether health endpoint telemetry suppression is active for this process.
  /// </summary>
  [LoggerMessage(
    EventId = 500_302,
    Level = LogLevel.Information,
    Message = "Health telemetry suppression enabled: {Enabled}. Override with OTEL_SUPPRESS_HEALTH_TELEMETRY.")]
  public static partial void LogHealthTelemetrySuppression(this ILogger logger, bool enabled);

  #endregion
}

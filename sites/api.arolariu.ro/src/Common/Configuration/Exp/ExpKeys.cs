namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Linq;

using arolariu.Backend.Common.Options;

/// <summary>
/// The one table that maps an exp key to an <see cref="AzureOptions"/> property, and the operations built on it.
/// </summary>
/// <remarks>
/// Nine keys are run-time values: a change reaches the running API within one refresh, with no restart. Only the
/// telemetry endpoint is build-time, because the OpenTelemetry exporter is wired once at startup.
/// </remarks>
internal static class ExpKeys
{
  private sealed record Mapping(string Key, string Property, Func<ApplicationOptions, string> Read, Action<ApplicationOptions, string> Write);

  private const string TelemetryKey = "Endpoints:Observability:Telemetry";

  private static readonly Mapping[] Table =
  [
    new("Auth:JWT:Secret", nameof(ApplicationOptions.JwtSecret), o => o.JwtSecret, (o, v) => o.JwtSecret = v),
    new("Auth:JWT:Issuer", nameof(ApplicationOptions.JwtIssuer), o => o.JwtIssuer, (o, v) => o.JwtIssuer = v),
    new("Auth:JWT:Audience", nameof(ApplicationOptions.JwtAudience), o => o.JwtAudience, (o, v) => o.JwtAudience = v),
    new("Identity:Tenant:Id", nameof(ApplicationOptions.TenantId), o => o.TenantId, (o, v) => o.TenantId = v),
    new("Endpoints:Database:SQL", nameof(ApplicationOptions.SqlConnectionString), o => o.SqlConnectionString, (o, v) => o.SqlConnectionString = v),
    new("Endpoints:Database:NoSQL", nameof(ApplicationOptions.NoSqlConnectionString), o => o.NoSqlConnectionString, (o, v) => o.NoSqlConnectionString = v),
    new("Endpoints:Storage:Blob", nameof(ApplicationOptions.StorageAccountEndpoint), o => o.StorageAccountEndpoint, (o, v) => o.StorageAccountEndpoint = v),
    new("Endpoints:AI:OCR", nameof(ApplicationOptions.CognitiveServicesEndpoint), o => o.CognitiveServicesEndpoint, (o, v) => o.CognitiveServicesEndpoint = v),
    new("Endpoints:AI:OCR:Key", nameof(ApplicationOptions.CognitiveServicesKey), o => o.CognitiveServicesKey, (o, v) => o.CognitiveServicesKey = v),
    new(TelemetryKey, nameof(ApplicationOptions.ApplicationInsightsEndpoint), o => o.ApplicationInsightsEndpoint, (o, v) => o.ApplicationInsightsEndpoint = v),
  ];

  /// <summary>Gets the keys served by <c>GET /api/v1/run-time?for=api</c>, which a running API applies live.</summary>
  internal static IReadOnlyList<string> RunTime { get; } = [.. Table.Select(mapping => mapping.Key).Where(key => key != TelemetryKey)];

  /// <summary>Gets the keys served by <c>GET /api/v1/build-time?for=api</c>, which take effect only on restart.</summary>
  internal static IReadOnlyList<string> BuildTime { get; } = [TelemetryKey];

  /// <summary>Names the keys whose supplied value differs from what <paramref name="current"/> holds; never the values.</summary>
  /// <param name="current">The options the API is running with.</param>
  /// <param name="values">Values freshly read from exp.</param>
  /// <returns>The key names that changed; a key absent from <paramref name="values"/> is not a change.</returns>
  internal static IReadOnlyList<string> Diff(ApplicationOptions current, IReadOnlyDictionary<string, string> values)
  {
    ArgumentNullException.ThrowIfNull(current);
    ArgumentNullException.ThrowIfNull(values);

    var changed = new List<string>();
    foreach (var mapping in Table)
    {
      if (values.TryGetValue(mapping.Key, out var value) && !string.Equals(mapping.Read(current), value, StringComparison.Ordinal))
      {
        changed.Add(mapping.Key);
      }
    }

    return changed;
  }

  /// <summary>Builds a detached copy of <paramref name="source"/> so a refresh never mutates the instance consumers hold.</summary>
  /// <param name="source">The options to copy.</param>
  /// <returns>A new instance with every mapped property copied.</returns>
  internal static AzureOptions Clone(AzureOptions source)
  {
    ArgumentNullException.ThrowIfNull(source);

    var copy = new AzureOptions();
    foreach (var mapping in Table)
    {
      mapping.Write(copy, mapping.Read(source));
    }

    return copy;
  }

  /// <summary>Copies the supplied values onto <paramref name="options"/>, leaving every other property as it was.</summary>
  /// <param name="options">The options instance to update.</param>
  /// <param name="values">Values freshly read from exp.</param>
  internal static void Apply(AzureOptions options, IReadOnlyDictionary<string, string> values)
  {
    ArgumentNullException.ThrowIfNull(options);
    ArgumentNullException.ThrowIfNull(values);

    foreach (var mapping in Table)
    {
      if (values.TryGetValue(mapping.Key, out var value))
      {
        mapping.Write(options, value);
      }
    }
  }

  /// <summary>
  /// Builds the <c>AzureOptions:*</c> configuration entries for startup binding; a key exp did not supply becomes the
  /// empty string the options declare (an explicit null would bind as null, not as the default).
  /// </summary>
  /// <param name="values">The merged run-time and build-time values read at startup.</param>
  /// <returns>One entry per option property.</returns>
  internal static Dictionary<string, string?> ToConfigurationEntries(IReadOnlyDictionary<string, string> values)
  {
    ArgumentNullException.ThrowIfNull(values);

    var entries = new Dictionary<string, string?>(Table.Length, StringComparer.Ordinal);
    foreach (var mapping in Table)
    {
      entries[$"AzureOptions:{mapping.Property}"] = values.GetValueOrDefault(mapping.Key, string.Empty);
    }

    return entries;
  }
}

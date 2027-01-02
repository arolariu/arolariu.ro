namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text;

/// <summary>
/// The name, version, and instance the API announces to exp on every request.
/// </summary>
/// <remarks>
/// The values are self-asserted attribution for exp's logs, metrics, health, and admin page. They are never
/// credentials, and exp never authorizes on them; the bearer token (or local trust) decides who may read.
/// </remarks>
/// <param name="Name">The client name, for example <c>api</c>.</param>
/// <param name="Version">The build or version label of the running binary.</param>
/// <param name="Instance">A label that distinguishes this process from other copies of the same client.</param>
internal sealed record ExpClientIdentity(string Name, string Version, string Instance)
{
  /// <summary>The longest value exp accepts for a version or instance label.</summary>
  private const int MaxValueLength = 64;

  /// <summary>Builds the identity of the running API process.</summary>
  /// <returns>The <c>api</c> identity with the assembly version and a host-and-process instance label.</returns>
  internal static ExpClientIdentity ForApi()
  {
    var assembly = Assembly.GetEntryAssembly() ?? typeof(ExpClientIdentity).Assembly;
    var version = assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
      ?? assembly.GetName().Version?.ToString()
      ?? "unknown";

    return new ExpClientIdentity("api", Sanitize(version), Sanitize($"{Environment.MachineName}-{Environment.ProcessId}"));
  }

  /// <summary>Writes the three identity headers and a <c>name/version</c> User-Agent onto a request, replacing any already present.</summary>
  /// <param name="headers">The headers of the outgoing request.</param>
  internal void ApplyTo(HttpRequestHeaders headers)
  {
    ArgumentNullException.ThrowIfNull(headers);

    Set(headers, "X-Exp-Client", Name);
    Set(headers, "X-Exp-Version", Version);
    Set(headers, "X-Exp-Instance", Instance);
    Set(headers, "User-Agent", $"{Sanitize(Name)}/{Sanitize(Version)}");
  }

  private static void Set(HttpRequestHeaders headers, string name, string value)
  {
    headers.Remove(name);
    headers.TryAddWithoutValidation(name, Sanitize(value));
  }

  /// <summary>Keeps printable ASCII only and bounds the length, so a value can never break a header line.</summary>
  private static string Sanitize(string? raw)
  {
    var builder = new StringBuilder(Math.Min(raw?.Length ?? 0, MaxValueLength));
    foreach (var character in raw ?? string.Empty)
    {
      if (character is >= ' ' and <= '~' && builder.Length < MaxValueLength)
      {
        builder.Append(character);
      }
    }

    var sanitized = builder.ToString().Trim();
    return sanitized.Length == 0 ? "unknown" : sanitized;
  }
}

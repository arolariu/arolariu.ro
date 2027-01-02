namespace LocalDevelopment.Identity.Configuration;

using System.Net.Http.Headers;
using System.Reflection;
using System.Text;

/// <summary>
/// The name, version, and instance the local identity service announces to exp.
/// </summary>
/// <remarks>
/// Attribution only: exp records these in its logs, health, and admin page and never authorizes on them.
/// </remarks>
/// <param name="Name">The client name.</param>
/// <param name="Version">The build or version label of the running binary.</param>
/// <param name="Instance">A label that distinguishes this process from other copies of the same client.</param>
internal sealed record ExpClientIdentity(string Name, string Version, string Instance)
{
  private const int MaxValueLength = 64;

  /// <summary>Builds the identity of the running local identity service.</summary>
  /// <returns>The <c>local-identities</c> identity with the assembly version and a host-and-process instance label.</returns>
  internal static ExpClientIdentity ForLocalIdentities()
  {
    Assembly assembly = typeof(ExpClientIdentity).Assembly;
    string version = assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
      ?? assembly.GetName().Version?.ToString()
      ?? "unknown";

    return new ExpClientIdentity("local-identities", Sanitize(version), Sanitize($"{Environment.MachineName}-{Environment.ProcessId}"));
  }

  /// <summary>Writes the identity headers, the user agent, and a fresh request id onto a request.</summary>
  /// <param name="headers">The headers of the outgoing request.</param>
  internal void ApplyTo(HttpRequestHeaders headers)
  {
    ArgumentNullException.ThrowIfNull(headers);

    Set(headers, "X-Exp-Client", Name);
    Set(headers, "X-Exp-Version", Version);
    Set(headers, "X-Exp-Instance", Instance);
    Set(headers, "X-Request-Id", Guid.NewGuid().ToString("N"));
    Set(headers, "User-Agent", $"{Name}/{Version}");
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
    foreach (char character in raw ?? string.Empty)
    {
      if (character is >= ' ' and <= '~' && builder.Length < MaxValueLength)
      {
        builder.Append(character);
      }
    }

    string sanitized = builder.ToString().Trim();
    return sanitized.Length == 0 ? "unknown" : sanitized;
  }
}

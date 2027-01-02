namespace LocalDevelopment.Identity.Configuration;

using System.Text.Json;

/// <summary>
/// Configuration required to issue local development persona tokens.
/// </summary>
internal sealed record LocalIdentityOptions(
  string Issuer,
  string Audience,
  string Secret,
  string SwaggerOrigin)
{
  private static readonly ExpClientIdentity Identity = ExpClientIdentity.ForLocalIdentities();
  internal static void RequireLoopbackBinding(string? urls)
  {
    if (string.IsNullOrWhiteSpace(urls))
    {
      throw new InvalidOperationException(
        "Local development identity service requires an explicit loopback binding.");
    }
    foreach (string value in urls.Split(';', StringSplitOptions.RemoveEmptyEntries))
    {
      if (!Uri.TryCreate(value, UriKind.Absolute, out Uri? uri)
          || uri is null
          || !uri.IsLoopback)
      {
        throw new InvalidOperationException(
          "Local development identity service must bind to loopback.");
      }
    }
  }

  internal static async Task<LocalIdentityOptions> LoadAsync(
    HttpClient exp,
    string swaggerOrigin,
    CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(exp);
    ArgumentException.ThrowIfNullOrWhiteSpace(swaggerOrigin);

    return new LocalIdentityOptions(
      await ReadRequiredAsync(exp, "Auth:JWT:Issuer", cancellationToken).ConfigureAwait(false),
      await ReadRequiredAsync(exp, "Auth:JWT:Audience", cancellationToken).ConfigureAwait(false),
      await ReadRequiredAsync(exp, "Auth:JWT:Secret", cancellationToken).ConfigureAwait(false),
      swaggerOrigin);
  }

  private static async Task<string> ReadRequiredAsync(
    HttpClient exp,
    string key,
    CancellationToken cancellationToken)
  {
    using var request = new HttpRequestMessage(
      HttpMethod.Get,
      $"/api/v1/config?name={Uri.EscapeDataString(key)}");
    request.Headers.Add("X-Exp-Target", "api");
    Identity.ApplyTo(request.Headers);

    using HttpResponseMessage response = await exp
      .SendAsync(request, cancellationToken)
      .ConfigureAwait(false);
    if (!response.IsSuccessStatusCode)
    {
      throw new InvalidOperationException(
        $"exp could not provide local identity configuration key '{key}' (HTTP {(int)response.StatusCode}).");
    }

    await using Stream body = await response.Content
      .ReadAsStreamAsync(cancellationToken)
      .ConfigureAwait(false);
    using JsonDocument document = await JsonDocument
      .ParseAsync(body, cancellationToken: cancellationToken)
      .ConfigureAwait(false);
    if (!document.RootElement.TryGetProperty("value", out JsonElement value)
        || value.ValueKind != JsonValueKind.String
        || string.IsNullOrWhiteSpace(value.GetString()))
    {
      throw new InvalidOperationException(
        $"Local identity configuration key '{key}' is required.");
    }

    return value.GetString()!;
  }
}

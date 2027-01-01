namespace AppHost.LocalDevelopment.Reset;

using System.Text.Json;

/// <summary>Clears the local development configuration label through the emulator's anonymous REST API.</summary>
internal static class LocalDataResetConfiguration
{
  /// <summary>The only label this reset may delete; exp seeds and reads this label locally.</summary>
  internal const string Label = "DEVELOPMENT";

  private const string ApiVersion = "2023-11-01";

  internal static async Task ClearAsync(HttpClient client, CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(client);
    // Collect first: deleting while paging would shift the continuation.
    List<string> keys = [];
    // Key names only: the values can be secrets and are never needed to delete a key.
    string? next = $"/kv?label={Label}&$select=key&api-version={ApiVersion}";
    while (next is not null)
    {
      using HttpResponseMessage page = await client.GetAsync(new Uri(next, UriKind.Relative), cancellationToken)
        .ConfigureAwait(false);
      page.EnsureSuccessStatusCode();
      await using Stream body = await page.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false);
      using JsonDocument document = await JsonDocument.ParseAsync(body, cancellationToken: cancellationToken).ConfigureAwait(false);
      if (document.RootElement.TryGetProperty("items", out JsonElement items))
      {
        keys.AddRange(items.EnumerateArray().Select(item => item.GetProperty("key").GetString()!));
      }
      // Only the path is followed so a continuation can never redirect the reset to another host.
      next = document.RootElement.TryGetProperty("@nextLink", out JsonElement link) && link.GetString() is string target
        ? (Uri.TryCreate(target, UriKind.Absolute, out Uri? absolute) && absolute.Scheme is "http" or "https"
          ? absolute.PathAndQuery : target)
        : null;
    }

    foreach (string key in keys)
    {
      using HttpResponseMessage deleted = await client.DeleteAsync(
        new Uri($"/kv/{Uri.EscapeDataString(key)}?label={Label}&api-version={ApiVersion}", UriKind.Relative), cancellationToken)
        .ConfigureAwait(false);
      if (deleted.StatusCode != System.Net.HttpStatusCode.NotFound) { deleted.EnsureSuccessStatusCode(); }
    }
  }
}

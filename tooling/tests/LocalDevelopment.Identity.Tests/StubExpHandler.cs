namespace LocalDevelopment.Identity.Tests;

using System.Net;
using System.Text;

/// <summary>Stands in for the exp configuration service, the only external boundary Identity reads at startup.</summary>
internal sealed class StubExpHandler(IReadOnlyDictionary<string, string?> values) : HttpMessageHandler
{
  internal static readonly IReadOnlyDictionary<string, string?> ValidJwtValues = new Dictionary<string, string?>
  {
    ["Auth:JWT:Issuer"] = "issuer",
    ["Auth:JWT:Audience"] = "audience",
    ["Auth:JWT:Secret"] = "local-test-secret-at-least-thirty-two-bytes",
  };

  /// <summary>Every request received, in order.</summary>
  internal List<HttpRequestMessage> Requests { get; } = [];

  protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
  {
    Requests.Add(request);
    string? name = System.Web.HttpUtility.ParseQueryString(request.RequestUri?.Query ?? string.Empty)["name"];
    if (request.RequestUri?.AbsolutePath != "/api/v1/config" || name is null || !values.TryGetValue(name, out string? value))
    {
      return Task.FromResult(new HttpResponseMessage(HttpStatusCode.InternalServerError));
    }

    string json = value is null
      ? $$"""{"name":"{{name}}"}"""
      : $$"""{"name":"{{name}}","value":"{{value}}"}""";
    return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
    {
      Content = new StringContent(json, Encoding.UTF8, "application/json"),
    });
  }
}

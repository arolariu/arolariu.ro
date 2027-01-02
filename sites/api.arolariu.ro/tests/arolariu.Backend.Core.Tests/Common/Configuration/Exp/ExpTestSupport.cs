namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

/// <summary>Reads the wire-contract fixtures that the exp, API, and website test suites share.</summary>
internal static class ExpFixtures
{
  /// <summary>Returns the raw JSON of <c>docs/configuration/fixtures/{name}.json</c>, found by walking up from the test binaries.</summary>
  internal static string Read(string name)
  {
    var directory = new DirectoryInfo(AppContext.BaseDirectory);
    while (directory is not null)
    {
      var candidate = Path.Combine(directory.FullName, "docs", "configuration", "fixtures", $"{name}.json");
      if (File.Exists(candidate))
      {
        return File.ReadAllText(candidate);
      }

      directory = directory.Parent;
    }

    throw new FileNotFoundException($"Fixture '{name}' was not found above {AppContext.BaseDirectory}.");
  }
}

/// <summary>One request as the stub handler saw it, copied before the message is disposed.</summary>
internal sealed record SeenRequest(Uri? Uri, IReadOnlyDictionary<string, string> Headers);

/// <summary>An <see cref="HttpMessageHandler"/> that answers from a delegate and records what it was asked.</summary>
internal sealed class StubExpHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
{
  internal List<SeenRequest> Requests { get; } = [];

  /// <summary>Builds a handler that always answers with the given status and JSON body.</summary>
  internal static StubExpHandler Responding(HttpStatusCode status, string body) =>
    new(_ => new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") });

  protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
  {
    Requests.Add(new SeenRequest(
      request.RequestUri,
      request.Headers.ToDictionary(pair => pair.Key, pair => string.Join(",", pair.Value), StringComparer.OrdinalIgnoreCase)));

    return Task.FromResult(respond(request));
  }
}

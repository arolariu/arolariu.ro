namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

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

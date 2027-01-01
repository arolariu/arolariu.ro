namespace AppHost.Tests.LocalDevelopment.Reset;

using System.Net;
using System.Text;
using global::AppHost.LocalDevelopment.Reset;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the reset clears only the local configuration label through the emulator's REST API.</summary>
[TestClass]
public sealed class LocalDataResetConfigurationTests
{
  private const string Json = "application/json";

  /// <summary>Every key under the development label is deleted, including keys that need escaping.</summary>
  [TestMethod]
  public async Task ClearAsync_StoredKeys_DeletesEachKeyUnderTheDevelopmentLabel()
  {
    var handler = new RecordingHandler(request => request.Method == HttpMethod.Get
      ? Respond(HttpStatusCode.OK, """{"items":[{"key":"Site:Name"},{"key":"Endpoints:Database:SQL"}]}""")
      : Respond(HttpStatusCode.OK, "{}"));
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    CollectionAssert.AreEqual(new[]
    {
      "DELETE /kv/Site%3AName?label=DEVELOPMENT&api-version=2023-11-01",
      "DELETE /kv/Endpoints%3ADatabase%3ASQL?label=DEVELOPMENT&api-version=2023-11-01",
    }, handler.Requests.Where(request => request.StartsWith("DELETE", StringComparison.Ordinal)).ToArray());
    Assert.IsTrue(handler.Requests.All(request => request.Contains("label=DEVELOPMENT", StringComparison.Ordinal)));
  }

  /// <summary>Listing asks for key names only, so secret values never cross the wire just to be deleted.</summary>
  [TestMethod]
  public async Task ClearAsync_Listing_RequestsKeyNamesOnly()
  {
    var handler = new RecordingHandler(_ => Respond(HttpStatusCode.OK, """{"items":[]}"""));
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    Assert.HasCount(1, handler.Requests);
    Assert.AreEqual("GET /kv?label=DEVELOPMENT&$select=key&api-version=2023-11-01", handler.Requests[0]);
  }

  /// <summary>A listing that spans several pages, continued by a relative link without a leading slash, cannot leave later pages behind.</summary>
  [TestMethod]
  public async Task ClearAsync_PagedListing_DeletesEveryPage()
  {
    var handler = new RecordingHandler(request =>
    {
      if (request.Method != HttpMethod.Get) { return Respond(HttpStatusCode.OK, "{}"); }
      return request.RequestUri!.Query.Contains("after=page2", StringComparison.Ordinal)
        ? Respond(HttpStatusCode.OK, """{"items":[{"key":"B"}]}""")
        : Respond(HttpStatusCode.OK, """{"items":[{"key":"A"}],"@nextLink":"kv?label=DEVELOPMENT&after=page2&api-version=2023-11-01"}""");
    });
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    CollectionAssert.AreEquivalent(new[] { "A", "B" }, handler.DeletedKeys.ToArray());
  }

  /// <summary>An absolute continuation naming another host is followed by path only, so the reset can never leave the emulator.</summary>
  [TestMethod]
  public async Task ClearAsync_ForeignHostNextLink_IsFollowedOnTheEmulatorHostOnly()
  {
    var handler = new RecordingHandler(request =>
    {
      if (request.Method != HttpMethod.Get) { return Respond(HttpStatusCode.OK, "{}"); }
      return request.RequestUri!.Query.Contains("after=page2", StringComparison.Ordinal)
        ? Respond(HttpStatusCode.OK, """{"items":[{"key":"B"}]}""")
        : Respond(HttpStatusCode.OK,
          """{"items":[{"key":"A"}],"@nextLink":"https://evil.example/kv?label=DEVELOPMENT&after=page2&api-version=2023-11-01"}""");
    });
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    CollectionAssert.AreEquivalent(new[] { "A", "B" }, handler.DeletedKeys.ToArray());
    Assert.IsTrue(handler.Hosts.All(host => host == "127.0.0.1:8483"));
  }

  /// <summary>A root-relative continuation ("/kv?...") is followed on the emulator's own host.</summary>
  [TestMethod]
  public async Task ClearAsync_RelativeNextLink_DeletesEveryPage()
  {
    var handler = new RecordingHandler(request =>
    {
      if (request.Method != HttpMethod.Get) { return Respond(HttpStatusCode.OK, "{}"); }
      return request.RequestUri!.Query.Contains("after=page2", StringComparison.Ordinal)
        ? Respond(HttpStatusCode.OK, """{"items":[{"key":"B"}]}""")
        : Respond(HttpStatusCode.OK, """{"items":[{"key":"A"}],"@nextLink":"/kv?label=DEVELOPMENT&after=page2&api-version=2023-11-01"}""");
    });
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    CollectionAssert.AreEquivalent(new[] { "A", "B" }, handler.DeletedKeys.ToArray());
  }

  /// <summary>An empty store is already clear and must not issue deletions.</summary>
  [TestMethod]
  public async Task ClearAsync_EmptyStore_DeletesNothing()
  {
    var handler = new RecordingHandler(_ => Respond(HttpStatusCode.OK, """{"items":[]}"""));
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    Assert.HasCount(0, handler.DeletedKeys);
  }

  /// <summary>A key removed concurrently is already gone, so the clear still succeeds.</summary>
  [TestMethod]
  public async Task ClearAsync_KeyAlreadyDeleted_Succeeds()
  {
    var handler = new RecordingHandler(request => request.Method == HttpMethod.Get
      ? Respond(HttpStatusCode.OK, """{"items":[{"key":"A"}]}""")
      : Respond(HttpStatusCode.NotFound, "{}"));
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None);

    CollectionAssert.AreEqual(new[] { "A" }, handler.DeletedKeys.ToArray());
  }

  /// <summary>A refused deletion is a failed reset rather than silently surviving configuration.</summary>
  [TestMethod]
  [DataRow("GET")]
  [DataRow("DELETE")]
  public async Task ClearAsync_StoreRejectsRequest_Throws(string failingMethod)
  {
    var handler = new RecordingHandler(request => request.Method.Method == failingMethod
      ? Respond(HttpStatusCode.ServiceUnavailable, "{}")
      : Respond(HttpStatusCode.OK, """{"items":[{"key":"A"}]}"""));
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    HttpRequestException failure = await Assert.ThrowsExactlyAsync<HttpRequestException>(() =>
      LocalDataResetConfiguration.ClearAsync(client, CancellationToken.None));

    Assert.AreEqual(HttpStatusCode.ServiceUnavailable, failure.StatusCode);
  }

  /// <summary>Cancelling mid-clear stops the listing and the deletions, so a cancelled reset never keeps hitting the store.</summary>
  [TestMethod]
  [DataRow("GET")]
  [DataRow("DELETE")]
  public async Task ClearAsync_CancelledAfterTheFirstRequestOfAKind_IssuesNoFurtherRequests(string cancelAfter)
  {
    using var cancellation = new CancellationTokenSource();
    var handler = new RecordingHandler(request =>
    {
      if (request.Method.Method == cancelAfter) { cancellation.Cancel(); }
      if (request.Method != HttpMethod.Get) { return Respond(HttpStatusCode.OK, "{}"); }
      return request.RequestUri!.Query.Contains("after=page2", StringComparison.Ordinal)
        ? Respond(HttpStatusCode.OK, """{"items":[{"key":"C"}]}""")
        : Respond(HttpStatusCode.OK,
          """{"items":[{"key":"A"},{"key":"B"}],"@nextLink":"/kv?label=DEVELOPMENT&after=page2&api-version=2023-11-01"}""");
    });
    using var client = new HttpClient(handler) { BaseAddress = new Uri("http://127.0.0.1:8483/") };

    await Assert.ThrowsAsync<OperationCanceledException>(() =>
      LocalDataResetConfiguration.ClearAsync(client, cancellation.Token));

    // Cancelled during the first listing request: no second page. Cancelled during the first deletion: no second deletion.
    Assert.HasCount(cancelAfter == "GET" ? 1 : 3, handler.Requests);
  }

  private static HttpResponseMessage Respond(HttpStatusCode status, string body) =>
    new(status) { Content = new StringContent(body, Encoding.UTF8, Json) };

  private sealed class RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
  {
    internal List<string> Requests { get; } = [];

    internal List<string> DeletedKeys { get; } = [];

    internal List<string> Hosts { get; } = [];

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
      // A real network stack refuses to start a request whose token is already cancelled.
      cancellationToken.ThrowIfCancellationRequested();
      Requests.Add($"{request.Method} {request.RequestUri!.PathAndQuery}");
      Hosts.Add(request.RequestUri.Authority);
      if (request.Method == HttpMethod.Delete)
      {
        DeletedKeys.Add(Uri.UnescapeDataString(request.RequestUri.AbsolutePath["/kv/".Length..]));
      }
      return Task.FromResult(respond(request));
    }
  }
}

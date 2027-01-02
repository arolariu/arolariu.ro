namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;

using global::Azure.Identity;

using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the typed exp client turns every wire outcome into an <see cref="ExpReadOutcome"/>.</summary>
[TestClass]
public sealed class ExpConfigClientTests
{
  private static readonly Uri BaseUri = new("http://exp");
  private static readonly ExpClientIdentity Identity = new("api", "1.2.3", "host-1");

  /// <summary>The run-time fixture parses into the nine run-time keys and the document's refresh interval.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_FixtureResponse_ReturnsOkWithNineKeys()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, ExpFixtures.Read("run-time.api"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Ok, document.Outcome);
    Assert.AreEqual(9, document.Config.Count);
    Assert.AreEqual("api-secret", document.Config["Auth:JWT:Secret"]);
    Assert.AreEqual(300, document.RefreshIntervalSeconds);
    Assert.AreEqual("/api/v1/run-time?for=api&label=PRODUCTION", handler.Requests[0].Uri?.PathAndQuery);
  }

  /// <summary>The build-time fixture carries only the telemetry key.</summary>
  [TestMethod]
  public async Task GetBuildTimeAsync_FixtureResponse_ReturnsTelemetryKey()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, ExpFixtures.Read("build-time.api"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetBuildTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Ok, document.Outcome);
    Assert.AreEqual(1, document.Config.Count);
    Assert.AreEqual("https://telemetry.invalid", document.Config["Endpoints:Observability:Telemetry"]);
    Assert.AreEqual("/api/v1/build-time?for=api&label=PRODUCTION", handler.Requests[0].Uri?.PathAndQuery);
  }

  /// <summary>exp answers 500 with the missing key names when the store lacks required keys.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_MissingKeys500_ReturnsMissingKeysWithNames()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.InternalServerError, ExpFixtures.Read("error-missing-keys"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.MissingKeys, document.Outcome);
    Assert.AreEqual(9, document.MissingKeys.Count);
    CollectionAssert.Contains(document.MissingKeys.ToList(), "Auth:JWT:Secret");
    Assert.AreEqual(0, document.Config.Count);
  }

  /// <summary>An unauthorized caller is reported as such so it is not retried.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_401_ReturnsUnauthorized()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.Unauthorized, ExpFixtures.Read("error-unauthorized"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unauthorized, document.Outcome);
  }

  /// <summary>A 404 means the address is wrong, not that exp is down.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_404_ReturnsNotFound()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.NotFound, "{}");
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.NotFound, document.Outcome);
  }

  /// <summary>Any other 4xx means exp rejected the request itself, which retrying cannot fix.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_400_ReturnsRejected()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.BadRequest, """{"error":"bad"}""");
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Rejected, document.Outcome);
  }

  /// <summary>A server error without the missing-keys shape is a transient outage.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_ServerError503_ReturnsUnavailable()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.ServiceUnavailable, string.Empty);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
  }

  /// <summary>A 200 whose body is not a document is treated as an outage, never as an empty configuration.</summary>
  /// <param name="body">The response body exp sent.</param>
  [TestMethod]
  [DataRow("not-json")]
  [DataRow("{}")]
  [DataRow("""{"config":["a"]}""")]
  public async Task GetRunTimeAsync_MalformedBody_ReturnsUnavailable(string body)
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
    Assert.AreEqual(0, document.Config.Count);
  }

  /// <summary>A refused connection is an outage, not an exception for the caller to handle.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_ConnectionRefused_ReturnsUnavailable()
  {
    using var handler = new StubExpHandler(_ => throw new HttpRequestException("refused"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
  }

  /// <summary>A token that cannot be acquired (for example a managed identity that is not ready yet) is an outage, not a crash.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_CredentialUnavailable_ReturnsUnavailable()
  {
    using var handler = new StubExpHandler(_ => throw new CredentialUnavailableException("managed identity not ready"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
  }

  /// <summary>A caller that cancels gets the cancellation, not a fake outage.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_CallerCancelled_Throws()
  {
    using var handler = new StubExpHandler(_ => throw new OperationCanceledException());
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);
    using var cancelled = new CancellationTokenSource();
    await cancelled.CancelAsync().ConfigureAwait(false);

    await Assert.ThrowsAsync<OperationCanceledException>(
      () => client.GetRunTimeAsync("PRODUCTION", cancelled.Token)).ConfigureAwait(false);
  }

  /// <summary>Every request names the client, its target, and a correlation id.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_SendsIdentityTargetAndRequestIdHeaders()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, ExpFixtures.Read("run-time.api"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    var headers = handler.Requests[0].Headers;
    Assert.AreEqual("api", headers["X-Exp-Client"]);
    Assert.AreEqual("1.2.3", headers["X-Exp-Version"]);
    Assert.AreEqual("host-1", headers["X-Exp-Instance"]);
    Assert.AreEqual("api", headers["X-Exp-Target"]);
    Assert.IsFalse(string.IsNullOrWhiteSpace(headers["X-Request-Id"]));
  }

  /// <summary>The readiness ping is true only for a 2xx answer.</summary>
  /// <param name="status">The status exp answered with.</param>
  /// <param name="expected">Whether exp counts as reachable.</param>
  [TestMethod]
  [DataRow(HttpStatusCode.OK, true)]
  [DataRow(HttpStatusCode.ServiceUnavailable, false)]
  public async Task PingAsync_Status_MapsToReachability(HttpStatusCode status, bool expected)
  {
    using var handler = StubExpHandler.Responding(status, "{}");
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var alive = await client.PingAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(expected, alive);
    Assert.AreEqual("/api/ready", handler.Requests[0].Uri?.AbsolutePath);
  }

  /// <summary>A transport failure during the ping is unreachable, not an exception.</summary>
  [TestMethod]
  public async Task PingAsync_ConnectionRefused_ReturnsFalse()
  {
    using var handler = new StubExpHandler(_ => throw new HttpRequestException("refused"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var alive = await client.PingAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.IsFalse(alive);
  }
}

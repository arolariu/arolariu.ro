namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Diagnostics;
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

  /// <summary>A document is valid only when every required key is present with a real value; a blank one must not replace a working value.</summary>
  /// <param name="original">The fixture text to change.</param>
  /// <param name="replacement">What to put in its place.</param>
  /// <param name="expectedKey">The key the outcome must name.</param>
  [TestMethod]
  [DataRow("\"Auth:JWT:Secret\": \"api-secret\"", "\"Auth:JWT:Secret\": \"\"", "Auth:JWT:Secret")]
  [DataRow("\"Auth:JWT:Secret\": \"api-secret\"", "\"Auth:JWT:Secret\": \"   \"", "Auth:JWT:Secret")]
  [DataRow("\"Auth:JWT:Secret\": \"api-secret\"", "\"Auth:JWT:Secret\": null", "Auth:JWT:Secret")]
  [DataRow("\"Endpoints:AI:OCR:Key\": \"ocr-key\"", "\"Endpoints:AI:OCR:Key\": \"\"", "Endpoints:AI:OCR:Key")]
  public async Task GetRunTimeAsync_BlankRequiredValue_ReturnsMissingKeysNamingIt(string original, string replacement, string expectedKey)
  {
    var body = ExpFixtures.Read("run-time.api").Replace(original, replacement, StringComparison.Ordinal);
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.MissingKeys, document.Outcome);
    Assert.HasCount(1, document.MissingKeys);
    Assert.AreEqual(expectedKey, document.MissingKeys[0]);
    Assert.AreEqual(0, document.Config.Count);
  }

  /// <summary>An empty <c>config</c> object is a failure naming every required key, never an empty configuration.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_EmptyConfig_ReturnsMissingKeysForEveryRequiredKey()
  {
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, """{"target":"api","config":{}}""");
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.MissingKeys, document.Outcome);
    Assert.AreEqual(9, document.MissingKeys.Count);
  }

  /// <summary>The telemetry endpoint must be present, but a blank value is a legitimate way to run without an exporter.</summary>
  [TestMethod]
  public async Task GetBuildTimeAsync_BlankTelemetryKey_IsAccepted()
  {
    var body = ExpFixtures.Read("build-time.api").Replace("https://telemetry.invalid", string.Empty, StringComparison.Ordinal);
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetBuildTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Ok, document.Outcome);
    Assert.AreEqual(string.Empty, document.Config["Endpoints:Observability:Telemetry"]);
  }

  /// <summary>A telemetry key that exp did not supply at all is still reported as missing.</summary>
  [TestMethod]
  public async Task GetBuildTimeAsync_NullTelemetryKey_ReturnsMissingKeys()
  {
    var body = ExpFixtures.Read("build-time.api").Replace("\"https://telemetry.invalid\"", "null", StringComparison.Ordinal);
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetBuildTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.MissingKeys, document.Outcome);
    Assert.HasCount(1, document.MissingKeys);
    Assert.AreEqual("Endpoints:Observability:Telemetry", document.MissingKeys[0]);
  }

  /// <summary>A value that is not a JSON string, or a document meant for another target, is malformed rather than coerced.</summary>
  /// <param name="original">The fixture text to change.</param>
  /// <param name="replacement">What to put in its place.</param>
  [TestMethod]
  [DataRow("\"Endpoints:AI:OCR:Key\": \"ocr-key\"", "\"Endpoints:AI:OCR:Key\": 5")]
  [DataRow("\"Endpoints:AI:OCR:Key\": \"ocr-key\"", "\"Endpoints:AI:OCR:Key\": true")]
  [DataRow("\"target\": \"api\"", "\"target\": \"website\"")]
  public async Task GetRunTimeAsync_NonStringValueOrWrongTarget_ReturnsUnavailable(string original, string replacement)
  {
    var body = ExpFixtures.Read("run-time.api").Replace(original, replacement, StringComparison.Ordinal);
    using var handler = StubExpHandler.Responding(HttpStatusCode.OK, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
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

  /// <summary>A request timeout or throttle is transient, so it is an outage rather than a rejection.</summary>
  /// <param name="status">The 4xx status exp answered with.</param>
  [TestMethod]
  [DataRow(HttpStatusCode.RequestTimeout)]
  [DataRow(HttpStatusCode.TooManyRequests)]
  public async Task GetRunTimeAsync_TransientClientStatus_ReturnsUnavailable(HttpStatusCode status)
  {
    using var handler = StubExpHandler.Responding(status, string.Empty);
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

  /// <summary>The detail, the log, and the startup error name the kind of transport failure, never its text, which carries the peer address.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_ConnectionRefused_DetailNamesTheErrorKindButNotTheMessage()
  {
    using var handler = new StubExpHandler(_ =>
      throw new HttpRequestException(HttpRequestError.ConnectionError, "connect to https://svc:pw@secret-host.invalid:4433/x refused"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var logger = new ListLogger<ExpConfigClient>();
    var client = new ExpConfigClient(http, Identity, logger);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, document.Outcome);
    Assert.IsNotNull(document.Detail);
    Assert.Contains("ConnectionError", document.Detail, StringComparison.Ordinal);
    Assert.DoesNotContain("secret-host", document.Detail, StringComparison.Ordinal);
    Assert.IsFalse(logger.Messages.Any(message => message.Contains("secret-host", StringComparison.Ordinal)));
    Assert.IsTrue(logger.Messages.Any(message => message.Contains("ConnectionError", StringComparison.Ordinal)));
  }

  /// <summary>A value that is not a string is reported with its key only when the key is a plain name, so a response cannot inject text into a message.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_NonStringValue_NamesOnlyAPlainKey()
  {
    using var hostile = StubExpHandler.Responding(HttpStatusCode.OK, """{"target":"api","config":{"evil\r\nforged=1":5}}""");
    using var hostileHttp = new HttpClient(hostile, disposeHandler: false) { BaseAddress = BaseUri };
    var hostileDocument = await new ExpConfigClient(hostileHttp, Identity, NullLogger<ExpConfigClient>.Instance)
      .GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    using var plain = StubExpHandler.Responding(HttpStatusCode.OK, """{"target":"api","config":{"Endpoints:AI:OCR:Key":5}}""");
    using var plainHttp = new HttpClient(plain, disposeHandler: false) { BaseAddress = BaseUri };
    var plainDocument = await new ExpConfigClient(plainHttp, Identity, NullLogger<ExpConfigClient>.Instance)
      .GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.Unavailable, hostileDocument.Outcome);
    Assert.IsNotNull(hostileDocument.Detail);
    Assert.DoesNotContain("forged", hostileDocument.Detail, StringComparison.Ordinal);
    Assert.DoesNotContain("\r", hostileDocument.Detail, StringComparison.Ordinal);
    Assert.IsNotNull(plainDocument.Detail);
    Assert.Contains("Endpoints:AI:OCR:Key", plainDocument.Detail, StringComparison.Ordinal);
  }

  /// <summary>The missing key names in a 500 body are untrusted: only plain, bounded names survive into logs and the startup error.</summary>
  [TestMethod]
  public async Task GetRunTimeAsync_MissingKeys500WithHostileNames_KeepsOnlyPlainBoundedNames()
  {
    var names = new List<string> { "Auth:JWT:Secret", "evil\r\nforged=1", new string('k', 500) };
    names.AddRange(Enumerable.Range(0, 100).Select(index => $"Extra:Key{index}"));
    var body = System.Text.Json.JsonSerializer.Serialize(new { missingRequiredKeys = names });
    using var handler = StubExpHandler.Responding(HttpStatusCode.InternalServerError, body);
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var logger = new ListLogger<ExpConfigClient>();
    var client = new ExpConfigClient(http, Identity, logger);

    var document = await client.GetRunTimeAsync("PRODUCTION", CancellationToken.None).ConfigureAwait(false);

    Assert.AreEqual(ExpReadOutcome.MissingKeys, document.Outcome);
    CollectionAssert.Contains(document.MissingKeys.ToList(), "Auth:JWT:Secret");
    Assert.IsFalse(document.MissingKeys.Any(name => name.Contains("forged", StringComparison.Ordinal)));
    Assert.IsFalse(document.MissingKeys.Any(name => name.Length > 128));
    Assert.IsLessThanOrEqualTo(16, document.MissingKeys.Count);
    Assert.IsFalse(logger.Messages.Any(message => message.Contains("forged", StringComparison.Ordinal)));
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

  /// <summary>The span of a failed ping names the kind of transport error, never its text, which carries the peer address.</summary>
  [TestMethod]
  public async Task PingAsync_ConnectionRefused_SpanStatusNamesTheErrorKindButNotTheMessage()
  {
    var statuses = new List<string?>();
    using var listener = new ActivityListener
    {
      ShouldListenTo = source => source.Name == "arolariu.Backend.Common",
      Sample = (ref ActivityCreationOptions<ActivityContext> _) => ActivitySamplingResult.AllData,
      ActivityStopped = activity =>
      {
        if (activity.OperationName == "exp.ping")
        {
          lock (statuses)
          {
            statuses.Add(activity.StatusDescription);
          }
        }
      },
    };
    ActivitySource.AddActivityListener(listener);
    using var handler = new StubExpHandler(_ =>
      throw new HttpRequestException(HttpRequestError.ConnectionError, "connect to secret-host.invalid:4433 refused"));
    using var http = new HttpClient(handler, disposeHandler: false) { BaseAddress = BaseUri };
    var client = new ExpConfigClient(http, Identity, NullLogger<ExpConfigClient>.Instance);

    var alive = await client.PingAsync(CancellationToken.None).ConfigureAwait(false);

    Assert.IsFalse(alive);
    lock (statuses)
    {
      Assert.IsTrue(statuses.Any(status => status?.Contains("ConnectionError", StringComparison.Ordinal) == true));
      Assert.IsFalse(statuses.Any(status => status?.Contains("secret-host", StringComparison.Ordinal) == true));
    }
  }
}

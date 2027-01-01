namespace LocalDevelopment.Identity.Tests.Configuration;

using global::LocalDevelopment.Identity.Configuration;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies local identity configuration is read from exp and fails loudly when it is incomplete.</summary>
[TestClass]
public sealed class LocalIdentityOptionsTests
{
  private static readonly Uri ExpUrl = new("http://localhost:5002");

  /// <summary>Verifies the three signing values and the Swagger origin survive loading.</summary>
  [TestMethod]
  public async Task LoadAsync_WithAllKeys_ReturnsOptions()
  {
    using var handler = new StubExpHandler(StubExpHandler.ValidJwtValues);
    using var exp = new HttpClient(handler, disposeHandler: false) { BaseAddress = ExpUrl };

    LocalIdentityOptions options = await LocalIdentityOptions.LoadAsync(exp, "http://localhost:5000", CancellationToken.None);

    Assert.AreEqual("issuer", options.Issuer);
    Assert.AreEqual("audience", options.Audience);
    Assert.AreEqual("local-test-secret-at-least-thirty-two-bytes", options.Secret);
    Assert.AreEqual("http://localhost:5000", options.SwaggerOrigin);
  }

  /// <summary>Verifies every request targets the api document, which owns the JWT settings.</summary>
  [TestMethod]
  public async Task LoadAsync_SendsApiTargetHeader()
  {
    using var handler = new StubExpHandler(StubExpHandler.ValidJwtValues);
    using var exp = new HttpClient(handler, disposeHandler: false) { BaseAddress = ExpUrl };

    _ = await LocalIdentityOptions.LoadAsync(exp, "http://localhost:5000", CancellationToken.None);

    Assert.HasCount(3, handler.Requests);
    foreach (HttpRequestMessage request in handler.Requests)
    {
      Assert.AreEqual("api", request.Headers.GetValues("X-Exp-Target").Single());
    }
    CollectionAssert.AreEquivalent(
      new[] { "Auth:JWT:Issuer", "Auth:JWT:Audience", "Auth:JWT:Secret" },
      handler.Requests.Select(request => System.Web.HttpUtility.ParseQueryString(request.RequestUri!.Query)["name"]).ToArray());
  }

  /// <summary>Verifies a blank value is rejected and the offending key is named.</summary>
  [TestMethod]
  [DataRow("Auth:JWT:Issuer", "")]
  [DataRow("Auth:JWT:Audience", " ")]
  [DataRow("Auth:JWT:Secret", "")]
  [DataRow("Auth:JWT:Secret", null)]
  public async Task LoadAsync_WithEmptyValue_NamesTheKey(string key, string? value)
  {
    var values = new Dictionary<string, string?>(StubExpHandler.ValidJwtValues) { [key] = value };
    using var handler = new StubExpHandler(values);
    using var exp = new HttpClient(handler, disposeHandler: false) { BaseAddress = ExpUrl };

    InvalidOperationException exception = await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
      LocalIdentityOptions.LoadAsync(exp, "http://localhost:5000", CancellationToken.None));

    StringAssert.Contains(exception.Message, key);
  }

  /// <summary>Verifies an exp error is surfaced with the key instead of producing partial options.</summary>
  [TestMethod]
  [DataRow("Auth:JWT:Issuer")]
  [DataRow("Auth:JWT:Audience")]
  [DataRow("Auth:JWT:Secret")]
  public async Task LoadAsync_WhenExpRejectsTheKey_NamesTheKey(string key)
  {
    var values = new Dictionary<string, string?>(StubExpHandler.ValidJwtValues);
    values.Remove(key);
    using var handler = new StubExpHandler(values);
    using var exp = new HttpClient(handler, disposeHandler: false) { BaseAddress = ExpUrl };

    InvalidOperationException exception = await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
      LocalIdentityOptions.LoadAsync(exp, "http://localhost:5000", CancellationToken.None));

    StringAssert.Contains(exception.Message, key);
  }
}

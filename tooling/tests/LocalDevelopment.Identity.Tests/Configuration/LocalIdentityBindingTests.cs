namespace LocalDevelopment.Identity.Tests.Configuration;

using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using global::LocalDevelopment.Identity.Configuration;

/// <summary>
/// Verifies the local identity service rejects unsafe binding configuration.
/// </summary>
[TestClass]
public sealed class LocalIdentityBindingTests
{
  /// <summary>
  /// Verifies explicit loopback bindings are accepted.
  /// </summary>
  [TestMethod]
  public void RequireLoopbackBinding_LoopbackUrls_ReturnsNormally()
  {
    LocalIdentityOptions.RequireLoopbackBinding(
      "http://localhost:5011;https://127.0.0.1:5012");
  }

  /// <summary>
  /// Verifies the token service cannot start without an explicit binding.
  /// </summary>
  [TestMethod]
  public void RequireLoopbackBinding_MissingUrls_ThrowsInvalidOperationException()
  {
    Assert.ThrowsExactly<InvalidOperationException>(
      () => LocalIdentityOptions.RequireLoopbackBinding(null));
  }

  /// <summary>
  /// Verifies any remote binding prevents token service startup.
  /// </summary>
  [TestMethod]
  [DataRow("http://0.0.0.0:5011")]
  [DataRow("http://localhost:5011;http://192.0.2.1:5011")]
  public void RequireLoopbackBinding_RemoteUrl_ThrowsInvalidOperationException(
    string urls)
  {
    Assert.ThrowsExactly<InvalidOperationException>(
      () => LocalIdentityOptions.RequireLoopbackBinding(urls));
  }

  /// <summary>
  /// Verifies a remote binding is refused before any secret is fetched from exp.
  /// </summary>
  [TestMethod]
  public async Task BuildApplicationAsync_RemoteBinding_FailsBeforeCallingExp()
  {
    WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = [], EnvironmentName = "Development" });
    builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
    {
      ["EXP_PROXY_URL"] = "http://localhost:5002",
      ["LOCAL_SWAGGER_ORIGIN"] = "http://localhost:5000",
      ["urls"] = "http://0.0.0.0:5011",
    });
    using var handler = new StubExpHandler(StubExpHandler.ValidJwtValues);

    await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
      global::LocalDevelopment.Identity.Program.BuildApplicationAsync(builder, handler, CancellationToken.None));

    Assert.IsEmpty(handler.Requests);
  }
}

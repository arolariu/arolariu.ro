namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using arolariu.Backend.Common.Configuration.Exp;

using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies how the API locates exp and decides whether to send it an Entra ID token.</summary>
[TestClass]
public sealed class ExpEndpointTests
{
  /// <summary>Spellings of the same Azure origin all authenticate, so a trailing slash cannot stop the API from starting.</summary>
  /// <param name="origin">The <c>EXP_PROXY_URL</c> override.</param>
  [TestMethod]
  [DataRow("https://exp.arolariu.ro")]
  [DataRow("https://exp.arolariu.ro/")]
  [DataRow("https://EXP.arolariu.ro/")]
  [DataRow("https://exp.arolariu.ro:443")]
  public void Resolve_AzureOriginInAnySpelling_UsesAzureAuth(string origin)
  {
    var endpoint = ExpEndpoint.Resolve(origin, isAzureEnvironment: false);

    Assert.IsTrue(endpoint.UseAzureAuth);
  }

  /// <summary>A token goes to the Azure origin and nowhere else, including look-alike hosts and plain HTTP.</summary>
  /// <param name="origin">The <c>EXP_PROXY_URL</c> override.</param>
  [TestMethod]
  [DataRow("http://exp.arolariu.ro")]
  [DataRow("https://exp.arolariu.ro.evil.example")]
  [DataRow("https://evil.example/exp.arolariu.ro")]
  [DataRow("https://exp.arolariu.ro:8443")]
  [DataRow("http://localhost:5002")]
  [DataRow("http://exp")]
  public void Resolve_AnyOtherOrigin_SendsNoToken(string origin)
  {
    var endpoint = ExpEndpoint.Resolve(origin, isAzureEnvironment: true);

    Assert.IsFalse(endpoint.UseAzureAuth);
  }

  /// <summary>The displayed address keeps the scheme, host, port, and path, and drops credentials, a query, and a fragment.</summary>
  /// <param name="address">The <c>EXP_PROXY_URL</c> override.</param>
  /// <param name="expected">The address as it may appear in a message.</param>
  [TestMethod]
  [DataRow("http://exp", "http://exp/")]
  [DataRow("https://exp.arolariu.ro:443", "https://exp.arolariu.ro/")]
  [DataRow("http://localhost:5002/base/", "http://localhost:5002/base/")]
  [DataRow("https://user:pass@exp.example.test:8443/base/?token=abc#frag", "https://exp.example.test:8443/base/")]
  public void Display_AnyAddress_NeverCarriesCredentialsQueryOrFragment(string address, string expected)
  {
    var endpoint = ExpEndpoint.Resolve(address, isAzureEnvironment: false);

    Assert.AreEqual(expected, endpoint.Display);
  }

  /// <summary>With no override the endpoint follows the environment: Azure when a managed identity is present, otherwise the Docker name.</summary>
  [TestMethod]
  public void Resolve_NoOverride_FollowsTheEnvironment()
  {
    var azure = ExpEndpoint.Resolve(null, isAzureEnvironment: true);
    var docker = ExpEndpoint.Resolve(string.Empty, isAzureEnvironment: false);

    Assert.AreEqual("https://exp.arolariu.ro/", azure.BaseAddress.AbsoluteUri);
    Assert.IsTrue(azure.UseAzureAuth);
    Assert.AreEqual("http://exp/", docker.BaseAddress.AbsoluteUri);
    Assert.IsFalse(docker.UseAzureAuth);
  }
}

namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System.Linq;
using System.Net.Http;

using arolariu.Backend.Common.Configuration.Exp;

using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the attribution identity the API announces to exp.</summary>
[TestClass]
public sealed class ExpClientIdentityTests
{
  /// <summary>The API announces itself as <c>api</c> with a bounded, printable version and instance.</summary>
  [TestMethod]
  public void ForApi_ProducesNamedBoundedPrintableIdentity()
  {
    var identity = ExpClientIdentity.ForApi();

    Assert.AreEqual("api", identity.Name);
    foreach (var value in new[] { identity.Version, identity.Instance })
    {
      Assert.IsFalse(string.IsNullOrWhiteSpace(value));
      Assert.IsTrue(value.Length <= 64);
      Assert.IsTrue(value.All(character => character is >= ' ' and <= '~'));
    }
  }

  /// <summary>All three attribution headers are written to the request.</summary>
  [TestMethod]
  public void ApplyTo_SetsTheThreeIdentityHeaders()
  {
    using var request = new HttpRequestMessage();

    new ExpClientIdentity("api", "1.2.3", "host-1").ApplyTo(request.Headers);

    Assert.AreEqual("api", string.Join(",", request.Headers.GetValues("X-Exp-Client")));
    Assert.AreEqual("1.2.3", string.Join(",", request.Headers.GetValues("X-Exp-Version")));
    Assert.AreEqual("host-1", string.Join(",", request.Headers.GetValues("X-Exp-Instance")));
  }

  /// <summary>The API announces itself as <c>name/version</c> in User-Agent, like the website does.</summary>
  [TestMethod]
  public void ApplyTo_SetsAUserAgentOfNameSlashVersion()
  {
    using var request = new HttpRequestMessage();

    new ExpClientIdentity("api", "1.2.3", "host-1").ApplyTo(request.Headers);

    Assert.AreEqual("api/1.2.3", request.Headers.UserAgent.ToString());
  }

  /// <summary>A control character in a value cannot reach a header line.</summary>
  [TestMethod]
  public void ApplyTo_StripsControlCharactersAndBoundsLength()
  {
    using var request = new HttpRequestMessage();

    new ExpClientIdentity("api", "v1\r\nX-Evil: 1", new string('i', 500)).ApplyTo(request.Headers);

    var version = string.Join(",", request.Headers.GetValues("X-Exp-Version"));
    var instance = string.Join(",", request.Headers.GetValues("X-Exp-Instance"));
    Assert.IsFalse(version.Contains('\r', System.StringComparison.Ordinal));
    Assert.IsFalse(version.Contains('\n', System.StringComparison.Ordinal));
    Assert.AreEqual(64, instance.Length);
  }
}

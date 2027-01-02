namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System.Collections.Generic;
using System.Linq;
using System.Net.Http;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the key table that maps exp keys to <see cref="AzureOptions"/> properties.</summary>
[TestClass]
public sealed class ExpKeysTests
{
  private static AzureOptions Current() => new()
  {
    JwtSecret = "old-secret",
    JwtIssuer = "issuer",
    JwtAudience = "audience",
    TenantId = "tenant",
    SqlConnectionString = "sql",
    NoSqlConnectionString = "nosql",
    StorageAccountEndpoint = "blob",
    ApplicationInsightsEndpoint = "telemetry",
    CognitiveServicesEndpoint = "ocr",
    CognitiveServicesKey = "ocr-key",
  };

  /// <summary>Nine keys are live run-time values and only the telemetry endpoint is build-time.</summary>
  [TestMethod]
  public void Keys_AreNineRunTimeAndOneBuildTime()
  {
    Assert.AreEqual(9, ExpKeys.RunTime.Count);
    Assert.AreEqual(1, ExpKeys.BuildTime.Count);
    Assert.AreEqual("Endpoints:Observability:Telemetry", ExpKeys.BuildTime[0]);
    Assert.IsFalse(ExpKeys.RunTime.Any(key => key == "Endpoints:Observability:Telemetry"));
  }

  /// <summary>Only the names of keys whose value differs are reported, never the values.</summary>
  [TestMethod]
  public void Diff_ReturnsOnlyKeyNamesWhoseValuesChanged()
  {
    var values = new Dictionary<string, string>
    {
      ["Auth:JWT:Secret"] = "new-secret",
      ["Identity:Tenant:Id"] = "tenant",
    };

    var changed = ExpKeys.Diff(Current(), values);

    Assert.AreEqual(1, changed.Count);
    Assert.AreEqual("Auth:JWT:Secret", changed[0]);
  }

  /// <summary>A key a document did not carry is not a change.</summary>
  [TestMethod]
  public void Diff_KeyAbsentFromValues_IsNotReported()
  {
    var changed = ExpKeys.Diff(Current(), new Dictionary<string, string>());

    Assert.AreEqual(0, changed.Count);
  }

  /// <summary>A refresh that omits a key must not blank the value it last received.</summary>
  [TestMethod]
  public void Apply_KeepsPreviousValueForAbsentKeys()
  {
    var options = Current();

    ExpKeys.Apply(options, new Dictionary<string, string> { ["Auth:JWT:Secret"] = "new-secret" });

    Assert.AreEqual("new-secret", options.JwtSecret);
    Assert.AreEqual("issuer", options.JwtIssuer);
    Assert.AreEqual("ocr-key", options.CognitiveServicesKey);
  }

  /// <summary>A refresh works on a copy, so the instance consumers already hold is never mutated mid-use.</summary>
  [TestMethod]
  public void Clone_CopiesEveryPropertyIntoANewInstance()
  {
    var source = Current();

    var copy = ExpKeys.Clone(source);

    Assert.AreNotSame(source, copy);
    Assert.AreEqual(0, ExpKeys.Diff(copy, ExpTestData.StartupValues().ToDictionary(pair => pair.Key, pair => pair.Value)).Count);
    Assert.AreEqual("old-secret", copy.JwtSecret);
    Assert.AreEqual("telemetry", copy.ApplicationInsightsEndpoint);
  }

  /// <summary>Startup binds every option, using the empty string the options declare for a key exp did not supply.</summary>
  [TestMethod]
  public void ToConfigurationEntries_AbsentKeysBecomeEmptyStrings()
  {
    var entries = ExpKeys.ToConfigurationEntries(new Dictionary<string, string> { ["Auth:JWT:Secret"] = "s" });

    Assert.AreEqual(10, entries.Count);
    Assert.AreEqual("s", entries["AzureOptions:JwtSecret"]);
    Assert.AreEqual(string.Empty, entries["AzureOptions:SqlConnectionString"]);
  }
}

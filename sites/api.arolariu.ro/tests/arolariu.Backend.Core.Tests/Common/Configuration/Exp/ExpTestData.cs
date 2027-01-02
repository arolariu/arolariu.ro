namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System.Collections.Generic;

using arolariu.Backend.Common.Configuration.Exp;

/// <summary>Builders for the values a healthy exp serves, so each test states only what it changes.</summary>
internal static class ExpTestData
{
  internal static Dictionary<string, string> RunTimeValues() => new()
  {
    ["Auth:JWT:Secret"] = "old-secret",
    ["Auth:JWT:Issuer"] = "issuer",
    ["Auth:JWT:Audience"] = "audience",
    ["Identity:Tenant:Id"] = "tenant",
    ["Endpoints:Database:SQL"] = "sql",
    ["Endpoints:Database:NoSQL"] = "nosql",
    ["Endpoints:Storage:Blob"] = "blob",
    ["Endpoints:AI:OCR"] = "ocr",
    ["Endpoints:AI:OCR:Key"] = "ocr-key",
  };

  internal static Dictionary<string, string> BuildTimeValues() => new()
  {
    ["Endpoints:Observability:Telemetry"] = "telemetry",
  };

  internal static ExpDocument Document(IReadOnlyDictionary<string, string> values, int intervalSeconds = 300) =>
    new(ExpReadOutcome.Ok, values, intervalSeconds, [], null);

  /// <summary>The merged startup values the refresh service compares build-time documents against.</summary>
  internal static Dictionary<string, string> StartupValues()
  {
    var values = RunTimeValues();
    foreach (var (key, value) in BuildTimeValues())
    {
      values[key] = value;
    }

    return values;
  }
}

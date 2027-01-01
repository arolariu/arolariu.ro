namespace AppHost.Tests.Infrastructure.Configuration;

using global::AppHost;
using global::AppHost.Infrastructure.Configuration;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the local App Configuration emulator contract that exp consumes.</summary>
[TestClass]
public sealed class AppConfigurationResourcesTests
{
  /// <summary>The emulator is loopback-only and authenticated with a committed, non-secret development credential.</summary>
  [TestMethod]
  public void CreateConnectionString_Always_UsesLoopbackEndpointAndWellKnownCredential()
  {
    string connectionString = AppConfigurationResources.CreateConnectionString();

    Assert.StartsWith("Endpoint=http://localhost:8483;", connectionString, StringComparison.Ordinal);
    StringAssert.Contains(connectionString, $"Id={Constants.AppConfigurationHmacId};");
    StringAssert.EndsWith(connectionString, $"Secret={Constants.AppConfigurationHmacSecret}");
    Assert.AreEqual(8483, Constants.AppConfigurationPort);
  }
}

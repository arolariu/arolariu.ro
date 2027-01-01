namespace AppHost.Tests.Applications.Exp;

using global::AppHost.Applications.Exp;
using global::AppHost.Repository;
using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Microsoft.Data.SqlClient;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Verifies the exp resource configures the emulator-backed local service contract.</summary>
[TestClass]
public sealed class ExpResourcesTests
{
  private const string ConnectionString = "Endpoint=http://localhost:8483;Id=test;Secret=dGVzdA==";

  /// <summary>Verifies all five AppHost-owned keys and the SQL application database.</summary>
  [TestMethod]
  public void CreateSeedOverrideEnvironment_Always_MapsTheInfrastructureKeys()
  {
    IReadOnlyDictionary<string, string> values = ExpResources.CreateSeedOverrideEnvironment("local;password");

    Assert.HasCount(5, values);
    Assert.AreEqual("https://localhost:3000", values["EXP_SEED_OVERRIDE__Site__Url"]);
    Assert.AreEqual("http://localhost:10000/devstoreaccount1", values["EXP_SEED_OVERRIDE__Endpoints__Storage__Blob"]);
    Assert.AreEqual("https://localhost:5000", values["EXP_SEED_OVERRIDE__Endpoints__Service__Api"]);
    StringAssert.StartsWith(values["EXP_SEED_OVERRIDE__Endpoints__Database__NoSQL"], "AccountEndpoint=https://localhost:8081/;");
    var sql = new SqlConnectionStringBuilder(values["EXP_SEED_OVERRIDE__Endpoints__Database__SQL"]);
    Assert.AreEqual("arolariu-sql", sql.InitialCatalog);
    Assert.AreEqual("local;password", sql.Password);
  }

  /// <summary>Verifies invalid SQL inputs do not produce successful overrides.</summary>
  [TestMethod]
  public void CreateSeedOverrideEnvironment_EmptyPassword_ThrowsArgumentException() =>
    Assert.ThrowsExactly<ArgumentException>(() => ExpResources.CreateSeedOverrideEnvironment(""));

  /// <summary>Verifies exp reads the emulator and seed file and no longer receives a configuration file path.</summary>
  [TestMethod]
  public async Task AddExp_Always_SetsEmulatorConnectionAndSeedFileAndNoLocalConfigPath()
  {
    DirectoryInfo temporary = Directory.CreateTempSubdirectory("arolariu-exp-resource-");
    try
    {
      RepositoryLayout layout = RepositoryLayout.Resolve(Path.Combine(temporary.FullName, "tooling", "src", "AppHost"));
      Directory.CreateDirectory(layout.ExpDirectory);
      var builder = DistributedApplication.CreateBuilder(new DistributedApplicationOptions
      {
        ProjectDirectory = temporary.FullName,
        DisableDashboard = true,
        Args = [],
      });

      IResourceBuilder<Aspire.Hosting.Python.PythonAppResource> exp = builder.AddExp(layout, ConnectionString, "local-test-password");

      var environment = new Dictionary<string, object>();
      var context = new EnvironmentCallbackContext(builder.ExecutionContext, exp.Resource, environment, CancellationToken.None);
      foreach (EnvironmentCallbackAnnotation callback in exp.Resource.Annotations.OfType<EnvironmentCallbackAnnotation>())
      {
        await callback.Callback(context);
      }
      Assert.AreEqual("local", environment["INFRA"]);
      Assert.AreEqual("Development", environment["EXP_ENVIRONMENT"]);
      Assert.AreEqual(ConnectionString, environment["EXP_APPCONFIG_CONNECTION_STRING"]);
      Assert.AreEqual(layout.SourceConfigPath, environment["EXP_SEED_FILE"]);
      Assert.IsFalse(environment.ContainsKey("EXP_LOCAL_CONFIG_PATH"));
      foreach (string name in ExpResources.CreateSeedOverrideEnvironment("local-test-password").Keys)
      {
        Assert.IsTrue(environment.ContainsKey(name), name);
      }
    }
    finally { temporary.Delete(recursive: true); }
  }
}

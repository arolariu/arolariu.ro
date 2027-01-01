namespace arolariu.Backend.Core.Tests.Core.Domain.General.Extensions;

using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration;
using arolariu.Backend.Common.Options;
using arolariu.Backend.Core.Domain.General.Extensions;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Tests the configuration sources of <see cref="WebApplicationBuilderExtensions"/>.
/// Not parallelized: the method reads process-wide environment variables.
/// </summary>
[TestClass]
[DoNotParallelize]
public sealed class WebApplicationBuilderExtensionsTests
{
  /// <summary>
  /// The API ships no environment-specific appsettings files: its values come from exp, so a missing
  /// <c>appsettings.{environment}.json</c> must not stop startup before the exp configuration runs.
  /// </summary>
  [TestMethod]
  public void AddGeneralDomainConfiguration_WithoutEnvironmentAppsettings_ReachesInfraValidation()
  {
    var contentRoot = Directory.CreateTempSubdirectory("arolariu-api-config-").FullName;
    var previousEnvironment = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT");
    var previousInfra = Environment.GetEnvironmentVariable("INFRA");
    try
    {
      Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", "Production");
      Environment.SetEnvironmentVariable("INFRA", "not-a-supported-mode");
      var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });

      // INFRA validation is the first step after the configuration sources; reaching it proves they were added without a file.
      var exception = Assert.ThrowsExactly<ArgumentException>(() => builder.AddGeneralDomainConfiguration());

      Assert.Contains("INFRA", exception.Message, StringComparison.Ordinal);
    }
    finally
    {
      Environment.SetEnvironmentVariable("ASPNETCORE_ENVIRONMENT", previousEnvironment);
      Environment.SetEnvironmentVariable("INFRA", previousInfra);
      Directory.Delete(contentRoot, recursive: true);
    }
  }

  /// <summary>
  /// Startup and the refresh service read one shared key list, so a key added for one cannot be missing from the other.
  /// </summary>
  [TestMethod]
  public async Task AddProxyConfiguration_RequestsExactlyTheKeysTheRefreshServiceKeepsCurrent()
  {
    var contentRoot = Directory.CreateTempSubdirectory("arolariu-api-config-").FullName;
    var variables = new[] { "EXP_PROXY_URL", "AZURE_CLIENT_ID" };
    var previous = variables.ToDictionary(name => name, Environment.GetEnvironmentVariable);
    var requested = new ConcurrentBag<string>();

    var stubBuilder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });
    stubBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var exp = stubBuilder.Build();
    exp.MapGet("/api/v1/config", (string name) =>
    {
      requested.Add(name);
      return Results.Json(new { name, value = $"from-exp-{name}" });
    });
    await exp.StartAsync().ConfigureAwait(false);

    try
    {
      Environment.SetEnvironmentVariable("EXP_PROXY_URL", exp.Urls.First());
      Environment.SetEnvironmentVariable("AZURE_CLIENT_ID", null);
      var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });

      WebApplicationBuilderExtensions.AddProxyConfiguration(builder);

      CollectionAssert.AreEquivalent(ConfigRefreshHostedService.ConfigKeys.ToArray(), requested.ToArray());
    }
    finally
    {
      foreach (var (name, value) in previous)
      {
        Environment.SetEnvironmentVariable(name, value);
      }

      await exp.StopAsync().ConfigureAwait(false);
      Directory.Delete(contentRoot, recursive: true);
    }
  }

  /// <summary>
  /// The exp snapshot is added to the configuration last, so an <c>AzureOptions__*</c> environment variable can neither
  /// mask nor replace a value exp supplies.
  /// </summary>
  [TestMethod]
  public async Task AddProxyConfiguration_WithAnAzureOptionsEnvironmentVariable_KeepsTheValuesFromExp()
  {
    var contentRoot = Directory.CreateTempSubdirectory("arolariu-api-config-").FullName;
    var variables = new[] { "EXP_PROXY_URL", "AZURE_CLIENT_ID", "AzureOptions__JwtSecret", "AzureOptions__SqlConnectionString" };
    var previous = variables.ToDictionary(name => name, Environment.GetEnvironmentVariable);

    // The stub starts before the variables are set so that it does not read them itself.
    var stubBuilder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });
    stubBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var exp = stubBuilder.Build();
    exp.MapGet("/api/v1/config", (string name) => Results.Json(new { name, value = $"from-exp-{name}" }));
    await exp.StartAsync().ConfigureAwait(false);

    try
    {
      Environment.SetEnvironmentVariable("EXP_PROXY_URL", exp.Urls.First());
      Environment.SetEnvironmentVariable("AZURE_CLIENT_ID", null);
      Environment.SetEnvironmentVariable("AzureOptions__JwtSecret", "masked-by-environment");
      Environment.SetEnvironmentVariable("AzureOptions__SqlConnectionString", "masked-by-environment");
      var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });

      WebApplicationBuilderExtensions.AddProxyConfiguration(builder);

      Assert.AreEqual("from-exp-Auth:JWT:Secret", builder.Configuration["AzureOptions:JwtSecret"]);
      Assert.AreEqual("from-exp-Endpoints:Database:SQL", builder.Configuration["AzureOptions:SqlConnectionString"]);
    }
    finally
    {
      foreach (var (name, value) in previous)
      {
        Environment.SetEnvironmentVariable(name, value);
      }

      await exp.StopAsync().ConfigureAwait(false);
      Directory.Delete(contentRoot, recursive: true);
    }
  }
  /// <summary>
  /// A key exp does not supply binds as the empty string <see cref="ApplicationOptions"/> declares, not as null, and still
  /// masks a same-named <c>AzureOptions__*</c> environment variable.
  /// </summary>
  [TestMethod]
  public async Task AddProxyConfiguration_WithAKeyExpDoesNotSupply_BindsTheEmptyDefaultAndMasksTheEnvironment()
  {
    var contentRoot = Directory.CreateTempSubdirectory("arolariu-api-config-").FullName;
    var variables = new[] { "EXP_PROXY_URL", "AZURE_CLIENT_ID", "AzureOptions__CognitiveServicesKey" };
    var previous = variables.ToDictionary(name => name, Environment.GetEnvironmentVariable);

    var stubBuilder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });
    stubBuilder.WebHost.UseUrls("http://127.0.0.1:0");
    await using var exp = stubBuilder.Build();
    exp.MapGet("/api/v1/config", (string name) => name == "Endpoints:AI:OCR:Key"
      ? Results.NotFound()
      : Results.Json(new { name, value = $"from-exp-{name}" }));
    await exp.StartAsync().ConfigureAwait(false);

    try
    {
      Environment.SetEnvironmentVariable("EXP_PROXY_URL", exp.Urls.First());
      Environment.SetEnvironmentVariable("AZURE_CLIENT_ID", null);
      Environment.SetEnvironmentVariable("AzureOptions__CognitiveServicesKey", "masked-by-environment");
      var builder = WebApplication.CreateBuilder(new WebApplicationOptions { ContentRootPath = contentRoot });

      WebApplicationBuilderExtensions.AddProxyConfiguration(builder);

      var options = builder.Configuration.GetSection("AzureOptions").Get<AzureOptions>();
      Assert.IsNotNull(options);
      Assert.AreEqual("from-exp-Auth:JWT:Secret", options.JwtSecret);
      Assert.AreEqual(string.Empty, options.CognitiveServicesKey);
    }
    finally
    {
      foreach (var (name, value) in previous)
      {
        Environment.SetEnvironmentVariable(name, value);
      }

      await exp.StopAsync().ConfigureAwait(false);
      Directory.Delete(contentRoot, recursive: true);
    }
  }
}

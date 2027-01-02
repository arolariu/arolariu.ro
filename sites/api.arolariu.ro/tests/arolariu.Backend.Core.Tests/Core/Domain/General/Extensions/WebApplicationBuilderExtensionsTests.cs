namespace arolariu.Backend.Core.Tests.Core.Domain.General.Extensions;

using System;
using System.IO;

using arolariu.Backend.Core.Domain.General.Extensions;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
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
}

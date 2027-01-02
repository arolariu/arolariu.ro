namespace arolariu.Backend.Core.Domain.General.Extensions;

using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;

using arolariu.Backend.Common.Azure;
using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Http;
using arolariu.Backend.Common.Options;
using arolariu.Backend.Common.Telemetry.Logging;
using arolariu.Backend.Common.Telemetry.Metering;
using arolariu.Backend.Common.Telemetry.Tracing;
using arolariu.Backend.Core.Auth.Modules;
using arolariu.Backend.Core.Domain.General.Configuration;
using arolariu.Backend.Core.Domain.General.Services.Swagger;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

/// <summary>
/// Provides extension methods for configuring the <see cref="WebApplicationBuilder"/> with general domain services and infrastructure.
/// This class serves as the Composition Root for dependency injection, centralizing the configuration of cross-cutting concerns
/// and foundational services required by the application.
/// </summary>
/// <remarks>
/// <para>
/// This class follows the Composition Root pattern, where all dependency injection configuration is centralized
/// in one location. It configures:
/// - Configuration sources (the exp configuration service)
/// - Cross-cutting concerns (CORS, localization, HTTP clients)
/// - Infrastructure services (health checks, telemetry, authentication)
/// - Third-party integrations (Swagger documentation, Azure services)
/// </para>
/// <para>
/// The exp endpoint and its authentication are chosen from <c>EXP_PROXY_URL</c> and <c>AZURE_CLIENT_ID</c>; the
/// ASPNETCORE_ENVIRONMENT variable names the host environment. The API ships no environment-specific configuration file
/// (the default host still treats a supplied <c>appsettings.{Environment}.json</c> as optional), and the exp snapshot is
/// added last, so it wins for every value it supplies.
/// </para>
/// </remarks>
[ExcludeFromCodeCoverage] // Infrastructure code is not tested as it primarily consists of configuration logic.
internal static class WebApplicationBuilderExtensions
{
  /// <summary>
  /// Wires the SQL, blob-storage, and Cosmos dependency health checks from the values exp supplied at startup.
  /// </summary>
  /// <param name="services">The service collection to add the health checks to.</param>
  /// <param name="startupValues">The merged run-time and build-time values <c>AddExpConfiguration</c> read.</param>
  /// <remarks>
  /// The exp reachability check is registered by the exp configuration slice itself, because it shares that slice's
  /// HttpClient (bearer token, dev-certificate trust) and refresh state.
  /// </remarks>
  private static void AddDependencyHealthChecks(IServiceCollection services, IReadOnlyDictionary<string, string> startupValues)
  {
    var cosmosConnStr = startupValues.GetValueOrDefault("Endpoints:Database:NoSQL", string.Empty);
    var cosmosMatch = System.Text.RegularExpressions.Regex.Match(cosmosConnStr, @"AccountEndpoint=([^;]+)");

    var healthBuilder = services.AddHealthChecks()
      .AddSqlServer(
        name: "mssql",
        connectionStringFactory: sp => sp.GetRequiredService<IOptionsMonitor<AzureOptions>>().CurrentValue.SqlConnectionString,
        tags: ["db", "sql"])
      .AddAzureBlobStorage(
        clientFactory: sp =>
        {
          var endpoint = sp.GetRequiredService<IOptionsMonitor<AzureOptions>>().CurrentValue.StorageAccountEndpoint;
          if (endpoint.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
          {
            var connStr = $"DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint={endpoint};";
            return new Azure.Storage.Blobs.BlobServiceClient(connStr, new Azure.Storage.Blobs.BlobClientOptions(Azure.Storage.Blobs.BlobClientOptions.ServiceVersion.V2025_01_05));
          }
          return new Azure.Storage.Blobs.BlobServiceClient(new Uri(endpoint), AzureCredentialFactory.CreateCredential());
        },
        configureOptions: (Action<HealthChecks.AzureStorage.AzureBlobStorageHealthCheckOptions>?)null,
        name: "blob-storage",
        failureStatus: null,
        tags: ["storage"]);

    if (cosmosMatch.Success)
    {
      var cosmosEndpoint = cosmosMatch.Groups[1].Value;
      if (cosmosEndpoint.Contains("documents.azure.com", StringComparison.OrdinalIgnoreCase))
      {
        // Azure Cosmos DB — the check probes the account endpoint over HTTP, so it needs no Cosmos client from the container.
        healthBuilder.AddCheck("cosmosdb", new CosmosDbHealthCheck(cosmosEndpoint), tags: ["db", "nosql"]);
      }
      else
      {
        // Local emulator — unauthenticated URL probe is sufficient.
        healthBuilder.AddUrlGroup(
          name: "cosmosdb",
          uri: new Uri(cosmosEndpoint),
          tags: ["db", "nosql"]);
      }
    }
  }

  /// <summary>
  /// Configures the <see cref="WebApplicationBuilder"/> with general domain services and cross-cutting infrastructure concerns.
  /// This method serves as the primary composition root for the application's foundational services.
  /// </summary>
  /// <param name="builder">The <see cref="WebApplicationBuilder"/> instance to configure with general domain services.</param>
  /// <remarks>
  /// <para>
  /// This method configures the following service categories in order:
  /// </para>
  /// <para>
  /// <strong>Configuration Sources:</strong>
  /// - The host defaults of <see cref="WebApplication.CreateBuilder(string[])"/> (logging levels and the static terms text in
  ///   <c>appsettings.json</c>; these carry no configuration values)
  /// - Centralized config proxy (exp service), the only source of configuration values and feature flags
  /// </para>
  /// <para>
  /// <strong>INFRA environment variable:</strong>
  /// All three recognised values (<c>azure</c>, <c>proxy</c>, <c>local</c>) read configuration through
  /// <see cref="ExpConfigurationExtensions.AddExpConfiguration(WebApplicationBuilder)"/>. The actual exp endpoint and
  /// authentication strategy are determined by <c>EXP_PROXY_URL</c> and <c>AZURE_CLIENT_ID</c> presence — not by the INFRA
  /// value — so local Docker environments that set <c>INFRA=local</c> transparently reach <c>http://exp</c>.
  /// Startup is strict: the host does not start unless exp supplies a complete configuration, which it then keeps current.
  /// </para>
  /// </remarks>
  public static void AddGeneralDomainConfiguration(this WebApplicationBuilder builder)
  {
    var services = builder.Services;
    var environment = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") ?? "Development";
    Console.WriteLine($">>> [arolariu.ro::build] Environment variable: {environment}");

    #region Setting up the service configuration.
    // WebApplication.CreateBuilder already adds the optional appsettings files and the environment variables; the
    // API ships no environment-specific file because every configuration value comes from exp.
    var infrastructure = Environment.GetEnvironmentVariable("INFRA");
    Console.WriteLine($">>> [arolariu.ro::build] Infrastructure variable: {infrastructure}");

    if (infrastructure is not ("azure" or "proxy" or "local"))
    {
      throw new ArgumentException(
        "The `INFRA` env. var. must be 'azure', 'proxy', or 'local'. " +
        "All modes reach the exp proxy service; endpoint selection is based on AZURE_CLIENT_ID presence.");
    }

    var startupValues = builder.AddExpConfiguration();
    AddDependencyHealthChecks(services, startupValues);
    #endregion

    services.AddHttpClient();
    services.AddHttpContextAccessor();
    services.AddCors(options => options.AddPolicy("AllowAllOrigins", corsBuilder => corsBuilder
          .AllowAnyOrigin()
          .AllowAnyMethod()
          .AllowAnyHeader()));

    services.AddLocalization();
    SwaggerConfigurationService.AddApiDocumentation(services);
    services.AddHealthChecks();
    services.AddRateLimitingPolicies();

    services.AddRequestTimeouts(options =>
    {
      options.AddPolicy(RequestTimeoutPolicies.Crud, new RequestTimeoutPolicy
      {
        Timeout = RequestCancellation.CrudWriteBudget,
        TimeoutStatusCode = StatusCodes.Status504GatewayTimeout,
        WriteTimeoutResponse = TimeoutProblemDetails.WriteAsync,
      });

      options.AddPolicy(RequestTimeoutPolicies.Analysis, new RequestTimeoutPolicy
      {
        Timeout = RequestCancellation.AnalysisWriteBudget,
        TimeoutStatusCode = StatusCodes.Status504GatewayTimeout,
        WriteTimeoutResponse = TimeoutProblemDetails.WriteAsync,
      });
    });

    services.AddExceptionHandler<ExceptionMappingHandler>();
    services.AddProblemDetails();

    builder.AddOTelLogging();
    builder.AddOTelMetering();
    builder.AddOTelTracing();
    builder.AddAuthServices();
  }
}

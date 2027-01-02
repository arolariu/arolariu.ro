namespace AppHost.Applications.Exp;

using AppHost.Infrastructure.Sql;
using AppHost.Repository;
using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Python;
using global::LocalDevelopment.Data;

/// <summary>Owns the exp service's local emulator connection and AppHost-owned seed overrides.</summary>
internal static class ExpResources
{
  internal static IResourceBuilder<PythonAppResource> AddExp(this IDistributedApplicationBuilder builder,
    RepositoryLayout layout, string appConfigConnectionString, string sqlPassword)
  {
    ArgumentException.ThrowIfNullOrWhiteSpace(appConfigConnectionString);
    var exp = builder.AddUvicornApp("exp", layout.ExpDirectory, "main:app")
      .WithPip()
      .WithVirtualEnvironment(".venv")
      .WithHttpEndpoint(port: Constants.ExpPort, env: "PORT", isProxied: false)
      // uvicorn binds one address; naming the IPv4 loopback spares .NET clients a ~2 s refused connect to ::1 before they fall back.
      .WithEndpoint("http", endpoint => endpoint.TargetHost = "127.0.0.1")
      .WithEnvironment("INFRA", "local")
      .WithEnvironment("EXP_ENVIRONMENT", "Development")
      .WithEnvironment("EXP_APPCONFIG_CONNECTION_STRING", appConfigConnectionString)
      .WithEnvironment("EXP_SEED_FILE", layout.SourceConfigPath)
      // Python's HTTP exporter must use the dashboard's HTTP OTLP endpoint.
      .WithEnvironment("OTEL_EXPORTER_OTLP_PROTOCOL", "http/protobuf")
      .WithEnvironment("OTEL_EXPORTER_OTLP_ENDPOINT",
        builder.Configuration["DOTNET_DASHBOARD_OTLP_HTTP_ENDPOINT_URL"] ?? "https://localhost:21031")
      .WithIconName("KeyMultiple")
      .WithHttpHealthCheck("/api/ready");
    foreach ((string name, string value) in CreateSeedOverrideEnvironment(sqlPassword))
    {
      exp.WithEnvironment(name, value);
    }

    return exp;
  }

  /// <summary>
  /// Returns the AppHost-owned infrastructure keys as <c>EXP_SEED_OVERRIDE__&lt;Key&gt;</c> variables, where a double
  /// underscore stands for <c>:</c>. exp upserts them into the emulator on every start so they track the running containers.
  /// </summary>
  internal static IReadOnlyDictionary<string, string> CreateSeedOverrideEnvironment(string sqlPassword) =>
    new Dictionary<string, string>(StringComparer.Ordinal)
    {
      ["EXP_SEED_OVERRIDE__Endpoints__Database__NoSQL"] =
        $"AccountEndpoint=https://localhost:{Constants.CosmosGatewayPort}/;AccountKey={Constants.CosmosEmulatorWellKnownKey};",
      ["EXP_SEED_OVERRIDE__Endpoints__Database__SQL"] =
        SqlResources.CreateConnectionString(sqlPassword, LocalDataContract.SqlDatabaseName),
      ["EXP_SEED_OVERRIDE__Endpoints__Storage__Blob"] = $"http://localhost:{Constants.AzuriteBlobPort}/devstoreaccount1",
      ["EXP_SEED_OVERRIDE__Endpoints__Service__Api"] = $"https://localhost:{Constants.ApiPort}",
      ["EXP_SEED_OVERRIDE__Site__Url"] = $"https://localhost:{Constants.WebsitePort}",
    };
}

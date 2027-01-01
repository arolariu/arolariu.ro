namespace AppHost.Infrastructure.Configuration;

using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Azure;

/// <summary>Registers the local Azure App Configuration emulator that stores every local configuration value.</summary>
internal static class AppConfigurationResources
{
  /// <summary>The resource name other resources reference.</summary>
  internal const string ResourceName = "appconfig";

  /// <summary>Returns the HMAC connection string exp uses; the emulator is reached through the DCP proxy on localhost.</summary>
  internal static string CreateConnectionString() =>
    $"Endpoint=http://localhost:{Constants.AppConfigurationPort};"
    + $"Id={Constants.AppConfigurationHmacId};Secret={Constants.AppConfigurationHmacSecret}";

  internal static IResourceBuilder<AzureAppConfigurationResource> AddLocalConfigurationStore(
    this IDistributedApplicationBuilder builder) =>
    builder.AddAzureAppConfiguration(ResourceName)
      .RunAsEmulator(emulator => emulator
        .WithHostPort(Constants.AppConfigurationPort)
        .WithEndpoint("emulator", endpoint => endpoint.IsProxied = true)
        .WithImageSHA256(Constants.AppConfigurationEmulatorImageSha256)
        // Aspire's WithDataVolume targets /app, which would shadow the emulator binaries; persist only its data directory.
        .WithVolume(Constants.AppConfigurationDataVolumeV1_2_0, "/app/.aace")
        // HMAC lets the Azure SDK in exp authenticate; anonymous Owner access lets local tooling call the REST API unsigned.
        // Both are development-only: the endpoint is proxied by DCP on localhost and the store holds local values only.
        .WithEnvironment("Tenant__HmacSha256Enabled", "true")
        .WithEnvironment("Tenant__AccessKeys__0__Id", Constants.AppConfigurationHmacId)
        .WithEnvironment("Tenant__AccessKeys__0__Secret", Constants.AppConfigurationHmacSecret)
        .WithEnvironment("Tenant__AnonymousAuthEnabled", "true")
        .WithEnvironment("Authentication__Anonymous__AnonymousUserRole", "Owner"))
      .WithIconName("Settings");
}

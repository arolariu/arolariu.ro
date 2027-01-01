namespace LocalDevelopment.Identity;

using LocalDevelopment.Identity.Configuration;
using LocalDevelopment.Identity.Personas;

using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.HostFiltering;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

internal static class Program
{
  /// <summary>Runs the loopback-only local persona service.</summary>
  public static async Task Main(string[] args)
  {
    WebApplicationBuilder builder = WebApplication.CreateBuilder(args);
    WebApplication app = await BuildApplicationAsync(builder, expHandler: null, CancellationToken.None)
      .ConfigureAwait(false);
    await app.RunAsync().ConfigureAwait(false);
  }

  internal static async Task<WebApplication> BuildApplicationAsync(
    WebApplicationBuilder builder,
    HttpMessageHandler? expHandler,
    CancellationToken cancellationToken)
  {
    ArgumentNullException.ThrowIfNull(builder);
    string expUrl = builder.Configuration["EXP_PROXY_URL"]
      ?? throw new InvalidOperationException("EXP_PROXY_URL is required.");
    string swaggerOrigin = builder.Configuration["LOCAL_SWAGGER_ORIGIN"]
      ?? throw new InvalidOperationException("LOCAL_SWAGGER_ORIGIN is required.");

    // Refuse a non-loopback binding before any secret is fetched from exp.
    string? configuredUrls =
      builder.Configuration[WebHostDefaults.ServerUrlsKey]
      ?? builder.Configuration["ASPNETCORE_URLS"];
    LocalIdentityOptions.RequireLoopbackBinding(configuredUrls);

    using HttpClient exp = expHandler is null
      ? new HttpClient()
      : new HttpClient(expHandler, disposeHandler: false);
    exp.BaseAddress = new Uri(expUrl);
    exp.Timeout = TimeSpan.FromSeconds(10);
    LocalIdentityOptions options = await LocalIdentityOptions
      .LoadAsync(exp, swaggerOrigin, cancellationToken)
      .ConfigureAwait(false);

    builder.Services.AddCors(cors =>
      cors.AddDefaultPolicy(policy =>
        policy
          .WithOrigins(options.SwaggerOrigin)
          .WithMethods("GET")
          .AllowAnyHeader()));
    // A page on another origin can rebind its own hostname to 127.0.0.1 and then read /personas/{key}/token as
    // same-origin; serving only loopback names makes that rebound request fail before a token is minted.
    builder.Services.Configure<HostFilteringOptions>(filtering =>
      filtering.AllowedHosts = ["localhost", "127.0.0.1", "[::1]"]);
    builder.Services.AddSingleton(options);
    builder.Services.AddSingleton(TimeProvider.System);
    builder.Services.AddSingleton<DevelopmentTokenFactory>();

    WebApplication app = builder.Build();
    app.UseHostFiltering();
    app.UseCors();
    app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));
    app.MapGet(
      "/personas",
      () => DevelopmentPersonaCatalog.All.Select(persona => new
      {
        persona.Key,
        persona.DisplayName,
        persona.Subject,
        persona.UserIdentifier,
        persona.Role,
      }));
    app.MapGet(
      "/personas/{key}/token",
      (string key, DevelopmentTokenFactory factory, HttpResponse response) =>
      {
        response.Headers.CacheControl = "no-store";

        if (!DevelopmentPersonaCatalog.TryGet(
          key,
          out DevelopmentPersona? persona)
          || persona is null)
        {
          return Results.NotFound();
        }

        return Results.Ok(new
        {
          persona = persona.Key,
          token = factory.Create(persona),
        });
      });

    return app;
  }
}

namespace LocalDevelopment.Identity.Tests;

using System.IdentityModel.Tokens.Jwt;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Executes real Minimal API route delegates without opening a listening socket.</summary>
[TestClass]
public sealed class LocalIdentityEndpointTests
{
  /// <summary>Verifies the readiness response remains the same JSON contract.</summary>
  [TestMethod]
  public async Task Health_Always_ReturnsHealthyJson()
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    DefaultHttpContext context = await fixture.InvokeAsync("/health");
    Assert.AreEqual(200, context.Response.StatusCode);
    using JsonDocument json = ReadBody(context);
    Assert.AreEqual("healthy", json.RootElement.GetProperty("status").GetString());
    Assert.AreEqual(1, json.RootElement.EnumerateObject().Count());
  }

  /// <summary>Verifies all persona fields and catalog order remain stable.</summary>
  [TestMethod]
  public async Task Personas_Always_ReturnsFixedCatalogShape()
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    using JsonDocument json = ReadBody(await fixture.InvokeAsync("/personas"));
    JsonElement[] personas = json.RootElement.EnumerateArray().ToArray();
    Assert.HasCount(4, personas);
    CollectionAssert.AreEqual(new[] { "alice", "bob", "charlie", "dmitryi" },
      personas.Select(persona => persona.GetProperty("key").GetString()).ToArray());
    foreach (JsonElement persona in personas)
    {
      CollectionAssert.AreEquivalent(new[] { "key", "displayName", "subject", "userIdentifier", "role" },
        persona.EnumerateObject().Select(property => property.Name).ToArray());
      Assert.AreEqual("user", persona.GetProperty("role").GetString());
    }
  }

  /// <summary>Verifies signed token response shape and no-store without changing claims.</summary>
  [TestMethod]
  [DataRow("alice")]
  [DataRow("bob")]
  [DataRow("charlie")]
  [DataRow("dmitryi")]
  public async Task Token_KnownPersona_ReturnsSignedTokenAndNoStore(string key)
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    DefaultHttpContext context = await fixture.InvokeAsync("/personas/{key}/token", key);
    Assert.AreEqual(200, context.Response.StatusCode);
    Assert.AreEqual("no-store", context.Response.Headers.CacheControl.ToString());
    using JsonDocument json = ReadBody(context);
    Assert.AreEqual(key, json.RootElement.GetProperty("persona").GetString());
    Assert.AreEqual(2, json.RootElement.EnumerateObject().Count());
    JwtSecurityToken token = new JwtSecurityTokenHandler().ReadJwtToken(json.RootElement.GetProperty("token").GetString());
    Assert.AreEqual($"{key}@arolariu.ro", token.Subject);
    Assert.AreEqual("HS256", token.Header.Alg);
    Assert.AreEqual("issuer", token.Issuer);
    CollectionAssert.AreEqual(new[] { "audience" }, token.Audiences.ToArray());
    Assert.AreEqual(TimeSpan.FromHours(8), token.ValidTo - token.ValidFrom);
  }

  /// <summary>Verifies unknown personas stay uncached and return not found.</summary>
  [TestMethod]
  public async Task Token_UnknownPersona_ReturnsNotFoundAndNoStore()
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    DefaultHttpContext context = await fixture.InvokeAsync("/personas/{key}/token", "unknown");
    Assert.AreEqual(404, context.Response.StatusCode);
    Assert.AreEqual("no-store", context.Response.Headers.CacheControl.ToString());
  }

  /// <summary>Verifies the configured Swagger origin is the only CORS origin.</summary>
  [TestMethod]
  public async Task Cors_Startup_PreservesOriginMethodAndHeaderPolicy()
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    CorsOptions options = fixture.Application.Services.GetRequiredService<IOptions<CorsOptions>>().Value;
    CorsPolicy policy = options.GetPolicy(options.DefaultPolicyName)
      ?? throw new InvalidOperationException("CORS policy is required.");
    CollectionAssert.AreEqual(new[] { "http://localhost:5000" }, policy.Origins.ToArray());
    CollectionAssert.AreEqual(new[] { "GET" }, policy.Methods.ToArray());
    Assert.IsTrue(policy.AllowAnyHeader);
    Assert.IsFalse(policy.AllowAnyOrigin);
  }

  /// <summary>Verifies a hostname rebound to loopback by a web page cannot read persona tokens: only loopback names are served.</summary>
  [TestMethod]
  [DataRow("evil.example", true)]
  [DataRow("evil.example:5011", true)]
  [DataRow("localhost.evil.example", true)]
  [DataRow("10.0.0.5:5011", true)]
  [DataRow("localhost:5011", false)]
  [DataRow("127.0.0.1:5011", false)]
  [DataRow("[::1]:5011", false)]
  public async Task Requests_WithAHostHeader_AreServedOnlyForLoopbackNames(string host, bool rejected)
  {
    await using IdentityApplication fixture = await IdentityApplication.CreateAsync();
    RequestDelegate pipeline = ((IApplicationBuilder)fixture.Application).Build();
    var context = new DefaultHttpContext { RequestServices = fixture.Application.Services };
    context.Request.Method = "GET";
    context.Request.Path = "/personas/alice/token";
    context.Request.Host = new HostString(host);
    context.Response.Body = new MemoryStream();

    await pipeline(context);

    Assert.AreEqual(rejected, context.Response.StatusCode == 400);
  }

  private static JsonDocument ReadBody(DefaultHttpContext context)
  {
    context.Response.Body.Position = 0;
    return JsonDocument.Parse(context.Response.Body);
  }

  private sealed class IdentityApplication : IAsyncDisposable
  {
    private readonly StubExpHandler expHandler;
    internal WebApplication Application { get; }

    private IdentityApplication(WebApplication application, StubExpHandler expHandler)
    {
      Application = application;
      this.expHandler = expHandler;
    }

    internal static async Task<IdentityApplication> CreateAsync()
    {
      WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions
      {
        Args = [],
        EnvironmentName = "Development",
      });
      builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
      {
        ["EXP_PROXY_URL"] = "http://localhost:5002",
        ["LOCAL_SWAGGER_ORIGIN"] = "http://localhost:5000",
        ["urls"] = "http://localhost:5011",
      });
      var handler = new StubExpHandler(StubExpHandler.ValidJwtValues);
      WebApplication application = await global::LocalDevelopment.Identity.Program
        .BuildApplicationAsync(builder, handler, CancellationToken.None);
      return new IdentityApplication(application, handler);
    }

    internal async Task<DefaultHttpContext> InvokeAsync(string route, string? key = null)
    {
      RouteEndpoint endpoint = ((IEndpointRouteBuilder)Application).DataSources
        .SelectMany(source => source.Endpoints).OfType<RouteEndpoint>()
        .Single(candidate => candidate.RoutePattern.RawText == route);
      var context = new DefaultHttpContext { RequestServices = Application.Services };
      context.Request.Method = "GET";
      context.Response.Body = new MemoryStream();
      if (key is not null) { context.Request.RouteValues["key"] = key; }
      context.SetEndpoint(endpoint);
      RequestDelegate handler = endpoint.RequestDelegate
        ?? throw new InvalidOperationException("Route delegate is required.");
      await handler(context);
      return context;
    }
    public async ValueTask DisposeAsync()
    {
      await Application.DisposeAsync();
      expHandler.Dispose();
    }
  }
}

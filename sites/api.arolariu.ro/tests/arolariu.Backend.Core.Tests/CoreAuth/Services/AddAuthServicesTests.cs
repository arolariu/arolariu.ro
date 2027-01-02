namespace arolariu.Backend.Core.Tests.CoreAuth.Services;

using System;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

using arolariu.Backend.Common.Options;
using arolariu.Backend.Core.Auth.Brokers;
using arolariu.Backend.Core.Auth.Models;
using arolariu.Backend.Core.Auth.Modules;
using arolariu.Backend.Core.Tests.Shared.TestDoubles;

using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Tests covering authentication service registration and configuration logic in <see cref="WebApplicationBuilderExtensions.AddAuthServices"/>.
/// Naming follows the <c>MethodName_Condition_ExpectedResult</c> pattern per repository guidelines.
/// </summary>
[TestClass]
public sealed class AddAuthServicesTests
{
  /// <summary>Create a <see cref="WebApplicationBuilder"/> with injected fake options manager.</summary>
  private static WebApplicationBuilder CreateBuilderWithOptions(AzureOptions opts)
  {
    var builder = WebApplication.CreateBuilder();
    builder.Services.AddSingleton<IOptionsManager>(new FakeOptionsManager(opts));
    return builder;
  }

  /// <summary>Builds a deterministic set of local options for test scenarios.</summary>
  private static AzureOptions CreateOptions() => new()
  {
    SqlConnectionString = "Server=(localdb)\\MSSQLLocalDB;Database=Test;",
    JwtSecret = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEF", //40+ chars
    JwtIssuer = "issuer",
    JwtAudience = "aud"
  };

  /// <summary>Verifies that passing a null builder throws <see cref="ArgumentNullException"/>.</summary>
  [TestMethod]
  public void AddAuthServices_NullBuilder_Throws() => Assert.ThrowsExactly<ArgumentNullException>(() => WebApplicationBuilderExtensions.AddAuthServices(null!));

  /// <summary>Ensures identity core services and authorization services are registered.</summary>
  [TestMethod]
  public void AddAuthServices_RegistersCoreIdentityServices()
  {
    var builder = CreateBuilderWithOptions(CreateOptions());
    builder.AddAuthServices();
    using var provider = builder.Services.BuildServiceProvider();

    // DbContext
    var ctx = provider.GetService<AuthDbContext>();
    Assert.IsNotNull(ctx);

    // Identity managers
    Assert.IsNotNull(provider.GetService<UserManager<AuthenticatedUser>>());
    Assert.IsNotNull(provider.GetService<SignInManager<AuthenticatedUser>>());
    Assert.IsNotNull(provider.GetService<RoleManager<AuthenticatedUserRole>>());

    // Authorization services
    Assert.IsNotNull(provider.GetService<IAuthorizationService>());
  }

  /// <summary>Validates password, user, and general identity option configuration.</summary>
  [TestMethod]
  public void AddAuthServices_ConfiguresIdentityOptions()
  {
    var builder = CreateBuilderWithOptions(CreateOptions());
    builder.AddAuthServices();
    using var provider = builder.Services.BuildServiceProvider();
    var identityOpts = provider.GetRequiredService<IOptions<IdentityOptions>>().Value;

    Assert.IsTrue(identityOpts.Password.RequireNonAlphanumeric);
    Assert.IsTrue(identityOpts.Password.RequireDigit);
    Assert.IsTrue(identityOpts.Password.RequireLowercase);
    Assert.IsTrue(identityOpts.Password.RequireUppercase);
    Assert.AreEqual(16, identityOpts.Password.RequiredLength);

    Assert.IsTrue(identityOpts.User.RequireUniqueEmail);
  }

  /// <summary>Ensures JWT bearer is set as the default authentication scheme.</summary>
  [TestMethod]
  public async Task AddAuthServices_SetsJwtBearerAsDefaultScheme()
  {
    var builder = CreateBuilderWithOptions(CreateOptions());
    builder.AddAuthServices();
    using var provider = builder.Services.BuildServiceProvider();
    var schemeProvider = provider.GetRequiredService<IAuthenticationSchemeProvider>();
    var defaultScheme = (await schemeProvider.GetDefaultAuthenticateSchemeAsync().ConfigureAwait(false))?.Name;

    Assert.AreEqual(JwtBearerDefaults.AuthenticationScheme, defaultScheme);
  }

  /// <summary>Verifies JWT validation uses dynamic delegates for key, issuer, and audience resolution.</summary>
  [TestMethod]
  public void AddAuthServices_ConfiguresJwtBearerValidationParameters()
  {
    var builder = CreateBuilderWithOptions(CreateOptions());
    builder.AddAuthServices();
    using var provider = builder.Services.BuildServiceProvider();
    var jwtOptions = provider
    .GetRequiredService<IOptionsMonitor<JwtBearerOptions>>()
    .Get(JwtBearerDefaults.AuthenticationScheme);

    // Dynamic delegates are configured for key, issuer, and audience resolution
    Assert.IsNotNull(jwtOptions.TokenValidationParameters.IssuerSigningKeyResolver);
    Assert.IsNotNull(jwtOptions.TokenValidationParameters.IssuerValidator);
    Assert.IsNotNull(jwtOptions.TokenValidationParameters.AudienceValidator);
    Assert.IsTrue(jwtOptions.TokenValidationParameters.ValidateIssuerSigningKey);
    Assert.IsTrue(jwtOptions.TokenValidationParameters.ValidateLifetime);
  }

  /// <summary>Checks application cookie configuration (HttpOnly, sliding expiration, custom name).</summary>
  [TestMethod]
  public void AddAuthServices_ConfiguresApplicationCookie()
  {
    var builder = CreateBuilderWithOptions(CreateOptions());
    builder.AddAuthServices();
    using var provider = builder.Services.BuildServiceProvider();

    // Identity uses IdentityConstants.ApplicationScheme for app cookie
    var cookieOpts = provider
    .GetRequiredService<IOptionsMonitor<CookieAuthenticationOptions>>()
    .Get(IdentityConstants.ApplicationScheme);

    Assert.IsTrue(cookieOpts.Cookie.HttpOnly);
    Assert.IsTrue(cookieOpts.SlidingExpiration);
    Assert.AreEqual("auth-arolariu-ro", cookieOpts.Cookie.Name);
    Assert.IsTrue(cookieOpts.ExpireTimeSpan.TotalMinutes is <= 30.1 and >= 29.9);
  }

  /// <summary>
  /// Builds the auth services over a real <see cref="CloudOptionsManager"/> so that a swap through the provider's own
  /// options cache (what the exp refresh service does) is the only way the values can change.
  /// </summary>
  private static ServiceProvider BuildLiveProvider(AzureOptions initial, ILoggerProvider? loggerProvider = null)
  {
    var builder = WebApplication.CreateBuilder();
    if (loggerProvider is not null)
    {
      builder.Logging.AddProvider(loggerProvider);
    }

    builder.Services.Configure<AzureOptions>(options => Copy(initial, options));
    builder.Services.AddSingleton<IOptionsManager, CloudOptionsManager>();
    builder.AddAuthServices();
    return builder.Services.BuildServiceProvider();
  }

  private sealed class CapturingLoggerProvider : ILoggerProvider
  {
    private readonly System.Collections.Concurrent.ConcurrentQueue<string> _messages = new();

    internal string[] Messages => [.. _messages];

    public ILogger CreateLogger(string categoryName) => new CapturingLogger(_messages);

    public void Dispose()
    {
    }

    private sealed class CapturingLogger(System.Collections.Concurrent.ConcurrentQueue<string> sink) : ILogger
    {
      public IDisposable? BeginScope<TState>(TState state)
        where TState : notnull => null;

      public bool IsEnabled(LogLevel logLevel) => true;

      public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
        sink.Enqueue(formatter(state, exception));
    }
  }

  private static void Copy(AzureOptions from, AzureOptions to)
  {
    to.SqlConnectionString = from.SqlConnectionString;
    to.JwtSecret = from.JwtSecret;
    to.JwtIssuer = from.JwtIssuer;
    to.JwtAudience = from.JwtAudience;
  }

  private static void Swap(ServiceProvider provider, AzureOptions refreshed)
  {
    var cache = provider.GetRequiredService<IOptionsMonitorCache<AzureOptions>>();
    lock (cache)
    {
      cache.TryRemove(Options.DefaultName);
      cache.TryAdd(Options.DefaultName, refreshed);
    }
  }

  private static TokenValidationParameters ValidationParameters(ServiceProvider provider) => provider
    .GetRequiredService<IOptionsMonitor<JwtBearerOptions>>()
    .Get(JwtBearerDefaults.AuthenticationScheme)
    .TokenValidationParameters;

  private static string? SigningSecret(TokenValidationParameters parameters)
  {
    var key = parameters.IssuerSigningKeyResolver("token", null!, "kid", parameters).OfType<SymmetricSecurityKey>().SingleOrDefault();
    return key is null ? null : Encoding.UTF8.GetString(key.Key);
  }

  /// <summary>A secret rotated in exp reaches token validation without a restart.</summary>
  [TestMethod]
  public void AddAuthServices_RotatedJwtSecret_IsReadWithoutRestart()
  {
    using var provider = BuildLiveProvider(CreateOptions());
    var parameters = ValidationParameters(provider);
    Assert.AreEqual(CreateOptions().JwtSecret, SigningSecret(parameters));

    var rotated = CreateOptions();
    rotated.JwtSecret = "rotated-secret-0123456789-abcdefghijklmnopqrstuvwxyz";
    Swap(provider, rotated);

    Assert.AreEqual(rotated.JwtSecret, SigningSecret(parameters));
    Assert.AreNotEqual(CreateOptions().JwtSecret, SigningSecret(parameters));
  }

  /// <summary>An issuer changed in exp is the one tokens are validated against, and the old one is rejected.</summary>
  [TestMethod]
  public void AddAuthServices_RotatedIssuer_IsReadWithoutRestart()
  {
    using var provider = BuildLiveProvider(CreateOptions());
    var parameters = ValidationParameters(provider);
    Assert.AreEqual("issuer", parameters.IssuerValidator("issuer", null!, parameters));

    var rotated = CreateOptions();
    rotated.JwtIssuer = "issuer-2";
    Swap(provider, rotated);

    Assert.AreEqual("issuer-2", parameters.IssuerValidator("issuer-2", null!, parameters));
    Assert.ThrowsExactly<SecurityTokenInvalidIssuerException>(() => parameters.IssuerValidator("issuer", null!, parameters));
  }

  /// <summary>An audience changed in exp is the one tokens are validated against, and the old one is rejected.</summary>
  [TestMethod]
  public void AddAuthServices_RotatedAudience_IsReadWithoutRestart()
  {
    using var provider = BuildLiveProvider(CreateOptions());
    var parameters = ValidationParameters(provider);
    Assert.IsTrue(parameters.AudienceValidator(["aud"], null!, parameters));

    var rotated = CreateOptions();
    rotated.JwtAudience = "aud-2";
    Swap(provider, rotated);

    Assert.IsTrue(parameters.AudienceValidator(["aud-2"], null!, parameters));
    Assert.IsFalse(parameters.AudienceValidator(["aud"], null!, parameters));
  }

  /// <summary>A rejected issuer or audience is logged as a category, never with the configured or the supplied value.</summary>
  [TestMethod]
  public void AddAuthServices_RejectedIssuerAndAudience_LogNoValues()
  {
    using var logs = new CapturingLoggerProvider();
    var options = CreateOptions();
    options.JwtIssuer = "expected-issuer-abc";
    options.JwtAudience = "expected-audience-abc";
    using var provider = BuildLiveProvider(options, logs);
    var parameters = ValidationParameters(provider);

    Assert.ThrowsExactly<SecurityTokenInvalidIssuerException>(() => parameters.IssuerValidator("supplied-issuer-xyz", null!, parameters));
    Assert.IsFalse(parameters.AudienceValidator(["supplied-audience-xyz"], null!, parameters));

    var text = string.Join("\n", logs.Messages);
    Assert.Contains("issuer validation failed", text, StringComparison.OrdinalIgnoreCase);
    Assert.Contains("audience validation failed", text, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("expected-issuer-abc", text, StringComparison.Ordinal);
    Assert.DoesNotContain("expected-audience-abc", text, StringComparison.Ordinal);
    Assert.DoesNotContain("supplied-issuer-xyz", text, StringComparison.Ordinal);
    Assert.DoesNotContain("supplied-audience-xyz", text, StringComparison.Ordinal);
  }

  /// <summary>An empty secret still yields no signing keys, so every token is rejected rather than accepted unsigned.</summary>
  [TestMethod]
  public void AddAuthServices_EmptySecret_StillReturnsNoKeys()
  {
    var options = CreateOptions();
    options.JwtSecret = string.Empty;
    using var provider = BuildLiveProvider(options);

    Assert.IsNull(SigningSecret(ValidationParameters(provider)));
  }

  /// <summary>A SQL connection string changed in exp is used by the next identity database context.</summary>
  [TestMethod]
  public void AddAuthServices_RotatedSqlConnectionString_IsUsedByNewContexts()
  {
    using var provider = BuildLiveProvider(CreateOptions());

    // EF normalizes the connection string, so the database name is compared as its normalized "Initial Catalog" part.
    using (var scope = provider.CreateScope())
    {
      var before = scope.ServiceProvider.GetRequiredService<AuthDbContext>().Database.GetConnectionString();
      Assert.Contains("Initial Catalog=Test;", before!, StringComparison.Ordinal);
    }

    var rotated = CreateOptions();
    rotated.SqlConnectionString = "Server=(localdb)\\MSSQLLocalDB;Database=Rotated;";
    Swap(provider, rotated);

    using var nextScope = provider.CreateScope();
    var after = nextScope.ServiceProvider.GetRequiredService<AuthDbContext>().Database.GetConnectionString();
    Assert.Contains("Initial Catalog=Rotated;", after!, StringComparison.Ordinal);
  }
}

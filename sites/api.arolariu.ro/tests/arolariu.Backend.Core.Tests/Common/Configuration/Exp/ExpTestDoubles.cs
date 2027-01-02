namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

/// <summary>An <see cref="IExpConfigClient"/> whose answers the test sets directly.</summary>
internal sealed class FakeExpClient : IExpConfigClient
{
  internal ExpDocument RunTime { get; set; } = ExpTestData.Document(ExpTestData.RunTimeValues());

  internal ExpDocument BuildTime { get; set; } = ExpTestData.Document(ExpTestData.BuildTimeValues());

  internal bool PingResult { get; set; } = true;

  internal Exception? PingThrow { get; set; }

  internal Exception? Throw { get; set; }

  public Task<ExpDocument> GetRunTimeAsync(string label, CancellationToken ct) =>
    Throw is null ? Task.FromResult(RunTime) : Task.FromException<ExpDocument>(Throw);

  public Task<ExpDocument> GetBuildTimeAsync(string label, CancellationToken ct) => Task.FromResult(BuildTime);

  public Task<bool> PingAsync(CancellationToken ct) =>
    PingThrow is null ? Task.FromResult(PingResult) : Task.FromException<bool>(PingThrow);
}

/// <summary>Builders for the values a healthy exp serves, so each test states only what it changes.</summary>
internal static class ExpTestData
{
  internal static Dictionary<string, string> RunTimeValues() => new()
  {
    ["Auth:JWT:Secret"] = "old-secret",
    ["Auth:JWT:Issuer"] = "issuer",
    ["Auth:JWT:Audience"] = "audience",
    ["Identity:Tenant:Id"] = "tenant",
    ["Endpoints:Database:SQL"] = "sql",
    ["Endpoints:Database:NoSQL"] = "nosql",
    ["Endpoints:Storage:Blob"] = "blob",
    ["Endpoints:AI:OCR"] = "ocr",
    ["Endpoints:AI:OCR:Key"] = "ocr-key",
  };

  internal static Dictionary<string, string> BuildTimeValues() => new()
  {
    ["Endpoints:Observability:Telemetry"] = "telemetry",
  };

  internal static ExpDocument Document(IReadOnlyDictionary<string, string> values, int intervalSeconds = 300) =>
    new(ExpReadOutcome.Ok, values, intervalSeconds, [], null);

  /// <summary>The merged startup values the refresh service compares build-time documents against.</summary>
  internal static Dictionary<string, string> StartupValues()
  {
    var values = RunTimeValues();
    foreach (var (key, value) in BuildTimeValues())
    {
      values[key] = value;
    }

    return values;
  }
}

/// <summary>A real options monitor and cache, built the way the host builds them, seeded from <see cref="ExpTestData.StartupValues"/>.</summary>
internal sealed class OptionsHarness : IDisposable
{
  private readonly ServiceProvider _provider;

  internal OptionsHarness()
  {
    Live = new ExpLiveValues(ExpTestData.StartupValues());
    var services = new ServiceCollection();
    services.AddSingleton(Live);
    services.AddOptions<AzureOptions>().Configure<ExpLiveValues>((options, live) => ExpKeys.Apply(options, live.Current));
    _provider = services.BuildServiceProvider();
    Monitor = _provider.GetRequiredService<IOptionsMonitor<AzureOptions>>();
    Cache = _provider.GetRequiredService<IOptionsMonitorCache<AzureOptions>>();
  }

  internal ExpLiveValues Live { get; }

  internal IOptionsMonitor<AzureOptions> Monitor { get; }

  internal IOptionsMonitorCache<AzureOptions> Cache { get; }

  public void Dispose() => _provider.Dispose();
}

/// <summary>An <see cref="ILogger{TCategoryName}"/> that keeps every formatted message for assertions.</summary>
/// <typeparam name="T">The category type.</typeparam>
internal sealed class ListLogger<T> : ILogger<T>
{
  internal List<string> Messages { get; } = [];

  public IDisposable? BeginScope<TState>(TState state)
    where TState : notnull => null;

  public bool IsEnabled(LogLevel logLevel) => true;

  public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
  {
    ArgumentNullException.ThrowIfNull(formatter);
    Messages.Add(formatter(state, exception));
  }
}

namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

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

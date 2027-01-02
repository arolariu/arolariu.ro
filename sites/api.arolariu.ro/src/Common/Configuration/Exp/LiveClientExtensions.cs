namespace arolariu.Backend.Common.Configuration.Exp;

using System;

using arolariu.Backend.Common.Http;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

/// <summary>Registers <see cref="ILiveClient{T}"/> holders.</summary>
public static class LiveClientExtensions
{
  /// <summary>How long a replaced client stays alive: the longest request budget plus a minute of slack.</summary>
  private static readonly TimeSpan DefaultDisposeGrace = RequestCancellation.AnalysisWriteBudget + TimeSpan.FromMinutes(1);

  /// <summary>
  /// Registers a singleton <see cref="ILiveClient{T}"/> that rebuilds <typeparamref name="T"/> when its fingerprint changes.
  /// </summary>
  /// <typeparam name="T">The SDK client type.</typeparam>
  /// <param name="services">The service collection to add the holder to.</param>
  /// <param name="fingerprint">Derives, from the options, the text that identifies the values the client is built from. It is compared, never logged.</param>
  /// <param name="factory">Builds a client from the options.</param>
  /// <param name="disposeGrace">How long a replaced client stays usable before it is disposed; defaults to just over the longest request budget.</param>
  /// <returns>The same collection, for chaining.</returns>
  /// <remarks>The <see cref="IOptionsManager"/> and a logger must already be registered.</remarks>
  public static IServiceCollection AddLiveClient<T>(
    this IServiceCollection services,
    Func<ApplicationOptions, string> fingerprint,
    Func<ApplicationOptions, T> factory,
    TimeSpan? disposeGrace = null)
    where T : class
  {
    ArgumentNullException.ThrowIfNull(services);
    ArgumentNullException.ThrowIfNull(fingerprint);
    ArgumentNullException.ThrowIfNull(factory);

    return services.AddSingleton<ILiveClient<T>>(serviceProvider => new LiveClient<T>(
      serviceProvider.GetRequiredService<IOptionsManager>(),
      fingerprint,
      factory,
      disposeGrace ?? DefaultDisposeGrace,
      TimeProvider.System,
      serviceProvider.GetRequiredService<ILogger<LiveClient<T>>>()));
  }
}

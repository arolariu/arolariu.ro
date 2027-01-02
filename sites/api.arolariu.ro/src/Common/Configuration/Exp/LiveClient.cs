namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Diagnostics.CodeAnalysis;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Http;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

/// <summary>
/// Supplies the SDK client that matches the configuration exp currently serves.
/// </summary>
/// <typeparam name="T">The SDK client type, for example a Cosmos or Azure OpenAI client.</typeparam>
/// <remarks>
/// Resolve this instead of the client itself wherever the client would otherwise be captured for the life of the process.
/// Read <see cref="Current"/> once per unit of work, for example when a scoped service is constructed, and keep that
/// reference for the unit; the next unit then gets a rebuilt client if exp changed the values the client was built from.
/// </remarks>
public interface ILiveClient<out T>
  where T : class
{
  /// <summary>Gets the client built from the configuration exp currently serves.</summary>
  /// <exception cref="InvalidOperationException">Thrown when no client could be built and none was built before.</exception>
  T Current { get; }
}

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

/// <summary>
/// Holds one client and replaces it when the fingerprint of the configuration it was built from changes.
/// </summary>
/// <typeparam name="T">The SDK client type.</typeparam>
/// <remarks>
/// <para>
/// Reads are lock-free while the fingerprint is unchanged. A change takes a lock so that requests arriving together share
/// one rebuild, and the replaced client is disposed only after a grace period so requests that already hold it can finish.
/// </para>
/// <para>
/// A failed rebuild keeps serving the previous client and is retried after a backoff rather than on every read. The log
/// names the client type and the exception type only, because a factory failure can echo the values it was given.
/// </para>
/// </remarks>
/// <param name="optionsManager">The source of the live options.</param>
/// <param name="fingerprintOf">Derives the fingerprint from the options.</param>
/// <param name="factory">Builds a client from the options.</param>
/// <param name="disposeGrace">How long a replaced client stays usable.</param>
/// <param name="time">The clock that schedules retirement and measures the retry backoff.</param>
/// <param name="logger">The logger for rebuilds and failed rebuilds.</param>
internal sealed class LiveClient<T>(
  IOptionsManager optionsManager,
  Func<ApplicationOptions, string> fingerprintOf,
  Func<ApplicationOptions, T> factory,
  TimeSpan disposeGrace,
  TimeProvider time,
  ILogger<LiveClient<T>> logger) : ILiveClient<T>, IDisposable
  where T : class
{
  private static readonly TimeSpan RetryBackoff = TimeSpan.FromSeconds(30);

  private readonly Lock _gate = new();
  private readonly CancellationTokenSource _shutdown = new();
  private volatile Entry? _entry;
  private string? _failedFingerprint;
  private DateTimeOffset _retryAfter;
  private int _disposed;

  private sealed record Entry(string Fingerprint, T Client);

  /// <inheritdoc />
  public T Current
  {
    get
    {
      ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) == 1, this);

      var options = optionsManager.GetApplicationOptions();
      var fingerprint = fingerprintOf(options);
      var entry = _entry;

      return entry is not null && string.Equals(entry.Fingerprint, fingerprint, StringComparison.Ordinal)
        ? entry.Client
        : Rebuild();
    }
  }

  /// <summary>Disposes the current client and every replaced client still waiting out its grace period.</summary>
  public void Dispose()
  {
    if (Interlocked.Exchange(ref _disposed, 1) == 1)
    {
      return;
    }

    // Taking the gate waits out a rebuild in flight, so the client it is about to publish is disposed here rather than leaked.
    lock (_gate)
    {
      // Cancelling makes each pending retirement dispose its client now instead of after the grace period.
      _shutdown.Cancel();
      _shutdown.Dispose();
      (_entry?.Client as IDisposable)?.Dispose();
    }
  }

  private T Rebuild()
  {
    lock (_gate)
    {
      ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) == 1, this);

      // The options captured before waiting for the gate may already have been replaced by a caller that got here first.
      var options = optionsManager.GetApplicationOptions();
      var fingerprint = fingerprintOf(options);

      var previous = _entry;
      if (previous is not null && string.Equals(previous.Fingerprint, fingerprint, StringComparison.Ordinal))
      {
        return previous.Client;
      }

      if (previous is not null
        && string.Equals(_failedFingerprint, fingerprint, StringComparison.Ordinal)
        && time.GetUtcNow() < _retryAfter)
      {
        return previous.Client;
      }

      T created;
      try
      {
        created = factory(options);
      }
      catch (Exception ex) when (previous is not null)
      {
        _failedFingerprint = fingerprint;
        _retryAfter = time.GetUtcNow() + RetryBackoff;
        logger.LogLiveClientRebuildFailed(typeof(T).Name, ex.GetType().Name);
        return previous.Client;
      }

      _entry = new Entry(fingerprint, created);
      _failedFingerprint = null;

      if (previous is not null)
      {
        logger.LogLiveClientRebuilt(typeof(T).Name);
        _ = RetireAsync(previous.Client);
      }

      return created;
    }
  }

  [SuppressMessage("Design", "CA1031:Do not catch general exception types",
    Justification = "Retirement runs unobserved; a client that throws on Dispose must be logged, not left as an unobserved task exception.")]
  private async Task RetireAsync(T client)
  {
    try
    {
      await Task.Delay(disposeGrace, time, _shutdown.Token).ConfigureAwait(false);
    }
    catch (OperationCanceledException)
    {
      // The host is shutting down; dispose now.
    }

    try
    {
      (client as IDisposable)?.Dispose();
    }
    catch (Exception ex)
    {
      logger.LogLiveClientDisposeFailed(typeof(T).Name, ex.GetType().Name);
    }
  }
}

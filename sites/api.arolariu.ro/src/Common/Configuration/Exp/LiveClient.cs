namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Concurrent;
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
/// Read <see cref="Current"/> once per short unit of work, for example a request, and keep that reference for the unit; the
/// next unit then gets a rebuilt client if exp changed the values the client was built from. A replaced client stays usable
/// for a grace period that covers the longest request. A unit of work that can run longer, such as a queue job that
/// renews its message for as long as it takes, must <see cref="Acquire"/> a lease instead and dispose it when the unit ends.
/// </remarks>
public interface ILiveClient<out T>
  where T : class
{
  /// <summary>Gets the client built from the configuration exp currently serves.</summary>
  /// <exception cref="InvalidOperationException">Thrown when no client could be built and none was built before.</exception>
  T Current { get; }

  /// <summary>
  /// Gets the current client and keeps it alive until the lease is disposed, however long that takes.
  /// </summary>
  /// <returns>A lease over the client; dispose it when the unit of work that uses the client ends.</returns>
  /// <exception cref="InvalidOperationException">Thrown when no client could be built and none was built before.</exception>
  IClientLease<T> Acquire();
}

/// <summary>A hold on one client that keeps a replaced client from being disposed while a long unit of work still uses it.</summary>
/// <typeparam name="T">The SDK client type.</typeparam>
public interface IClientLease<out T> : IDisposable
  where T : class
{
  /// <summary>Gets the leased client; it stays usable until the lease is disposed.</summary>
  T Client { get; }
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
/// one rebuild. The replaced client is disposed after a grace period so requests that already hold it can finish, and not
/// before every lease on it has been released, so a long unit of work never loses its client mid-way. Shutdown disposes the
/// current client and every replaced client, leased or not, so a lease that is never released cannot outlive the host.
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

  // Replaced clients not yet disposed, so shutdown can reach one that a lease kept alive past its grace period.
  private readonly ConcurrentDictionary<Entry, byte> _replaced = new();
  private string? _failedFingerprint;
  private DateTimeOffset _retryAfter;
  private int _disposed;

  /// <summary>One built client, how many units of work lease it, and whether it may be disposed yet.</summary>
  private sealed class Entry(string fingerprint, T client)
  {
    private readonly Lock _lock = new();
    private int _leases;
    private bool _retired;
    private bool _disposed;

    internal string Fingerprint { get; } = fingerprint;

    internal T Client { get; } = client;

    /// <summary>Takes a lease unless the client was already disposed, in which case the caller must resolve a newer client.</summary>
    internal bool TryAcquire()
    {
      lock (_lock)
      {
        if (_disposed)
        {
          return false;
        }

        _leases++;
        return true;
      }
    }

    /// <summary>Releases a lease; returns <see langword="true"/> when the caller must now dispose the client.</summary>
    internal bool Release()
    {
      lock (_lock)
      {
        _leases--;
        return _retired && _leases == 0 && ClaimDisposal();
      }
    }

    /// <summary>
    /// Marks the client as replaced; returns <see langword="true"/> when the caller must now dispose it, which is when no lease holds it
    /// or when <paramref name="force"/> is set because the host is shutting down.
    /// </summary>
    internal bool Retire(bool force)
    {
      lock (_lock)
      {
        _retired = true;
        return (force || _leases == 0) && ClaimDisposal();
      }
    }

    private bool ClaimDisposal()
    {
      if (_disposed)
      {
        return false;
      }

      _disposed = true;
      return true;
    }
  }

  private sealed class Lease(LiveClient<T> owner, Entry entry) : IClientLease<T>
  {
    private int _released;

    public T Client => entry.Client;

    public void Dispose()
    {
      if (Interlocked.Exchange(ref _released, 1) == 0)
      {
        owner.Release(entry);
      }
    }
  }

  /// <inheritdoc />
  public T Current => Resolve().Client;

  /// <inheritdoc />
  public IClientLease<T> Acquire()
  {
    while (true)
    {
      // An entry is disposed only after it was replaced, so a refused lease means a newer entry exists to resolve.
      var entry = Resolve();
      if (entry.TryAcquire())
      {
        return new Lease(this, entry);
      }
    }
  }

  private Entry Resolve()
  {
    ObjectDisposedException.ThrowIf(Volatile.Read(ref _disposed) == 1, this);

    var options = optionsManager.GetApplicationOptions();
    var fingerprint = fingerprintOf(options);
    var entry = _entry;

    return entry is not null && string.Equals(entry.Fingerprint, fingerprint, StringComparison.Ordinal)
      ? entry
      : Rebuild();
  }

  private void Release(Entry entry)
  {
    if (entry.Release())
    {
      DisposeReplaced(entry);
    }
  }

  private void DisposeReplaced(Entry entry)
  {
    _replaced.TryRemove(entry, out _);
    DisposeClient(entry.Client);
  }

  /// <summary>Disposes the current client and every replaced client, whether it is waiting out its grace period or still leased.</summary>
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
      if (_entry is { } current && current.Retire(force: true))
      {
        DisposeClient(current.Client);
      }

      // A replaced client whose grace ended while a lease held it is no longer waiting on a timer, so it is disposed here.
      foreach (var replaced in _replaced.Keys)
      {
        if (replaced.Retire(force: true))
        {
          DisposeReplaced(replaced);
        }
      }
    }
  }

  private Entry Rebuild()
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
        return previous;
      }

      if (previous is not null
        && string.Equals(_failedFingerprint, fingerprint, StringComparison.Ordinal)
        && time.GetUtcNow() < _retryAfter)
      {
        return previous;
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
        return previous;
      }

      var entry = new Entry(fingerprint, created);
      _entry = entry;
      _failedFingerprint = null;

      if (previous is not null)
      {
        logger.LogLiveClientRebuilt(typeof(T).Name);
        _replaced.TryAdd(previous, 0);
        _ = RetireAsync(previous);
      }

      return entry;
    }
  }

  /// <summary>Waits out the grace period, then disposes the replaced client unless a unit of work still leases it.</summary>
  private async Task RetireAsync(Entry entry)
  {
    var shuttingDown = false;
    try
    {
      await Task.Delay(disposeGrace, time, _shutdown.Token).ConfigureAwait(false);
    }
    catch (OperationCanceledException)
    {
      // The host is shutting down; dispose now, leases or not.
      shuttingDown = true;
    }

    if (entry.Retire(force: shuttingDown))
    {
      DisposeReplaced(entry);
    }
  }

  [SuppressMessage("Design", "CA1031:Do not catch general exception types",
    Justification = "Retirement runs unobserved; a client that throws on Dispose must be logged, not left as an unobserved task exception.")]
  private void DisposeClient(T client)
  {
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

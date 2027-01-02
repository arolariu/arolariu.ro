namespace arolariu.Backend.Core.Tests.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;

using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>Tests for <see cref="LiveClient{T}"/>, the holder that rebuilds an SDK client when its configuration changes.</summary>
[TestClass]
public sealed class LiveClientTests
{
  private static readonly TimeSpan LongGrace = TimeSpan.FromMinutes(10);

  private static void ChangeNoSql(OptionsHarness harness, string value)
  {
    var next = new Dictionary<string, string>(harness.Live.Current, StringComparer.Ordinal) { ["Endpoints:Database:NoSQL"] = value };
    harness.Live.Publish(next);
    harness.Cache.TryRemove(Options.DefaultName);
  }

  private static LiveClient<TestClient> Create(
    OptionsHarness harness,
    Func<ApplicationOptions, TestClient> factory,
    ListLogger<LiveClient<TestClient>>? logger = null,
    TimeSpan? grace = null,
    TimeProvider? time = null) => new(
      new CloudOptionsManager(harness.Monitor),
      options => options.NoSqlConnectionString,
      factory,
      grace ?? LongGrace,
      time ?? TimeProvider.System,
      logger ?? new ListLogger<LiveClient<TestClient>>());

  /// <summary>Repeated reads while the fingerprint is unchanged must not build new clients.</summary>
  [TestMethod]
  public void Current_UnchangedFingerprint_ReturnsSameInstance()
  {
    using var harness = new OptionsHarness();
    var built = 0;
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, Interlocked.Increment(ref built)));

    var first = live.Current;
    var second = live.Current;

    Assert.AreSame(first, second);
    Assert.AreEqual(1, built);
  }

  /// <summary>A changed value builds exactly one replacement, which later reads then share.</summary>
  [TestMethod]
  public void Current_ChangedFingerprint_RebuildsOnce()
  {
    using var harness = new OptionsHarness();
    var built = 0;
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, Interlocked.Increment(ref built)));
    var before = live.Current;

    ChangeNoSql(harness, "nosql-2");
    var after = live.Current;
    var again = live.Current;

    Assert.AreNotSame(before, after);
    Assert.AreEqual("nosql-2", after.Value);
    Assert.AreSame(after, again);
    Assert.AreEqual(2, built);
  }

  /// <summary>The replaced client stays usable while requests that already hold it finish, and is disposed afterwards.</summary>
  [TestMethod]
  public void Current_RebuildRetiresOldInstanceOnlyAfterGrace()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0), grace: TimeSpan.FromSeconds(2));
    var old = live.Current;

    ChangeNoSql(harness, "nosql-2");
    var replacement = live.Current;

    Assert.IsFalse(old.IsDisposed, "the old client must outlive the rebuild so in-flight requests can finish");
    Assert.IsTrue(SpinWait.SpinUntil(() => old.IsDisposed, TimeSpan.FromSeconds(15)), "the old client is disposed once the grace period passes");
    Assert.IsFalse(replacement.IsDisposed);
  }

  /// <summary>A replaced client whose Dispose throws is logged by type only and never leaves an unobserved exception behind.</summary>
  [TestMethod]
  public void Current_RetiredClientDisposeThrows_LogsTheExceptionTypeOnly()
  {
    using var harness = new OptionsHarness();
    var logger = new ListLogger<LiveClient<ThrowingClient>>();
    var built = 0;
    using var live = new LiveClient<ThrowingClient>(
      new CloudOptionsManager(harness.Monitor),
      options => options.NoSqlConnectionString,
      options => new ThrowingClient(throwsOnDispose: Interlocked.Increment(ref built) == 1),
      TimeSpan.FromMilliseconds(10),
      TimeProvider.System,
      logger);
    _ = live.Current;

    ChangeNoSql(harness, "nosql-2");
    _ = live.Current;

    Assert.IsTrue(SpinWait.SpinUntil(() => logger.Messages.Any(message => message.Contains("could not be disposed", StringComparison.Ordinal)), TimeSpan.FromSeconds(15)));
    var text = string.Join("\n", logger.Messages);
    Assert.Contains(nameof(ThrowingClient), text, StringComparison.Ordinal);
    Assert.Contains(nameof(InvalidOperationException), text, StringComparison.Ordinal);
    Assert.DoesNotContain("secret-in-the-message", text, StringComparison.Ordinal);
  }

  /// <summary>A failed rebuild keeps serving the old client and logs the client type without any value.</summary>
  [TestMethod]
  public void Current_FactoryThrowsAfterChange_KeepsOldClientAndLogs()
  {
    using var harness = new OptionsHarness();
    var logger = new ListLogger<LiveClient<TestClient>>();
    using var live = Create(
      harness,
      options => options.NoSqlConnectionString == "bad-secret-value" ? throw new InvalidOperationException("bad-secret-value is invalid") : new TestClient(options.NoSqlConnectionString, 0),
      logger);
    var old = live.Current;

    ChangeNoSql(harness, "bad-secret-value");

    Assert.AreSame(old, live.Current);
    Assert.IsFalse(old.IsDisposed);
    Assert.HasCount(1, logger.Messages);
    Assert.Contains(nameof(TestClient), logger.Messages[0], StringComparison.Ordinal);
    Assert.DoesNotContain("bad-secret-value", logger.Messages[0], StringComparison.Ordinal);
  }

  /// <summary>After a failed rebuild the factory is not called again on every read, only once the backoff has passed.</summary>
  [TestMethod]
  public void Current_FailedRebuild_IsRetriedOnlyAfterTheBackoff()
  {
    using var harness = new OptionsHarness();
    var time = new ManualTimeProvider();
    var attempts = 0;
    using var live = Create(
      harness,
      options =>
      {
        if (options.NoSqlConnectionString != "nosql")
        {
          Interlocked.Increment(ref attempts);
          throw new InvalidOperationException("rejected");
        }

        return new TestClient(options.NoSqlConnectionString, 0);
      },
      time: time);
    var old = live.Current;
    ChangeNoSql(harness, "nosql-2");

    _ = live.Current;
    _ = live.Current;
    Assert.AreEqual(1, attempts);

    time.Advance(TimeSpan.FromMinutes(1));
    Assert.AreSame(old, live.Current);
    Assert.AreEqual(2, attempts);
  }

  /// <summary>With no client to fall back on, a factory failure surfaces and the next read tries again.</summary>
  [TestMethod]
  public void Current_FactoryThrowsWithNoClient_Throws()
  {
    using var harness = new OptionsHarness();
    var attempts = 0;
    using var live = Create(harness, _ =>
    {
      Interlocked.Increment(ref attempts);
      throw new InvalidOperationException("not configured");
    });

    Assert.ThrowsExactly<InvalidOperationException>(() => _ = live.Current);
    Assert.ThrowsExactly<InvalidOperationException>(() => _ = live.Current);

    Assert.AreEqual(2, attempts);
  }

  /// <summary>Requests that arrive together after a change must share one rebuilt client.</summary>
  [TestMethod]
  public async Task Current_ConcurrentCallsAfterChange_InvokeFactoryOnce()
  {
    using var harness = new OptionsHarness();
    var built = 0;
    using var live = Create(harness, options =>
    {
      Interlocked.Increment(ref built);
      Thread.Sleep(50);
      return new TestClient(options.NoSqlConnectionString, built);
    });
    _ = live.Current;
    ChangeNoSql(harness, "nosql-2");

    var results = await Task.WhenAll(Enumerable.Range(0, 32).Select(_ => Task.Run(() => live.Current))).ConfigureAwait(false);

    Assert.AreEqual(2, built);
    Assert.AreEqual(1, results.Distinct().Count());
  }

  /// <summary>Host shutdown disposes the client that is current and any still waiting out its grace period.</summary>
  [TestMethod]
  public void Dispose_DisposesCurrentAndRetiringClients()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0));
    var retiring = live.Current;
    ChangeNoSql(harness, "nosql-2");
    var current = live.Current;

    live.Dispose(); // also disposed by the using declaration; Dispose is idempotent

    Assert.IsTrue(current.IsDisposed);
    Assert.IsTrue(SpinWait.SpinUntil(() => retiring.IsDisposed, TimeSpan.FromSeconds(10)));
  }

  /// <summary>A reader that captured the old options before a rebuild must not replace the newer client with one built from them.</summary>
  [TestMethod]
  public async Task Current_ReaderHoldingStaleOptions_DoesNotRollTheClientBack()
  {
    using var harness = new OptionsHarness();
    using var entered = new ManualResetEventSlim();
    using var release = new ManualResetEventSlim();
    var armed = false;
    var paused = 0;
    var built = new List<string>();
    using var live = new LiveClient<TestClient>(
      new CloudOptionsManager(harness.Monitor),
      options =>
      {
        if (armed && options.NoSqlConnectionString == "nosql" && Interlocked.Exchange(ref paused, 1) == 0)
        {
          entered.Set();
          release.Wait(TimeSpan.FromSeconds(30));
        }

        return options.NoSqlConnectionString;
      },
      options =>
      {
        lock (built)
        {
          built.Add(options.NoSqlConnectionString);
        }

        return new TestClient(options.NoSqlConnectionString, 0);
      },
      LongGrace,
      TimeProvider.System,
      new ListLogger<LiveClient<TestClient>>());
    _ = live.Current;
    armed = true;

    var stale = Task.Run(() => live.Current);
    Assert.IsTrue(entered.Wait(TimeSpan.FromSeconds(10)), "the stale reader must be holding the old options");
    ChangeNoSql(harness, "nosql-2");
    var fresh = live.Current;
    release.Set();
    var afterStale = await stale.ConfigureAwait(false);

    Assert.AreEqual("nosql-2", fresh.Value);
    Assert.AreSame(fresh, afterStale);
    Assert.AreSame(fresh, live.Current);
    Assert.HasCount(2, built);
    Assert.AreEqual("nosql", built[0]);
    Assert.AreEqual("nosql-2", built[1]);
  }

  /// <summary>A client being built while the host shuts down is still disposed, never leaked.</summary>
  [TestMethod]
  public async Task Dispose_WhileAClientIsBeingBuilt_DisposesThatClientToo()
  {
    using var harness = new OptionsHarness();
    using var entered = new ManualResetEventSlim();
    using var release = new ManualResetEventSlim();
    TestClient? built = null;
    using var live = Create(harness, options =>
    {
      entered.Set();
      release.Wait(TimeSpan.FromSeconds(30));
      built = new TestClient(options.NoSqlConnectionString, 0);
      return built;
    });

    var reader = Task.Run(() => live.Current);
    Assert.IsTrue(entered.Wait(TimeSpan.FromSeconds(10)));
    var disposer = Task.Run(live.Dispose);
    await Task.Delay(100).ConfigureAwait(false);
    release.Set();

    await Task.WhenAll(reader, disposer).ConfigureAwait(false);

    Assert.IsNotNull(built);
    Assert.IsTrue(built.IsDisposed, "a client that finished building after shutdown began must still be disposed");
  }

  /// <summary>A lease keeps a replaced client usable past the grace period, so a long unit of work can still write when it finishes.</summary>
  [TestMethod]
  public void Acquire_ReplacedClientWithALease_OutlivesTheGraceUntilTheLeaseIsReleased()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0), grace: TimeSpan.FromMilliseconds(200));
    var lease = live.Acquire();
    var leased = lease.Client;
    ChangeNoSql(harness, "nosql-2");
    var unleased = live.Current;
    ChangeNoSql(harness, "nosql-3");
    _ = live.Current;

    Assert.IsTrue(SpinWait.SpinUntil(() => unleased.IsDisposed, TimeSpan.FromSeconds(15)), "a replaced client nobody leased is disposed after the grace");
    Assert.IsFalse(leased.IsDisposed, "a leased client must outlive the grace period");
    lease.Dispose();
    Assert.IsTrue(SpinWait.SpinUntil(() => leased.IsDisposed, TimeSpan.FromSeconds(15)), "releasing the last lease disposes the retired client");
  }

  /// <summary>A replaced client whose grace already ended while a unit of work still leased it is disposed at shutdown, not left to the process exit.</summary>
  [TestMethod]
  public void Dispose_ReplacedClientStillLeasedAfterItsGrace_DisposesIt()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0), grace: TimeSpan.FromMilliseconds(200));
    var lease = live.Acquire();
    var leased = lease.Client;
    ChangeNoSql(harness, "nosql-2");
    var unleased = live.Current;
    ChangeNoSql(harness, "nosql-3");
    _ = live.Current;
    Assert.IsTrue(SpinWait.SpinUntil(() => unleased.IsDisposed, TimeSpan.FromSeconds(15)), "the grace period must have ended for both replaced clients");
    // Let the first replaced client's retirement continuation run, so shutdown is what disposes it, not a pending retirement.
    Thread.Sleep(250);
    Assert.IsFalse(leased.IsDisposed, "the lease keeps the replaced client past its grace");

    live.Dispose();

    Assert.IsTrue(leased.IsDisposed, "shutdown disposes a replaced client that is still leased");
    lease.Dispose();
  }

  /// <summary>Several units of work can lease the same client; it is disposed only after the last one lets go, and a double release counts once.</summary>
  [TestMethod]
  public void Acquire_TwoLeases_DisposeOnlyAfterTheLastIsReleased()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0), grace: TimeSpan.FromMilliseconds(100));
    var first = live.Acquire();
    var second = live.Acquire();
    var leased = first.Client;
    ChangeNoSql(harness, "nosql-2");
    _ = live.Current;

    first.Dispose();
    first.Dispose();
    Thread.Sleep(600);
    Assert.IsFalse(leased.IsDisposed, "the second lease still holds the client");
    second.Dispose();

    Assert.IsTrue(SpinWait.SpinUntil(() => leased.IsDisposed, TimeSpan.FromSeconds(15)));
  }

  /// <summary>A lease released before the grace ends does not shorten the grace that unleased readers rely on.</summary>
  [TestMethod]
  public void Acquire_LeaseReleasedEarly_StillWaitsOutTheGrace()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0), grace: TimeSpan.FromSeconds(2));
    var lease = live.Acquire();
    var old = lease.Client;
    ChangeNoSql(harness, "nosql-2");
    _ = live.Current;

    lease.Dispose();

    Assert.IsFalse(old.IsDisposed, "readers that never leased still rely on the grace period");
    Assert.IsTrue(SpinWait.SpinUntil(() => old.IsDisposed, TimeSpan.FromSeconds(15)));
  }

  /// <summary>After a change, a new lease is over the rebuilt client, not the replaced one.</summary>
  [TestMethod]
  public void Acquire_AfterAChange_LeasesTheRebuiltClient()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0));
    using var before = live.Acquire();

    ChangeNoSql(harness, "nosql-2");
    using var after = live.Acquire();

    Assert.AreNotSame(before.Client, after.Client);
    Assert.AreEqual("nosql-2", after.Client.Value);
    Assert.AreSame(live.Current, after.Client);
  }

  /// <summary>Shutdown disposes the current client and a replaced client still inside its grace period, even while a unit of work holds a lease on each.</summary>
  [TestMethod]
  public void Dispose_CurrentAndInGraceClientsStillLeased_DisposesBoth()
  {
    using var harness = new OptionsHarness();
    using var live = Create(harness, options => new TestClient(options.NoSqlConnectionString, 0));
    var retiringLease = live.Acquire();
    ChangeNoSql(harness, "nosql-2");
    var currentLease = live.Acquire();

    live.Dispose();

    Assert.IsTrue(currentLease.Client.IsDisposed);
    Assert.IsTrue(SpinWait.SpinUntil(() => retiringLease.Client.IsDisposed, TimeSpan.FromSeconds(10)));
    retiringLease.Dispose();
    currentLease.Dispose();
  }

  /// <summary>The registration is a singleton that reads the registered options manager.</summary>
  [TestMethod]
  public void AddLiveClient_RegistersASingletonOverTheOptionsManager()
  {
    var services = new ServiceCollection();
    services.AddLogging();
    services.Configure<AzureOptions>(options => options.NoSqlConnectionString = "nosql-registered");
    services.AddSingleton<IOptionsManager, CloudOptionsManager>();
    services.AddLiveClient(options => options.NoSqlConnectionString, options => new TestClient(options.NoSqlConnectionString, 0));
    using var provider = services.BuildServiceProvider();

    var first = provider.GetRequiredService<ILiveClient<TestClient>>();
    var second = provider.GetRequiredService<ILiveClient<TestClient>>();

    Assert.AreSame(first, second);
    Assert.AreEqual("nosql-registered", first.Current.Value);
  }
}

/// <summary>A disposable stand-in for an SDK client.</summary>
internal sealed class TestClient(string value, int serial) : IDisposable
{
  private int _disposed;

  internal string Value { get; } = value;

  internal int Serial { get; } = serial;

  internal bool IsDisposed => Volatile.Read(ref _disposed) == 1;

  public void Dispose() => Interlocked.Exchange(ref _disposed, 1);
}

/// <summary>A client whose Dispose can throw, with a message that must never reach a log.</summary>
/// <param name="throwsOnDispose">Whether disposing this client throws.</param>
internal sealed class ThrowingClient(bool throwsOnDispose) : IDisposable
{
  public void Dispose()
  {
    if (throwsOnDispose)
    {
      throw new InvalidOperationException("secret-in-the-message");
    }
  }
}

/// <summary>A clock the test moves by hand; timers still run on real time.</summary>
internal sealed class ManualTimeProvider : TimeProvider
{
  private DateTimeOffset _now = new(2027, 1, 2, 0, 0, 0, TimeSpan.Zero);

  public override DateTimeOffset GetUtcNow() => _now;

  internal void Advance(TimeSpan by) => _now += by;
}

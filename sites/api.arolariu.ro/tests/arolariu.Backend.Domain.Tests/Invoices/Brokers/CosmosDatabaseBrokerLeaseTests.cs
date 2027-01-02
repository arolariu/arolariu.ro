namespace arolariu.Backend.Domain.Tests.Invoices.Brokers;

using System;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Domain.Invoices.Brokers.DataBrokers.DatabaseBroker;

using Microsoft.Azure.Cosmos;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Tests that a scoped <see cref="CosmosDatabaseBroker"/> keeps its Cosmos client alive for the whole scope, because a queue job
/// can outlive the grace period that protects a client replaced by an exp rotation.
/// </summary>
[TestClass]
public sealed class CosmosDatabaseBrokerLeaseTests
{
  private const string Connection = "AccountEndpoint=https://cosmos-one.example:8081/;AccountKey=dGVzdA==;";

  private static DbContextOptions<CosmosDatabaseBroker> Options() => new DbContextOptionsBuilder<CosmosDatabaseBroker>().Options;

  /// <summary>The broker leases the client when it is built and lets go when the scope disposes it.</summary>
  [TestMethod]
  public void Dispose_BrokerBuiltFromALiveClient_ReleasesItsLease()
  {
    using var cosmos = new CosmosClient(Connection);
    var live = new SpyLiveClient(cosmos);
    var broker = new CosmosDatabaseBroker(live, Options());

    Assert.AreEqual(1, live.Acquired);
    Assert.AreEqual(0, live.Released);

    broker.Dispose();

    Assert.AreEqual(1, live.Released);
  }

  /// <summary>The dependency-injection scope disposes a scoped broker asynchronously; the lease must be released on that path too.</summary>
  /// <returns>A task that completes when the assertions have run.</returns>
  [TestMethod]
  public async Task DisposeAsync_BrokerBuiltFromALiveClient_ReleasesItsLease()
  {
    using var cosmos = new CosmosClient(Connection);
    var live = new SpyLiveClient(cosmos);
    var broker = new CosmosDatabaseBroker(live, Options());

    await broker.DisposeAsync().ConfigureAwait(false);

    Assert.AreEqual(1, live.Released);
  }

  /// <summary>A broker that fails to construct must not leave a lease behind, because nothing would ever dispose it.</summary>
  [TestMethod]
  public void Constructor_NullOptions_ThrowsWithoutTakingALease()
  {
    using var cosmos = new CosmosClient(Connection);
    var live = new SpyLiveClient(cosmos);

    Assert.ThrowsExactly<ArgumentNullException>(() => new CosmosDatabaseBroker(live, null!));

    Assert.AreEqual(0, live.Acquired);
  }

  /// <summary>A hand-written live client that counts how many leases were taken and released.</summary>
  private sealed class SpyLiveClient(CosmosClient client) : ILiveClient<CosmosClient>
  {
    private int _acquired;
    private int _released;

    internal int Acquired => Volatile.Read(ref _acquired);

    internal int Released => Volatile.Read(ref _released);

    public CosmosClient Current => client;

    public IClientLease<CosmosClient> Acquire()
    {
      Interlocked.Increment(ref _acquired);
      return new SpyLease(client, () => Interlocked.Increment(ref _released));
    }
  }

  private sealed class SpyLease(CosmosClient client, Action onRelease) : IClientLease<CosmosClient>
  {
    private int _disposed;

    public CosmosClient Client => client;

    public void Dispose()
    {
      if (Interlocked.Exchange(ref _disposed, 1) == 0)
      {
        onRelease();
      }
    }
  }
}

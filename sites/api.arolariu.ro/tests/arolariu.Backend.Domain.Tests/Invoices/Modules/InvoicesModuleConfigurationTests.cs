namespace arolariu.Backend.Domain.Tests.Invoices.Modules;

using System;
using System.Linq;

using arolariu.Backend.Common.Configuration.Exp;
using arolariu.Backend.Common.Options;
using arolariu.Backend.Domain.Invoices.Brokers.DatabaseBroker;
using arolariu.Backend.Domain.Invoices.Modules;

using Azure.AI.OpenAI;

using Microsoft.AspNetCore.Builder;
using Microsoft.Azure.Cosmos;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;

/// <summary>
/// Tests that the invoices module hands SDK clients out through <see cref="ILiveClient{T}"/>, so a connection string or key
/// that exp changes reaches the next unit of work instead of staying bound to the first client for the life of the process.
/// </summary>
[TestClass]
public sealed class InvoicesModuleConfigurationTests
{
  private const string CosmosOne = "AccountEndpoint=https://cosmos-one.example:8081/;AccountKey=dGVzdA==;";
  private const string CosmosTwo = "AccountEndpoint=https://cosmos-two.example:8081/;AccountKey=dGVzdA==;";

  private static WebApplicationBuilder CreateBuilder()
  {
    var builder = WebApplication.CreateBuilder();
    builder.Services.Configure<AzureOptions>(options =>
    {
      options.NoSqlConnectionString = CosmosOne;
      options.CognitiveServicesEndpoint = "https://openai-one.example/";
      options.CognitiveServicesKey = "key-one";
    });
    builder.Services.AddSingleton<IOptionsManager, CloudOptionsManager>();
    builder.AddInvoicesDomainConfiguration();
    return builder;
  }

  private static void Swap(ServiceProvider provider, Action<AzureOptions> change)
  {
    var monitor = provider.GetRequiredService<IOptionsMonitor<AzureOptions>>();
    var cache = provider.GetRequiredService<IOptionsMonitorCache<AzureOptions>>();
    var next = new AzureOptions
    {
      NoSqlConnectionString = monitor.CurrentValue.NoSqlConnectionString,
      CognitiveServicesEndpoint = monitor.CurrentValue.CognitiveServicesEndpoint,
      CognitiveServicesKey = monitor.CurrentValue.CognitiveServicesKey,
    };
    change(next);
    lock (cache)
    {
      cache.TryRemove(Options.DefaultName);
      cache.TryAdd(Options.DefaultName, next);
    }
  }

  /// <summary>The module must not register the SDK clients directly, or they would be captured for the life of the process.</summary>
  [TestMethod]
  public void AddInvoicesDomainConfiguration_RegistersNoDirectSdkClients_AndAScopedChatClient()
  {
    var services = CreateBuilder().Services;

    Assert.IsFalse(services.Any(d => d.ServiceType == typeof(CosmosClient)));
    Assert.IsFalse(services.Any(d => d.ServiceType == typeof(AzureOpenAIClient)));
    Assert.AreEqual(ServiceLifetime.Singleton, services.Single(d => d.ServiceType == typeof(ILiveClient<CosmosClient>)).Lifetime);
    Assert.AreEqual(ServiceLifetime.Singleton, services.Single(d => d.ServiceType == typeof(ILiveClient<AzureOpenAIClient>)).Lifetime);
    Assert.AreEqual(ServiceLifetime.Scoped, services.Single(d => d.ServiceType == typeof(IChatClient)).Lifetime);
  }

  /// <summary>A Cosmos connection string changed in exp produces a new client for the next reader.</summary>
  [TestMethod]
  public void AddInvoicesDomainConfiguration_RotatedNoSqlConnectionString_RebuildsTheCosmosClient()
  {
    using var provider = CreateBuilder().Services.BuildServiceProvider();
    var live = provider.GetRequiredService<ILiveClient<CosmosClient>>();
    var before = live.Current;
    Assert.AreSame(before, live.Current);

    Swap(provider, options => options.NoSqlConnectionString = CosmosTwo);

    Assert.AreNotSame(before, live.Current);
    Assert.AreEqual("https://cosmos-two.example:8081/", live.Current.Endpoint.ToString());
  }

  /// <summary>An Azure OpenAI key or endpoint changed in exp produces a new client for the next reader.</summary>
  [TestMethod]
  public void AddInvoicesDomainConfiguration_RotatedOpenAiKey_RebuildsTheOpenAiClient()
  {
    using var provider = CreateBuilder().Services.BuildServiceProvider();
    var live = provider.GetRequiredService<ILiveClient<AzureOpenAIClient>>();
    var before = live.Current;

    Swap(provider, options => options.CognitiveServicesKey = "key-two");

    Assert.AreNotSame(before, live.Current);
  }

  /// <summary>The scoped database broker and chat client resolve from the module's registrations without an ambiguous constructor.</summary>
  [TestMethod]
  public void AddInvoicesDomainConfiguration_ScopedBrokerAndChatClient_Resolve()
  {
    using var provider = CreateBuilder().Services.BuildServiceProvider();
    using var scope = provider.CreateScope();

    Assert.IsNotNull(scope.ServiceProvider.GetRequiredService<IDatabaseBroker>());
    Assert.IsNotNull(scope.ServiceProvider.GetRequiredService<IChatClient>());
  }
}

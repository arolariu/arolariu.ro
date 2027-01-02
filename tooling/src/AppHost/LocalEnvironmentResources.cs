namespace AppHost;

using AppHost.Applications;
using AppHost.Infrastructure;
using AppHost.LocalDevelopment;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Python;

/// <summary>Contains the native handles registered by production composition.</summary>
internal sealed record LocalEnvironmentResources(
  LocalInfrastructure Infrastructure,
  IResourceBuilder<PythonAppResource> Exp,
  LocalResources Local,
  LocalApplicationResources Applications);

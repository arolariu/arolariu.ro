namespace AppHost.Applications;

using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.JavaScript;

/// <summary>Contains independent sites sharing the workspace installer.</summary>
internal sealed record AuxiliarySites(
  IResourceBuilder<ViteAppResource> Cv,
  IResourceBuilder<JavaScriptAppResource> Docs,
  IResourceBuilder<ViteAppResource> Status);

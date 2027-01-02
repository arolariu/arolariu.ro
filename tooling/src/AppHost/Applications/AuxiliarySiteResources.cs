namespace AppHost.Applications;

using AppHost.Repository;
using Aspire.Hosting;

/// <summary>Registers small auxiliary sites without API or local-scenario dependencies.</summary>
internal static class AuxiliarySiteResources
{
  internal static AuxiliarySites AddAuxiliarySites(this IDistributedApplicationBuilder builder, RepositoryLayout layout)
  {
    var cv = builder.AddViteApp("cv", layout.CvDirectory)
      .WithHttpEndpoint(port: Constants.CvPort, env: "PORT")
      .WithIconName("PersonAccounts")
      .WithHttpHealthCheck("/");
    var docs = builder.AddJavaScriptApp("docs", layout.DocsDirectory, runScriptName: "start")
      // Docusaurus already pins its port; a DCP proxy would bind it first.
      .WithHttpEndpoint(port: Constants.DocsPort, isProxied: false)
      .WithIconName("BookOpenGlobe")
      .WithHttpHealthCheck("/");
    var status = builder.AddViteApp("status", layout.StatusDirectory)
      .WithHttpEndpoint(port: Constants.StatusPort, env: "PORT")
      .WithIconName("PulseSquare")
      .WithHttpHealthCheck("/");
    return new(cv, docs, status);
  }
}

namespace AppHost.Applications.Website;

using AppHost.Repository;
using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.JavaScript;

#pragma warning disable ASPIREJAVASCRIPT001

/// <summary>Registers the website's native HTTPS, readiness, and certificate-renewal behavior.</summary>
internal static class WebsiteResources
{
  internal static IResourceBuilder<NextJsAppResource> AddWebsite(
    this IDistributedApplicationBuilder builder, RepositoryLayout layout) =>
    builder.AddNextJsApp("website", layout.WebsiteDirectory)
      // Upgrade the integration's PORT-bound endpoint rather than adding a second, dead HTTP link.
      .WithEndpoint("http", endpoint =>
      {
        endpoint.UriScheme = "https";
        endpoint.Port = Constants.WebsitePort;
      })
      // Next replaces Aspire's CA bundle with mkcert's; Node must also trust the OS's API development certificate.
      .WithEnvironment("NODE_USE_SYSTEM_CA", "1")
      // Aspire's bundle would repeat the trusted ASP.NET development certificate that NODE_USE_SYSTEM_CA already supplies,
      // and Node then rejects the duplicate when the website calls the HTTPS API; the system store alone is enough.
      .WithCertificateTrustScope(CertificateTrustScope.None)
      // The exp launcher (`exp run`) reads this label of the emulator's build-time document before `next dev` starts.
      .WithEnvironment("SITE_ENV", "DEVELOPMENT")
      // Pinned like exp, identity, and bootstrap: an INFRA inherited from the machine would make the website behave as if hosted in Azure.
      .WithEnvironment("INFRA", "local")
      .WithIconName("Globe")
      .WithHttpHealthCheck("/api/health/")
      .WithDevelopmentCertificateRenewal(
        Path.Combine(layout.WebsiteDirectory, "certificates"), WebsiteCertificateRenewal.ResolveAuthorityDirectory(),
        TimeProvider.System, WebsiteCertificateRenewal.IsAuthorityTrusted);
}

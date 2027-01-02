namespace arolariu.Backend.Common.Configuration.Exp;

using System;

/// <summary>Where exp lives and how to authenticate to it, chosen from the bootstrap variables.</summary>
/// <param name="BaseAddress">The exp base address.</param>
/// <param name="UseAzureAuth">Whether requests carry an Entra ID bearer token.</param>
internal sealed record ExpEndpoint(Uri BaseAddress, bool UseAzureAuth)
{
  private const string Azure = "https://exp.arolariu.ro";
  private const string Docker = "http://exp";

  /// <summary>
  /// Gets the address as it may be shown in a message or log: scheme, host, port, and path only, so credentials, a query,
  /// or a fragment accidentally supplied in <c>EXP_PROXY_URL</c> can never be echoed.
  /// </summary>
  internal string Display => BaseAddress.GetComponents(UriComponents.SchemeAndServer | UriComponents.Path, UriFormat.UriEscaped);

  /// <summary>
  /// Picks the endpoint: <c>EXP_PROXY_URL</c> when set (bare-metal development against containerised infrastructure);
  /// otherwise the Azure endpoint when <c>AZURE_CLIENT_ID</c> is present; otherwise the Docker service name.
  /// A bearer token is attached only for the Azure endpoint, so a localhost override never tries Entra ID.
  /// </summary>
  /// <returns>The resolved endpoint.</returns>
  internal static ExpEndpoint FromEnvironment() => Resolve(
    Environment.GetEnvironmentVariable("EXP_PROXY_URL"),
    isAzureEnvironment: !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AZURE_CLIENT_ID")));

  /// <summary>The testable core of <see cref="FromEnvironment"/>.</summary>
  /// <param name="explicitUrl">The <c>EXP_PROXY_URL</c> override, if any.</param>
  /// <param name="isAzureEnvironment">Whether <c>AZURE_CLIENT_ID</c> is present.</param>
  /// <returns>The resolved endpoint.</returns>
  internal static ExpEndpoint Resolve(string? explicitUrl, bool isAzureEnvironment)
  {
    var baseUrl = !string.IsNullOrEmpty(explicitUrl) ? explicitUrl : isAzureEnvironment ? Azure : Docker;
    var address = new Uri(baseUrl);

    return new ExpEndpoint(address, IsAzureOrigin(address));
  }

  // The scheme, host, and port decide, not the spelling, so a trailing slash or upper-case host still authenticates and a
  // look-alike host or plain HTTP never receives a token.
  private static bool IsAzureOrigin(Uri address)
  {
    var azure = new Uri(Azure);
    return string.Equals(address.Scheme, azure.Scheme, StringComparison.OrdinalIgnoreCase)
      && string.Equals(address.Host, azure.Host, StringComparison.OrdinalIgnoreCase)
      && address.Port == azure.Port;
  }
}

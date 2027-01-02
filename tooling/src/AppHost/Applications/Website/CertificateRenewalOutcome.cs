namespace AppHost.Applications.Website;

/// <summary>What a renewal check did with the website's development certificate.</summary>
internal enum CertificateRenewalOutcome
{
  /// <summary>No certificate and no usable trusted CA exist; Next.js keeps its own first-run flow.</summary>
  Missing,

  /// <summary>The certificate is valid beyond the renewal window and was kept unchanged.</summary>
  Valid,

  /// <summary>An expiring certificate was replaced by one issued from the same trusted CA.</summary>
  Renewed,

  /// <summary>A missing certificate was issued from the trusted CA.</summary>
  Issued,
}

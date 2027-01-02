namespace AppHost.Applications.Website;

/// <summary>The outcome of a renewal check.</summary>
/// <param name="Outcome">What the check did.</param>
/// <param name="PreviousExpiry">The existing certificate's expiry, when a certificate existed.</param>
/// <param name="NewExpiry">The issued certificate's expiry, when one was issued.</param>
internal sealed record CertificateRenewalResult(
  CertificateRenewalOutcome Outcome, DateTimeOffset? PreviousExpiry, DateTimeOffset? NewExpiry);

namespace arolariu.Backend.Domain.Invoices.Endpoints;

using System;
using System.Diagnostics;
using System.Linq;
using System.Security.Claims;
using System.Threading;

using arolariu.Backend.Common.Http;
using arolariu.Backend.Common.Telemetry.Tracing;
using arolariu.Backend.Domain.Invoices;

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

using static arolariu.Backend.Common.Telemetry.Tracing.ActivityGenerators;

public static partial class InvoiceEndpoints
{
  /// <summary>
  /// Produces the response and telemetry for a cancelled request, distinguishing a server-side
  /// timeout (a fault worth alerting on) from a client disconnect (not a fault at all).
  /// </summary>
  /// <param name="context">The current HTTP context.</param>
  /// <param name="writeScope">The write scope if this was a mutation; <see langword="null"/> for reads.</param>
  /// <param name="operation">Metric operation label, e.g. <c>"read"</c>.</param>
  /// <param name="entity">Metric entity label, e.g. <c>"invoice"</c>.</param>
  /// <returns>A 504 ProblemDetails result on timeout, otherwise a 499 marker result.</returns>
  private static IResult HandleCancellation(
    HttpContext context,
    CancellationTokenSource? writeScope,
    string operation,
    string entity)
  {
    var isTimeout = RequestCancellation.WasTimeout(context) || writeScope?.IsCancellationRequested == true;

    if (isTimeout)
    {
      InvoiceMetrics.RecordOperation(operation, entity, "timeout");
      Activity.Current?.SetStatus(ActivityStatusCode.Error, "Timeout");
      return TypedResults.Problem(new ProblemDetails
      {
        Status = StatusCodes.Status504GatewayTimeout,
        Title = "Operation timed out",
        Type = ProblemTypeUris.Timeout,
        Detail = "The operation took too long to complete. Please try again later.",
      });
    }

    // Client disconnected. Deliberately leave the span status Unset — this is not a fault,
    // and marking it Error would poison error-rate SLOs with normal client behaviour.
    InvoiceMetrics.RecordOperation(operation, entity, "canceled");
    Activity.Current?.SetTag("cancellation.reason", "client_disconnect");
    return TypedResults.StatusCode(StatusCodes.Status499ClientClosedRequest);
  }

  /// <summary>
  /// Extracts the domain user identifier (GUID) from the current <see cref="HttpContext"/>.
  /// </summary>
  /// <remarks>
  /// <para><b>Expected Claim:</b> <c>userIdentifier</c> claim containing a valid GUID string.</para>
  /// <para><b>Fallback:</b> Returns <c>Guid.Empty</c> if claim missing or unparsable (will propagate to downstream validation layers which SHOULD reject).</para>
  /// <para><b>Telemetry:</b> Starts an Activity span for diagnostic correlation of identity resolution.</para>
  /// <para><b>Context Source:</b> Pulls the <see cref="ClaimsPrincipal"/> from <see cref="IHttpContextAccessor.HttpContext"/>; when absent, a new empty principal is created to avoid null dereferences.</para>
  /// <para><b>Performance:</b> Single-pass LINQ search over claim collection; negligible overhead for typical principal sizes.</para>
  /// </remarks>
  /// <param name="httpContextAccessor">Accessor exposing the current <see cref="HttpContext"/>.</param>
  /// <returns>Resolved user GUID or <c>Guid.Empty</c> when claim absent / invalid.</returns>
  private static Guid RetrieveUserIdentifierClaimFromPrincipal(IHttpContextAccessor httpContextAccessor)
  {
    using var activity = InvoicePackageTracing.StartActivity(nameof(RetrieveUserIdentifierClaimFromPrincipal));

    var principal = httpContextAccessor.HttpContext?.User ?? new ClaimsPrincipal(new ClaimsIdentity());
    Claim? userIdentifierClaim = principal.Claims.FirstOrDefault(
      claim => claim.Type == "userIdentifier");

    return userIdentifierClaim is not null
      && Guid.TryParse(userIdentifierClaim.Value, out Guid userIdentifier)
      ? userIdentifier
      : Guid.Empty;
  }
}

namespace arolariu.Backend.Common.Configuration.Exp;

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

using arolariu.Backend.Common.Telemetry.Tracing;

using global::Azure.Identity;

using Microsoft.Extensions.Logging;

/// <summary>Reads configuration documents from exp and reports whether exp is reachable.</summary>
internal interface IExpConfigClient
{
  /// <summary>Reads the run-time document for the API: the values a running API applies live.</summary>
  /// <param name="label">The App Configuration label to read, for example <c>PRODUCTION</c>.</param>
  /// <param name="ct">Cancels the read.</param>
  /// <returns>The typed outcome; never throws for an exp outage.</returns>
  Task<ExpDocument> GetRunTimeAsync(string label, CancellationToken ct);

  /// <summary>Reads the build-time document for the API: the values that take effect only on restart.</summary>
  /// <param name="label">The App Configuration label to read, for example <c>PRODUCTION</c>.</param>
  /// <param name="ct">Cancels the read.</param>
  /// <returns>The typed outcome; never throws for an exp outage.</returns>
  Task<ExpDocument> GetBuildTimeAsync(string label, CancellationToken ct);

  /// <summary>Probes <c>GET /api/ready</c> over the same transport and handler chain as the document reads.</summary>
  /// <param name="ct">Cancels the probe.</param>
  /// <returns><see langword="true"/> for an HTTP 2xx answer; <see langword="false"/> for anything else.</returns>
  Task<bool> PingAsync(CancellationToken ct);
}

/// <summary>
/// The typed HTTP client for exp's single-document endpoints (<c>/api/v1/run-time</c> and <c>/api/v1/build-time</c>).
/// </summary>
/// <remarks>
/// Each call issues exactly one request and turns every way it can end into an <see cref="ExpDocument"/>; retry and
/// scheduling belong to <see cref="ExpRetry"/> and the refresh service. Logs and activity tags carry key names and
/// status codes only, never configuration values.
/// </remarks>
/// <param name="http">The HttpClient whose handler chain authenticates to exp.</param>
/// <param name="identity">The attribution identity sent with every request.</param>
/// <param name="logger">The logger for failed reads.</param>
internal sealed class ExpConfigClient(HttpClient http, ExpClientIdentity identity, ILogger<ExpConfigClient> logger) : IExpConfigClient
{
  private const string Target = "api";

  // A key name comes from an untrusted response body, so how many are reported and how long each may be is bounded.
  private const int MaxKeyNameLength = 128;
  private const int MaxReportedKeys = 16;

  /// <inheritdoc />
  public Task<ExpDocument> GetRunTimeAsync(string label, CancellationToken ct) => ReadAsync("run-time", label, ct);

  /// <inheritdoc />
  public Task<ExpDocument> GetBuildTimeAsync(string label, CancellationToken ct) => ReadAsync("build-time", label, ct);

  /// <inheritdoc />
  public async Task<bool> PingAsync(CancellationToken ct)
  {
    using var activity = ActivityGenerators.CommonPackageTracing.StartActivity("exp.ping");
    activity?.SetTag("peer.service", "exp");
    activity?.SetLayerContext("Broker", nameof(ExpConfigClient)).SetOperationType("Service.Ping");

    try
    {
      using var request = NewRequest("/api/ready", Guid.CreateVersion7().ToString("N"));
      using var response = await http.SendAsync(request, ct).ConfigureAwait(false);

      activity?.SetTag("http.response.status_code", (int)response.StatusCode);
      if (!response.IsSuccessStatusCode)
      {
        activity?.SetStatus(ActivityStatusCode.Error, $"HTTP {(int)response.StatusCode}");
      }

      return response.IsSuccessStatusCode;
    }
    catch (HttpRequestException ex)
    {
      activity?.SetStatus(ActivityStatusCode.Error, DescribeTransport(ex));
      return false;
    }
    catch (Exception ex) when (ex is AuthenticationFailedException or CredentialUnavailableException)
    {
      activity?.SetStatus(ActivityStatusCode.Error, ex.GetType().Name);
      return false;
    }
    catch (OperationCanceledException) when (!ct.IsCancellationRequested)
    {
      activity?.SetStatus(ActivityStatusCode.Error, "timeout");
      return false;
    }
  }

  private async Task<ExpDocument> ReadAsync(string stage, string label, CancellationToken ct)
  {
    using var activity = ActivityGenerators.CommonPackageTracing.StartActivity("exp.config.fetch");
    var requestId = activity?.TraceId.ToString() ?? Activity.Current?.TraceId.ToString() ?? Guid.CreateVersion7().ToString("N");

    activity?.SetTag("exp.stage", stage);
    activity?.SetTag("exp.target", Target);
    activity?.SetTag("config.label", label);
    activity?.SetTag("peer.service", "exp");
    activity?.SetTag("correlation.request_id", requestId);
    activity?.SetLayerContext("Broker", nameof(ExpConfigClient)).SetOperationType("Config.Read");

    try
    {
      using var request = NewRequest($"/api/v1/{stage}?for={Target}&label={Uri.EscapeDataString(label)}", requestId);
      using var response = await http.SendAsync(request, ct).ConfigureAwait(false);
      var body = await response.Content.ReadAsStringAsync(ct).ConfigureAwait(false);

      var document = Interpret(response.StatusCode, body, stage);
      activity?.SetTag("http.response.status_code", (int)response.StatusCode);
      activity?.SetTag("exp.outcome", document.Outcome.ToString());

      if (document.Outcome == ExpReadOutcome.MissingKeys)
      {
        logger.LogExpMissingKeys(stage, string.Join(", ", document.MissingKeys));
      }
      else if (document.Outcome != ExpReadOutcome.Ok)
      {
        logger.LogExpReadFailed(stage, document.Outcome.ToString(), (int)response.StatusCode);
      }

      if (document.Outcome != ExpReadOutcome.Ok)
      {
        activity?.SetStatus(ActivityStatusCode.Error, document.Outcome.ToString());
      }

      return document;
    }
    catch (HttpRequestException ex)
    {
      return Transport(stage, DescribeTransport(ex), activity);
    }
    catch (Exception ex) when (ex is AuthenticationFailedException or CredentialUnavailableException)
    {
      return Transport(stage, ex.GetType().Name, activity);
    }
    catch (OperationCanceledException) when (!ct.IsCancellationRequested)
    {
      return Transport(stage, "timeout", activity);
    }
  }

  private ExpDocument Transport(string stage, string reason, Activity? activity)
  {
    activity?.SetStatus(ActivityStatusCode.Error, reason);
    logger.LogExpTransportFailure(stage, reason);
    return ExpDocument.Failed(ExpReadOutcome.Unavailable, reason);
  }

  /// <summary>Names the kind of transport failure only: the exception text carries the peer's address and anything a proxy adds.</summary>
  private static string DescribeTransport(HttpRequestException ex) => $"{nameof(HttpRequestException)} ({ex.HttpRequestError})";

  /// <summary>A key name from an exp response is untrusted text; only a short run of letters, digits, and <c>:_.-</c> may reach a log or message.</summary>
  private static bool IsPlainKeyName(string name) =>
    name.Length is > 0 and <= MaxKeyNameLength && name.All(character => char.IsAsciiLetterOrDigit(character) || character is ':' or '_' or '.' or '-');

  private HttpRequestMessage NewRequest(string relativeUri, string requestId)
  {
    var request = new HttpRequestMessage(HttpMethod.Get, new Uri(relativeUri, UriKind.Relative));
    identity.ApplyTo(request.Headers);
    request.Headers.TryAddWithoutValidation("X-Exp-Target", Target);
    request.Headers.TryAddWithoutValidation("X-Request-Id", requestId);
    return request;
  }

  private static ExpDocument Interpret(HttpStatusCode status, string body, string stage)
  {
    var code = (int)status;
    if (code is >= 200 and <= 299)
    {
      return ParseDocument(body, stage);
    }

    return code switch
    {
      401 or 403 => ExpDocument.Failed(ExpReadOutcome.Unauthorized, $"HTTP {code}"),
      404 => ExpDocument.Failed(ExpReadOutcome.NotFound, "HTTP 404"),
      408 or 429 => ExpDocument.Failed(ExpReadOutcome.Unavailable, $"HTTP {code}"),
      500 when TryReadMissingKeys(body, out var keys) => ExpDocument.Failed(ExpReadOutcome.MissingKeys, "HTTP 500") with { MissingKeys = keys },
      >= 400 and < 500 => ExpDocument.Failed(ExpReadOutcome.Rejected, $"HTTP {code}"),
      _ => ExpDocument.Failed(ExpReadOutcome.Unavailable, $"HTTP {code}"),
    };
  }

  /// <summary>
  /// Accepts a document only when it is for this API, every value is a string, and every required key is supplied with a real
  /// value (the telemetry endpoint may be blank), so a half-empty or blanked document can never replace configuration that works.
  /// </summary>
  private static ExpDocument ParseDocument(string body, string stage)
  {
    try
    {
      using var json = JsonDocument.Parse(body);
      var root = json.RootElement;
      if (root.ValueKind != JsonValueKind.Object
        || !root.TryGetProperty("target", out var target)
        || target.ValueKind != JsonValueKind.String
        || !string.Equals(target.GetString(), Target, StringComparison.Ordinal)
        || !root.TryGetProperty("config", out var config)
        || config.ValueKind != JsonValueKind.Object)
      {
        return ExpDocument.Failed(ExpReadOutcome.Unavailable, "malformed document");
      }

      var values = new Dictionary<string, string>(StringComparer.Ordinal);
      foreach (var property in config.EnumerateObject())
      {
        switch (property.Value.ValueKind)
        {
          case JsonValueKind.String:
            values[property.Name] = property.Value.GetString() ?? string.Empty;
            break;
          case JsonValueKind.Null:
            // An explicit null is the same as an absent key; the required-key check below reports it.
            break;
          default:
            return ExpDocument.Failed(
              ExpReadOutcome.Unavailable,
              $"the value of '{(IsPlainKeyName(property.Name) ? property.Name : "<unsafe key name>")}' is not a string");
        }
      }

      var required = string.Equals(stage, "build-time", StringComparison.Ordinal) ? ExpKeys.BuildTime : ExpKeys.RunTime;
      var missing = required
        .Where(key => !values.TryGetValue(key, out var value) || (string.IsNullOrWhiteSpace(value) && !ExpKeys.MayBeBlank.Contains(key)))
        .ToArray();
      if (missing.Length > 0)
      {
        return ExpDocument.Failed(ExpReadOutcome.MissingKeys, "required keys are missing or blank") with { MissingKeys = missing };
      }

      var interval = root.TryGetProperty("refreshIntervalSeconds", out var seconds)
        && seconds.ValueKind == JsonValueKind.Number
        && seconds.TryGetInt32(out var parsed)
        && parsed > 0
          ? parsed
          : ExpDocument.DefaultRefreshIntervalSeconds;

      return new ExpDocument(ExpReadOutcome.Ok, values, interval, [], null);
    }
    catch (JsonException)
    {
      return ExpDocument.Failed(ExpReadOutcome.Unavailable, "malformed document");
    }
  }

  private static bool TryReadMissingKeys(string body, out IReadOnlyList<string> keys)
  {
    keys = [];
    try
    {
      using var json = JsonDocument.Parse(body);
      if (json.RootElement.ValueKind != JsonValueKind.Object
        || !json.RootElement.TryGetProperty("missingRequiredKeys", out var array)
        || array.ValueKind != JsonValueKind.Array)
      {
        return false;
      }

      var names = new List<string>();
      foreach (var element in array.EnumerateArray())
      {
        if (names.Count >= MaxReportedKeys)
        {
          break;
        }

        if (element.ValueKind == JsonValueKind.String && element.GetString() is { } name && IsPlainKeyName(name))
        {
          names.Add(name);
        }
      }

      keys = names;
      return names.Count > 0;
    }
    catch (JsonException)
    {
      return false;
    }
  }
}

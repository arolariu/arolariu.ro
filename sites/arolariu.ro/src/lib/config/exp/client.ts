/**
 * @fileoverview The website's client for the exp configuration service.
 *
 * @remarks
 * A client is built from explicit options (settings, identity, and the functions it calls), so nothing is read from the
 * environment while this module loads and tests substitute fakes. It makes the two reads the website needs: the whole
 * run-time document, and one key. It does not cache and it does not own a circuit breaker; the callers do, because only
 * they know what a repeated read means.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/client
 */

import {addSpanEvent, injectTraceContextHeaders, logWithTrace, withSpan} from "@/instrumentation.server";
import {isConfigValueResponse, type ConfigValueResponse} from "@/lib/config/exp/cache";
import {ExpReadRefusedError, isExchangeWideStatus, isRecord} from "@/lib/config/exp/failure";
import {expIdentityHeaders, type ExpClientIdentity} from "@/lib/config/exp/identity";
import {jitteredDelayMs} from "@/lib/config/exp/policy";
import {EXP_SERVICE_TOKEN_SCOPE, type ExpSettings} from "@/lib/config/exp/settings";

/** The document set the website asks exp for. */
const WEBSITE_TARGET = "website" as const;

/** The interval the contract publishes when a document does not carry one. */
const DEFAULT_REFRESH_INTERVAL_SECONDS = 300;

/** The wait before the first retry of an expired deadline, before jitter. */
const RETRY_BASE_DELAY_MS = 1000;

/** What one run-time document request came to. */
export type ExpRunTimeResult =
  | Readonly<{kind: "document"; config: Readonly<Record<string, string>>; refreshIntervalSeconds: number}>
  | Readonly<{kind: "status"; status: number}>
  | Readonly<{kind: "malformed"; invalidKey?: string}>;

/** The reads the website makes from exp. */
export type ExpClient = Readonly<{
  /**
   * Reads the website's whole run-time document in one request.
   * @param options - `maxAttempts` overrides how many times an expired deadline is attempted.
   * @returns The outcome: a document, a non-OK status, or a body that is not a website document.
   * @throws {@link ExpRequestError} when the credential could not be acquired or the request itself failed.
   */
  fetchRunTimeDocument(options?: Readonly<{maxAttempts?: number}>): Promise<ExpRunTimeResult>;
  /**
   * Reads one key.
   * @param key - The canonical exp key name.
   * @returns The typed payload.
   * @throws {@link ExpReadRefusedError} when exp answered about only this key (for example an unknown name).
   */
  fetchConfigPayload(key: string): Promise<ConfigValueResponse>;
}>;

/** The inputs of {@link createExpClient}. */
export type ExpClientOptions = Readonly<{
  settings: ExpSettings;
  identity: ExpClientIdentity;
  /** Defaults to the global `fetch`, looked up at request time so a test can replace it. */
  fetchImpl?: typeof fetch;
  /** Defaults to a managed-identity token when the settings require Azure authentication, and to no token otherwise. */
  getBearerToken?: (signal?: AbortSignal) => Promise<string>;
  /** Defaults to OpenTelemetry context propagation. */
  injectTraceHeaders?: (headers: Headers) => Headers;
  /** Defaults to a timer; a test passes one that resolves at once. */
  sleep?: (milliseconds: number) => Promise<void>;
}>;

/** A run-time document request that failed before exp answered, with the stage that failed. */
export class ExpRequestError extends Error {
  /** `authentication` while acquiring the credential, `http` while talking to exp. */
  public readonly stage: "authentication" | "http";

  public constructor(stage: "authentication" | "http", cause: unknown) {
    super(`The exp request failed during ${stage}.`, {cause});
    this.name = "ExpRequestError";
    this.stage = stage;
  }
}

async function acquireAzureToken(signal?: AbortSignal): Promise<string> {
  const {getAzureCredential} = await import("@/lib/azure/credentials");
  const credential = getAzureCredential();
  const token = signal
    ? await credential.getToken(EXP_SERVICE_TOKEN_SCOPE, {abortSignal: signal})
    : await credential.getToken(EXP_SERVICE_TOKEN_SCOPE);

  // An unauthenticated request to exp can only be answered 401, so a missing token is the failure itself.
  if (!token?.token) {
    throw new Error("Azure credential returned no exp access token.");
  }
  return token.token;
}

function sleepFor(milliseconds: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/** A deadline that expired, as opposed to a failure of the network or of exp. */
function isDeadlineExpiry(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted && isRecord(error) && error["name"] === "TimeoutError";
}

function parseRunTimeDocument(payload: unknown): ExpRunTimeResult {
  if (!isRecord(payload) || payload["target"] !== WEBSITE_TARGET || !isRecord(payload["config"])) return {kind: "malformed"};

  const config: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload["config"])) {
    if (typeof value !== "string") return {kind: "malformed", invalidKey: key};
    config[key] = value;
  }

  const published = payload["refreshIntervalSeconds"];
  const refreshIntervalSeconds =
    typeof published === "number" && Number.isFinite(published) && published > 0 ? published : DEFAULT_REFRESH_INTERVAL_SECONDS;
  return {kind: "document", config, refreshIntervalSeconds};
}

function readRunTimeBody(response: Response, signal: AbortSignal): Promise<ExpRunTimeResult> {
  // The deadline also covers the body: a read aborted by the signal is retried like a stalled response.
  return response.json().then(
    (payload: unknown) => parseRunTimeDocument(payload),
    (error: unknown): ExpRunTimeResult => {
      if (signal.aborted) throw error;
      return {kind: "malformed"};
    },
  );
}

/**
 * Creates a client for exp.
 *
 * @param options - The settings, the identity to report, and optional replacements for the functions the client calls.
 * @returns A client that reads nothing from the environment.
 */
export function createExpClient(options: ExpClientOptions): ExpClient {
  const {settings, identity} = options;
  const callFetch: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const injectTraceHeaders = options.injectTraceHeaders ?? injectTraceContextHeaders;
  const sleep = options.sleep ?? sleepFor;
  const getBearerToken =
    options.getBearerToken ?? (async (signal?: AbortSignal) => (settings.useAzureAuth ? acquireAzureToken(signal) : ""));
  const baseUrl = settings.baseUrl.replace(/\/$/u, "");

  /** Checks the base URL without quoting it: a fetch error that names a URL with credentials would leak them into a span. */
  function assertUsableBaseUrl(): void {
    if (!URL.canParse(`${baseUrl}/`)) throw new Error("EXP_PROXY_URL must be a valid URL.");
    const {username, password} = new URL(`${baseUrl}/`);
    if (username || password) throw new Error("EXP_PROXY_URL must not contain credentials.");
  }

  async function buildHeaders(signal?: AbortSignal): Promise<Record<string, string>> {
    const baseHeaders = new Headers({"X-Exp-Target": WEBSITE_TARGET});
    const injected: Headers = injectTraceHeaders(baseHeaders);
    const headers = injected instanceof Headers ? injected : new Headers(baseHeaders);
    if (!(injected instanceof Headers)) {
      for (const [name, value] of new Headers(injected).entries()) headers.set(name, value);
    }

    // The trace id, when there is one, is the request id, so an exp log line joins the website trace that caused it.
    for (const [name, value] of Object.entries(expIdentityHeaders(identity, crypto.randomUUID().replaceAll("-", "")))) {
      if (name !== "X-Request-Id" || !headers.has(name)) headers.set(name, value);
    }

    const bearerToken = await getBearerToken(signal);
    if (bearerToken) headers.set("Authorization", `Bearer ${bearerToken}`);
    return Object.fromEntries(headers.entries());
  }

  async function fetchRunTimeDocument(requestOptions?: Readonly<{maxAttempts?: number}>): Promise<ExpRunTimeResult> {
    assertUsableBaseUrl();
    const endpoint = new URL(`${baseUrl}/api/v1/run-time`);
    endpoint.searchParams.set("for", WEBSITE_TARGET);
    endpoint.searchParams.set("label", settings.label);

    const maxAttempts = requestOptions?.maxAttempts ?? settings.runtimeMaxAttempts;
    const headers = await buildHeaders(AbortSignal.timeout(settings.authTimeoutMs)).catch((error: unknown): never => {
      throw new ExpRequestError("authentication", error);
    });

    for (let attempt = 1; ; attempt += 1) {
      const signal = AbortSignal.timeout(settings.runtimeFetchTimeoutMs);
      try {
        const response = await callFetch(endpoint.href, {cache: "no-store", redirect: "manual", headers, signal});
        if (!response.ok) return {kind: "status", status: response.status};
        return await readRunTimeBody(response, signal);
      } catch (error) {
        if (!isDeadlineExpiry(error, signal) || attempt >= maxAttempts) throw new ExpRequestError("http", error);

        logWithTrace(
          "warn",
          "Runtime configuration HTTP deadline expired; retrying before giving up",
          {attempt, maxAttempts, timeoutMs: settings.runtimeFetchTimeoutMs},
          "server",
        );
        await sleep(jitteredDelayMs(RETRY_BASE_DELAY_MS, attempt));
      }
    }
  }

  function fetchConfigPayload(key: string): Promise<ConfigValueResponse> {
    return withSpan("http.client.exp.config.fetch", async () => {
      assertUsableBaseUrl();
      addSpanEvent("exp.config.fetch.start", {key});

      const headers = await buildHeaders(AbortSignal.timeout(settings.authTimeoutMs)).catch((error: unknown): never => {
        throw new ExpRequestError("authentication", error);
      });
      const response = await callFetch(
        `${baseUrl}/api/v1/config?name=${encodeURIComponent(key)}&label=${encodeURIComponent(settings.label)}`,
        {
          cache: "no-store",
          // exp answers where it is asked; a redirect is a misconfiguration, and following it would replay the identity headers elsewhere.
          redirect: "manual",
          headers,
          signal: AbortSignal.timeout(settings.configFetchTimeoutMs),
        },
      );

      if (!response.ok) {
        addSpanEvent("exp.config.fetch.error", {key, status: response.status});
        logWithTrace("error", "exp returned non-OK status for config key", {key, status: response.status}, "server");
        if (response.status >= 400 && response.status < 500 && !isExchangeWideStatus(response.status)) {
          throw new ExpReadRefusedError(`Failed to fetch config '${key}' (status=${response.status}).`);
        }
        throw new Error(`Failed to fetch config '${key}' (status=${response.status}).`);
      }

      // JSON.parse quotes the start of the text it could not parse, so a body that is not JSON is reported without it;
      // an abort while reading (the deadline) is not a parse failure and passes through.
      const payload: unknown = await response.json().catch((error: unknown): never => {
        if (!isRecord(error) || error["name"] !== "SyntaxError") throw error;
        addSpanEvent("exp.config.fetch.invalid", {key});
        logWithTrace("error", "Invalid config response payload from exp", {key}, "server");
        throw new Error(`Invalid config response payload for key '${key}'.`);
      });
      if (!isConfigValueResponse(payload)) {
        addSpanEvent("exp.config.fetch.invalid", {key});
        logWithTrace("error", "Invalid config response payload from exp", {key}, "server");
        throw new Error(`Invalid config response payload for key '${key}'.`);
      }

      addSpanEvent("exp.config.fetch.complete", {key});
      return payload;
    });
  }

  return {fetchRunTimeDocument, fetchConfigPayload};
}

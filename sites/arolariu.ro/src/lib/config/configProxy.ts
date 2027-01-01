/**
 * @fileoverview Server-side-only config proxy client with per-key TTL caching
 * and typed config value helpers.
 *
 * Cloud deployments use `https://exp.arolariu.ro`; local deployments use
 * `http://exp`. EXP_PROXY_URL overrides the endpoint. Explicit INFRA=local
 * preserves local routing even when an Azure identity is configured.
 *
 * Startup fetches `/api/v1/run-time?for=website`; keys outside the initialized
 * snapshot use `/api/v1/config?name=<config-key>`. exp is the only source: no
 * dotenv or process-environment value ever substitutes for an exp value.
 *
 * Typed helpers (`fetchApiUrl`, `fetchApiJwtSecret`, `fetchResendApiKey`) return the
 * initialized exp value, or the exp proxy value when initialization has not supplied one.
 *
 * @module sites/arolariu.ro/src/lib/config/configProxy
 */

// eslint-disable-next-line n/no-extraneous-import -- server-only is a Next.js build-time marker
import "server-only";

import {addSpanEvent, injectTraceContextHeaders, logWithTrace, withSpan} from "@/instrumentation.server";
// ─────────────────────────────────────────────────────────────────────────────
// Types & runtime guards (consolidated from configCatalog.types.ts)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Typed payload returned by `/api/v1/config?name=<config-key>`.
 */
type ConfigValueResponse = Readonly<{
  name: string;
  value: string;
  availableForTargets: ReadonlyArray<string>;
  availableInDocuments: ReadonlyArray<string>;
  requiredInDocuments: ReadonlyArray<string>;
  description: string;
  usage: string;
  refreshIntervalSeconds: number;
  fetchedAt: string;
}>;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Runtime type guard for single-key config payloads.
 * @param value - Unknown payload to validate.
 * @returns True when payload matches the exp config-value response shape.
 */
export function isConfigValueResponse(value: unknown): value is ConfigValueResponse {
  if (!value || typeof value !== "object") return false;

  const candidate = value as Partial<ConfigValueResponse>;

  return (
    typeof candidate.name === "string"
    && typeof candidate.value === "string"
    && isStringArray(candidate.availableForTargets)
    && isStringArray(candidate.availableInDocuments)
    && isStringArray(candidate.requiredInDocuments)
    && typeof candidate.description === "string"
    && typeof candidate.usage === "string"
    && typeof candidate.refreshIntervalSeconds === "number"
    && typeof candidate.fetchedAt === "string"
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Server-side in-memory cache (consolidated from configCatalogCache.server.ts)
// ─────────────────────────────────────────────────────────────────────────────

type ConfigValueCacheEntry = Readonly<{
  payload: ConfigValueResponse;
  fetchedAt: number;
  requestedAt: number;
}>;

/**
 * The cache lives on `globalThis` because Next.js/Turbopack can instantiate this module once per bundle layer (instrumentation,
 * route handlers, server actions, the root layout). A module-local map would let two layers hold different values, or different
 * ages, for the same key, so a layer could serve an older value after another layer had already read a newer one.
 */
const CONFIG_VALUE_CACHE_KEY = Symbol.for("arolariu.ro.config.valueCache");

function configValueCache(): Map<string, ConfigValueCacheEntry> {
  const host = globalThis as {[CONFIG_VALUE_CACHE_KEY]?: Map<string, ConfigValueCacheEntry>};
  const existing = host[CONFIG_VALUE_CACHE_KEY];
  if (existing !== undefined) return existing;
  const created = new Map<string, ConfigValueCacheEntry>();
  Object.defineProperty(globalThis, CONFIG_VALUE_CACHE_KEY, {value: created, configurable: true, writable: true});
  return created;
}

/**
 * Returns a cached config value when its server-declared TTL has not elapsed.
 * @param key - Canonical config key name used as the cache key.
 * @returns Cached config payload or null when stale or missing.
 */
export function getCachedConfigValue(key: string): ConfigValueResponse | null {
  const cached = configValueCache().get(key);
  if (!cached) return null;

  const ttlMs = cached.payload.refreshIntervalSeconds * 1000;
  if (Date.now() - cached.fetchedAt >= ttlMs) return null;

  return cached.payload;
}

/**
 * Returns a cached config value regardless of TTL (stale-while-revalidate).
 * Used when the circuit breaker is open to serve stale data rather than crash.
 * @param key - Canonical config key name.
 * @returns Cached payload (possibly stale) or null if never fetched.
 */
function getStaleConfigValue(key: string): ConfigValueResponse | null {
  return configValueCache().get(key)?.payload ?? null;
}

/**
 * Stores a resolved config value response in the process-local cache.
 * @param key - Canonical config key name used as the cache key.
 * @param payload - Typed single-key config payload returned by exp.
 * @param requestedAt - When the read that produced `payload` started. A read that started earlier than the cached entry's read
 * never replaces it, so two bundle layers that each hit exp cannot leave the older answer behind the newer one.
 */
export function setCachedConfigValue(key: string, payload: ConfigValueResponse, requestedAt: number = Date.now()): void {
  const cache = configValueCache();
  const existing = cache.get(key);
  if (existing !== undefined && existing.requestedAt > requestedAt) return;

  cache.set(key, {payload, fetchedAt: Date.now(), requestedAt});
}

/**
 * Invalidates one cached config value or clears the entire cache.
 * @param key - Optional config key to evict.
 */
export function invalidateConfigValueCache(key?: string): void {
  if (key) {
    configValueCache().delete(key);
    return;
  }

  configValueCache().clear();
}

/** Whether a managed identity client ID is available; local use does not imply cloud hosting. */
const HAS_AZURE_CLIENT_ID = Boolean(process.env["AZURE_CLIENT_ID"]);
const INFRASTRUCTURE = process.env["INFRA"]?.trim().toLowerCase();
const IS_CLOUD_DEPLOYMENT =
  INFRASTRUCTURE === "azure" || Boolean(process.env["WEBSITE_INSTANCE_ID"]) || (INFRASTRUCTURE !== "local" && HAS_AZURE_CLIENT_ID);

/**
 * Azure AD token scope for the experiments service.
 * Used for Managed Identity bearer-token acquisition in Azure deployments.
 */
export const EXP_SERVICE_TOKEN_SCOPE = "api://950ac239-5c2c-4759-bd83-911e68f6a8c9/.default" as const;

/** Azure-hosted exp service URL. */
const AZURE_EXP_URL = "https://exp.arolariu.ro";
// eslint-disable-next-line sonarjs/no-clear-text-protocols -- local exp uses its Docker-internal HTTP endpoint
const LOCAL_EXP_URL = "http://exp";

/**
 * Base URL for the experiments / config service.
 *
 * Priority: EXP_PROXY_URL > cloud deployment detection > Docker default.
 * Explicit INFRA=local retains local routing even when Azure credentials exist.
 * Bare-metal dev sets EXP_PROXY_URL=http://localhost:5002 to reach bare-metal exp.
 */
export const EXP_BASE_URL: string = process.env["EXP_PROXY_URL"]?.trim() || (IS_CLOUD_DEPLOYMENT ? AZURE_EXP_URL : LOCAL_EXP_URL);

/** Whether to acquire Azure AD tokens — only when targeting the Azure-hosted exp instance. */
const USE_AZURE_AUTH = URL.canParse(EXP_BASE_URL) && new URL(EXP_BASE_URL).origin === AZURE_EXP_URL;

const WEBSITE_TARGET = "website" as const;

/** The private keys the startup document must carry. Each is kept in the snapshot, which the typed readers serve. */
const RUNTIME_REQUIRED_KEYS = [
  "Auth:Clerk:SecretKey",
  "Auth:JWT:Secret",
  "Auth:JWT:Issuer",
  "Auth:JWT:Audience",
  "Communication:Email:ApiKey",
  "Endpoints:Service:Api",
  "Endpoints:Storage:Blob",
] as const;

/** Clerk's SDK reads its secret from the process environment, so this is the only snapshot value mirrored there. */
const RUNTIME_ENVIRONMENT_BRIDGE = {"Auth:Clerk:SecretKey": "CLERK_SECRET_KEY"} as const;

/**
 * The startup snapshot lives on `globalThis` because Next.js/Turbopack can instantiate this module once per bundle layer
 * (instrumentation, route handlers, server actions); a module-local variable would leave every layer but the one that ran
 * the startup fetch without the snapshot.
 */
const RUNTIME_SNAPSHOT_KEY = Symbol.for("arolariu.ro.config.runtimeSnapshot");

function readRuntimeConfiguration(): Readonly<Record<string, string>> | null {
  type RuntimeSnapshotHost = {[RUNTIME_SNAPSHOT_KEY]?: Readonly<Record<string, string>>};
  return (globalThis as RuntimeSnapshotHost)[RUNTIME_SNAPSHOT_KEY] ?? null;
}

/**
 * Timeout for individual exp config reads.
 * Cloud: 10 seconds. Bootstrap has a separate cold-start budget.
 * Local: 2 seconds — exp runs beside the website, so a slower answer means it is unhealthy; the read fails.
 */
const CONFIG_FETCH_TIMEOUT_MS = IS_CLOUD_DEPLOYMENT ? 10_000 : 2000;
const CONFIG_AUTHENTICATION_TIMEOUT_MS = 30_000;
const RUNTIME_CONFIG_FETCH_TIMEOUT_MS = IS_CLOUD_DEPLOYMENT ? 30_000 : 2000;
const RUNTIME_CONFIG_MAX_ATTEMPTS = IS_CLOUD_DEPLOYMENT ? 3 : 1;
const RUNTIME_CONFIG_RETRY_DELAY_MS = 1000;

const SAFE_FAILURE_IDENTIFIERS = new Set([
  "Error",
  "TypeError",
  "ReferenceError",
  "AbortError",
  "TimeoutError",
  "RestError",
  "AggregateAuthenticationError",
  "AuthenticationError",
  "AuthenticationRequiredError",
  "CredentialUnavailableError",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "CERT_HAS_EXPIRED",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
  "ERR_MODULE_NOT_FOUND",
  "MODULE_NOT_FOUND",
]);

function describeConfigurationFailure(failure: unknown): string {
  const failures: unknown[] = [failure];
  const identifiers = new Set<string>();
  for (let index = 0; index < failures.length && index < 8; index += 1) {
    const current = failures[index];
    const {name, code, statusCode, cause, errors} = isRecord(current) ? current : {};
    [name, code]
      .filter((value): value is string => typeof value === "string")
      .filter((value) => SAFE_FAILURE_IDENTIFIERS.has(value))
      .forEach((value) => identifiers.add(value));
    if (typeof statusCode === "number" && Number.isSafeInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
      identifiers.add(`status=${statusCode}`);
    }
    if (cause) failures.push(cause);
    if (Array.isArray(errors)) failures.push(...errors.slice(0, 5));
  }
  return [...identifiers].join(",") || "unknown";
}

/**
 * Azure App Configuration label derived from `SITE_ENV`.
 *
 * When `SITE_ENV` equals `"PRODUCTION"` the PRODUCTION label is requested;
 * all other values (including absent) resolve to the DEVELOPMENT label.
 */
const CONFIG_LABEL: string = (process.env["SITE_ENV"] ?? "").trim().toUpperCase() === "PRODUCTION" ? "PRODUCTION" : "DEVELOPMENT";

/**
 * Acquires a Bearer token for the experiments service.
 * Returns an empty string when not targeting the Azure-hosted exp instance.
 */
async function getBearerToken(signal?: AbortSignal): Promise<string> {
  if (!USE_AZURE_AUTH) return "";

  const {getAzureCredential} = await import("@/lib/azure/credentials");
  const credential = getAzureCredential();
  const token = signal
    ? await credential.getToken(EXP_SERVICE_TOKEN_SCOPE, {abortSignal: signal})
    : await credential.getToken(EXP_SERVICE_TOKEN_SCOPE);

  if (signal && !token?.token) {
    throw new Error("Azure credential returned no exp access token.");
  }
  return token?.token ?? "";
}

/**
 * Builds request headers for exp proxy requests.
 */
async function getRequestHeaders(signal?: AbortSignal): Promise<Record<string, string>> {
  const baseHeaders = new Headers({"X-Exp-Target": WEBSITE_TARGET});
  const injectedHeaders = injectTraceContextHeaders(baseHeaders);
  const headers = injectedHeaders instanceof Headers ? injectedHeaders : new Headers(baseHeaders);

  if (!(injectedHeaders instanceof Headers)) {
    for (const [key, value] of new Headers(injectedHeaders).entries()) {
      headers.set(key, value);
    }
  }

  const bearerToken = await getBearerToken(signal);
  if (bearerToken) headers.set("Authorization", `Bearer ${bearerToken}`);
  return Object.fromEntries(headers.entries());
}

/**
 * Circuit breaker: once an exp read fails, skip further network calls for 30 seconds so a struggling exp is not
 * hammered. exp is required in every deployment (Aspire starts it first), so the same short cooldown applies locally.
 */
let expCircuitOpen = false;
let expCircuitOpenedAt = 0;
const CIRCUIT_RESET_MS = 30_000;

/** Client errors that describe the whole exchange (credentials, timeout, throttling) rather than one key. */
const EXCHANGE_WIDE_CLIENT_STATUSES: ReadonlySet<number> = new Set([401, 403, 408, 425, 429]);

/**
 * A read that says nothing new about exp's health, so it must not (re)arm the circuit: one refused without a request
 * because the circuit is already open, or one exp answered about only the requested key (for example an unknown name).
 */
class ExpReadRefusedError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ExpReadRefusedError";
  }
}

function isExpCircuitOpen(): boolean {
  if (!expCircuitOpen) return false;
  if (Date.now() - expCircuitOpenedAt > CIRCUIT_RESET_MS) {
    expCircuitOpen = false;
    return false;
  }
  return true;
}

/** Reads already on the wire, so concurrent callers of one key share a single request. */
const inflightConfigPayloads = new Map<string, Promise<ConfigValueResponse>>();

/**
 * Fetches one typed config payload from exp, honoring the process-local cache.
 * When the circuit breaker is open, returns stale cached values if available
 * rather than throwing — this prevents cold-start crashes when exp is down.
 * @param key - Canonical exp config key name.
 * @returns Typed single-key payload.
 */
async function getConfigPayload(key: string): Promise<ConfigValueResponse> {
  const cachedPayload = getCachedConfigValue(key);
  if (cachedPayload) {
    logWithTrace("debug", "Config cache hit", {key, source: "cache"}, "server");
    return cachedPayload;
  }

  // A read already on the wire answers every caller of its key, even if another key opened the circuit meanwhile.
  const pending = inflightConfigPayloads.get(key);
  if (pending) return pending;

  if (isExpCircuitOpen()) {
    // Return stale cache entry if one exists (ignore TTL when circuit is open)
    const staleEntry = getStaleConfigValue(key);
    if (staleEntry) {
      logWithTrace("debug", "Circuit open — returning stale cached value", {key}, "server");
      return staleEntry;
    }
    throw new ExpReadRefusedError(`exp circuit breaker open — skipping fetch for '${key}'`);
  }

  const request = requestConfigPayload(key).finally(() => {
    inflightConfigPayloads.delete(key);
  });
  inflightConfigPayloads.set(key, request);
  return request;
}

function requestConfigPayload(key: string): Promise<ConfigValueResponse> {
  const requestedAt = Date.now();
  return withSpan("http.client.exp.config.fetch", async () => {
    addSpanEvent("exp.config.fetch.start", {key});

    const headers = await getRequestHeaders();
    const response = await fetch(
      `${EXP_BASE_URL}/api/v1/config?name=${encodeURIComponent(key)}&label=${encodeURIComponent(CONFIG_LABEL)}`,
      {
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(CONFIG_FETCH_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      addSpanEvent("exp.config.fetch.error", {key, status: response.status});
      logWithTrace("error", "exp returned non-OK status for config key", {key, status: response.status}, "server");
      if (response.status >= 400 && response.status < 500 && !EXCHANGE_WIDE_CLIENT_STATUSES.has(response.status)) {
        throw new ExpReadRefusedError(`Failed to fetch config '${key}' (status=${response.status}).`);
      }
      throw new Error(`Failed to fetch config '${key}' (status=${response.status}).`);
    }

    const payload: unknown = await response.json();
    if (!isConfigValueResponse(payload)) {
      addSpanEvent("exp.config.fetch.invalid", {key});
      logWithTrace("error", "Invalid config response payload from exp", {key}, "server");
      throw new Error(`Invalid config response payload for key '${key}'.`);
    }

    setCachedConfigValue(key, payload, requestedAt);
    addSpanEvent("exp.config.fetch.complete", {key, cached: true});
    logWithTrace("debug", "Config fetched from exp and cached", {key}, "server");
    return payload;
  });
}

/**
 * Fetches a single config value from exp.
 * Server-only — guarded by the `server-only` package import.
 */
export async function fetchConfigValue(key: string): Promise<string> {
  const runtimeConfiguration = readRuntimeConfiguration();
  const initializedValue = runtimeConfiguration && Object.hasOwn(runtimeConfiguration, key) ? runtimeConfiguration[key] : undefined;
  if (initializedValue !== undefined) return initializedValue;

  try {
    const payload = await getConfigPayload(key);
    return payload.value;
  } catch (error) {
    // A refused call is not a fresh failure: re-arming the cooldown here would keep the circuit open for as long as
    // callers keep asking. A per-key rejection is not an exp outage either.
    if (!(error instanceof ExpReadRefusedError)) {
      expCircuitOpen = true;
      expCircuitOpenedAt = Date.now();
      logWithTrace("warn", `Failed to fetch config key "${key}" from exp — circuit breaker tripped`, {key, error: String(error)}, "server");
    }
    throw error;
  }
}

/**
 * Fetches multiple config values in parallel.
 */
export async function fetchConfigValues(keys: string[]): Promise<Record<string, string>> {
  const entries = await Promise.all(keys.map(async (key) => [key, await fetchConfigValue(key)] as const));

  return Object.fromEntries(entries);
}

/** Invalidates one cached config value or the entire cache. */
export function invalidateConfigCache(key?: string): void {
  invalidateConfigValueCache(key);
}

/** Outcome of one runtime configuration request whose response body was consumed within its deadline. */
type RuntimeConfigurationFetchResult =
  | {readonly kind: "status"; readonly status: number}
  | {readonly kind: "malformed"}
  | {readonly kind: "document"; readonly payload: unknown};

async function fetchRuntimeConfigurationDocument(
  endpoint: string,
  headers: Record<string, string>,
): Promise<RuntimeConfigurationFetchResult> {
  for (let attempt = 1; ; attempt += 1) {
    const signal = AbortSignal.timeout(RUNTIME_CONFIG_FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint, {cache: "no-store", headers, signal});
      if (!response.ok) return {kind: "status", status: response.status};

      // The deadline also covers the body: a read aborted by the signal is retried like a stalled response.
      return await response.json().then(
        (payload: unknown): RuntimeConfigurationFetchResult => ({kind: "document", payload}),
        (error: unknown): RuntimeConfigurationFetchResult => {
          if (signal.aborted) throw error;
          return {kind: "malformed"};
        },
      );
    } catch (error) {
      if (!signal.aborted || !isRecord(error) || error["name"] !== "TimeoutError" || attempt >= RUNTIME_CONFIG_MAX_ATTEMPTS) throw error;

      logWithTrace(
        "warn",
        "Runtime configuration HTTP deadline expired; retrying before startup fails",
        {attempt, maxAttempts: RUNTIME_CONFIG_MAX_ATTEMPTS, timeoutMs: RUNTIME_CONFIG_FETCH_TIMEOUT_MS},
        "server",
      );
      await new Promise<void>((resolve) => {
        setTimeout(resolve, RUNTIME_CONFIG_RETRY_DELAY_MS);
      });
    }
  }
}

/**
 * Initializes private environment configuration before Next.js serves requests.
 *
 * @remarks
 * Called by the existing Node.js instrumentation hook. Fetches the complete exp
 * runtime document and retains it for server-side reads. The snapshot is taken once per process and nothing
 * refreshes it, so a runtime value rotated in exp is picked up only after the website restarts. Only the Clerk
 * secret is mirrored into `process.env`, because the Clerk SDK reads it there; every other value is read through
 * the typed helpers. Cloud HTTP deadlines,
 * which cover both the response headers and body, allow up to three attempts
 * with fresh 30-second budgets before startup fails. Local deployments use one
 * two-second attempt.
 * An unreachable exp, an exceeded deadline, or an invalid document stops initialization in every
 * deployment; no dotenv value is retained in its place. Public configuration is supplied at build time from
 * exp's build-time document.
 * Build workers never fetch private values, and runtime values are never logged.
 *
 * @returns Resolves when the runtime environment configuration is initialized.
 * @throws When SITE_ENV is missing/unsupported, exp is unavailable, or its configuration is invalid.
 */
export async function initializeRuntimeEnvironmentConfiguration(): Promise<void> {
  const environment = process.env["SITE_ENV"]?.trim().toUpperCase();
  if (environment !== "PRODUCTION" && environment !== "DEVELOPMENT") {
    throw new Error("SITE_ENV must be set to PRODUCTION or DEVELOPMENT before runtime configuration can be initialized.");
  }
  if (process.env["NEXT_PHASE"] === "phase-production-build") return;

  const endpointUrl = `${EXP_BASE_URL.replace(/\/$/u, "")}/api/v1/run-time`;
  if (!URL.canParse(endpointUrl)) {
    throw new Error("EXP_PROXY_URL must be a valid URL.");
  }
  const endpoint = new URL(endpointUrl);
  endpoint.searchParams.set("for", WEBSITE_TARGET);
  endpoint.searchParams.set("label", environment);

  let stage: "authentication" | "http" = "authentication";
  const startedAt = Date.now();
  const result = await getRequestHeaders(AbortSignal.timeout(CONFIG_AUTHENTICATION_TIMEOUT_MS))
    .then((headers) => {
      stage = "http";
      return fetchRuntimeConfigurationDocument(endpoint.href, headers);
    })
    .catch((error: unknown): never => {
      const identityEndpointConfigured = Boolean(process.env["IDENTITY_ENDPOINT"] || process.env["MSI_ENDPOINT"]);
      throw new Error(
        `Unable to fetch private runtime configuration from exp (stage=${stage}; `
          + `failure=${describeConfigurationFailure(error)}; elapsedMs=${Date.now() - startedAt}; `
          + `identityEndpointConfigured=${identityEndpointConfigured}).`,
      );
    });
  if (result.kind === "status") {
    throw new Error(`Failed to fetch private runtime configuration from exp (status=${result.status}).`);
  }
  if (result.kind === "malformed") {
    throw new Error("Invalid website runtime configuration document from exp.");
  }

  const {payload} = result;
  if (!isRecord(payload) || payload["target"] !== "website" || !isRecord(payload["config"])) {
    throw new Error("Invalid website runtime configuration document from exp.");
  }

  const entries = Object.entries(payload["config"]).map(([key, value]) => {
    if (typeof value !== "string") {
      throw new TypeError(`Invalid runtime configuration value: ${key}.`);
    }
    return [key, value] as const;
  });
  const config: Readonly<Record<string, string>> = Object.fromEntries(entries);
  if (config["Site:Environment"]?.trim().toUpperCase() !== environment) {
    throw new Error(`Runtime configuration environment does not match ${environment}. Check the exp configuration label.`);
  }
  for (const key of RUNTIME_REQUIRED_KEYS) {
    const value = config[key];
    if (value === undefined || (key !== "Communication:Email:ApiKey" && !value.trim())) {
      throw new Error(`Missing private runtime configuration: ${key}. Configure the ${environment} label in exp.`);
    }
  }
  for (const [key, variable] of Object.entries(RUNTIME_ENVIRONMENT_BRIDGE)) {
    const value = config[key];
    if (value !== undefined) process.env[variable] = value;
  }
  Object.defineProperty(globalThis, RUNTIME_SNAPSHOT_KEY, {value: config, configurable: true, writable: true});
  logWithTrace(
    "info",
    "Private runtime environment configuration initialized",
    {count: RUNTIME_REQUIRED_KEYS.length, environment},
    "server",
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Typed config value helpers
// ─────────────────────────────────────────────────────────────────────────────

/** exp config key for the backend REST API base URL. */
const EXP_KEY_API_URL = "Endpoints:Service:Api" as const;

/** exp config key for the HS256 JWT signing secret. */
const EXP_KEY_API_JWT_SECRET = "Auth:JWT:Secret" as const;

/** exp config key for the Resend transactional-email API key (optional). */
const EXP_KEY_RESEND_API_KEY = "Communication:Email:ApiKey" as const;

/**
 * Returns the backend REST API base URL.
 *
 * @remarks
 * Returns the value from the initialized runtime document, or from the exp proxy when
 * initialization has not supplied one. No environment variable substitutes for it.
 *
 * @returns Base URL string (e.g. `"https://api.arolariu.ro"`); rejects when exp cannot supply it, so an outage is never mistaken for an empty value.
 */
export async function fetchApiUrl(): Promise<string> {
  return fetchConfigValue(EXP_KEY_API_URL);
}

/**
 * Returns the HS256 JWT signing secret used to mint BFF tokens.
 *
 * @remarks
 * Returns the value from the initialized runtime document, or from the exp proxy when
 * initialization has not supplied one. No environment variable substitutes for it.
 *
 * **Security**: The returned value is a cryptographic secret.  Never log,
 * serialise, or forward it to the browser.
 *
 * @returns Base64-encoded HS256 signing secret; rejects when exp cannot supply it.
 */
export async function fetchApiJwtSecret(): Promise<string> {
  return fetchConfigValue(EXP_KEY_API_JWT_SECRET);
}

/**
 * Returns the Resend transactional-email API key.
 *
 * @remarks
 * Returns the value from the initialized runtime document, or from the exp proxy when
 * initialization has not supplied one. An explicitly empty exp value disables delivery.
 * No environment variable substitutes for it.
 *
 * **Security**: The returned value is a secret API key.  Never log,
 * serialise, or forward it to the browser.
 *
 * @returns Resend API key string, or an empty string when exp explicitly holds none (email disabled); rejects when exp cannot supply it.
 */
export async function fetchResendApiKey(): Promise<string> {
  return fetchConfigValue(EXP_KEY_RESEND_API_KEY);
}

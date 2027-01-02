/**
 * @fileoverview Server-side-only facade over the exp configuration client: single-key reads with a per-key cache, the
 * startup read of the run-time document, and typed config value helpers.
 *
 * Cloud deployments use `https://exp.arolariu.ro`; local deployments use `http://exp`. EXP_PROXY_URL overrides the
 * endpoint. Explicit INFRA=local preserves local routing even when an Azure identity is configured.
 *
 * Startup fetches `/api/v1/run-time?for=website` once and installs it as a snapshot. The snapshot is live: a read that
 * finds it older than the interval exp published starts one background refresh and is still answered from the snapshot,
 * so a run-time value rotated in exp reaches this process within about two intervals without a restart. Keys outside the
 * snapshot use `/api/v1/config?name=<config-key>`. exp is the only source: no dotenv or process-environment value ever
 * substitutes for an exp value.
 *
 * Typed helpers (`fetchApiUrl`, `fetchApiJwtSecret`, `fetchApiJwtIssuer`, `fetchApiJwtAudience`, `fetchResendApiKey`) return the
 * snapshot value, or the exp
 * single-key value when initialization has not supplied one.
 *
 * Connection settings and the client identity are resolved when a request is made, never when this module loads.
 *
 * @module sites/arolariu.ro/src/lib/config/configProxy
 */

// eslint-disable-next-line n/no-extraneous-import -- server-only is a Next.js build-time marker
import "server-only";

import {logWithTrace} from "@/instrumentation.server";
import {
  getCachedConfigValue,
  getStaleConfigValue,
  invalidateConfigValueCache,
  setCachedConfigValue,
  type ConfigValueResponse,
} from "@/lib/config/exp/cache";
import {createExpClient, ExpRequestError, type ExpClient} from "@/lib/config/exp/client";
import {describeConfigurationFailure, describeKeyName, ExpReadRefusedError} from "@/lib/config/exp/failure";
import {resolveExpIdentity, type ExpClientIdentity} from "@/lib/config/exp/identity";
import {createCircuitBreaker, type CircuitBreaker} from "@/lib/config/exp/policy";
import {resolveExpSettings} from "@/lib/config/exp/settings";
import {
  installSnapshot,
  mirrorRuntimeEnvironment,
  readSnapshotValue,
  refreshSnapshotIfStale,
  RUNTIME_REQUIRED_KEYS,
  validateRunTimeConfig,
} from "@/lib/config/exp/snapshot";

export {getCachedConfigValue, invalidateConfigValueCache, isConfigValueResponse, setCachedConfigValue} from "@/lib/config/exp/cache";
export {EXP_SERVICE_TOKEN_SCOPE} from "@/lib/config/exp/settings";

/**
 * Base URL for the experiments / config service.
 *
 * Priority: EXP_PROXY_URL > cloud deployment detection > Docker default.
 * Explicit INFRA=local retains local routing even when Azure credentials exist.
 * Bare-metal dev sets EXP_PROXY_URL=http://localhost:5002 to reach bare-metal exp.
 *
 * @returns The base URL for the environment as it is now.
 */
export function getExpBaseUrl(): string {
  return resolveExpSettings(process.env).baseUrl;
}

/** The identity is fixed for the life of the process, so it is resolved once. */
let expIdentity: ExpClientIdentity | null = null;

function createClient(): ExpClient {
  expIdentity ??= resolveExpIdentity(process.env);
  return createExpClient({settings: resolveExpSettings(process.env), identity: expIdentity});
}

/**
 * Circuit breaker: once an exp read fails, skip further network calls for 30 seconds so a struggling exp is not
 * hammered. exp is required in every deployment (Aspire starts it first), so the same short cooldown applies locally.
 */
const expCircuit: CircuitBreaker = createCircuitBreaker(30_000);

/** Reads already on the wire, so concurrent callers of one key share a single request. */
const inflightConfigPayloads = new Map<string, Promise<ConfigValueResponse>>();

async function readAndCachePayload(key: string): Promise<ConfigValueResponse> {
  const requestedAt = Date.now();
  const payload = await createClient().fetchConfigPayload(key);
  setCachedConfigValue(key, payload, requestedAt);
  logWithTrace("debug", "Config fetched from exp and cached", {key}, "server");
  return payload;
}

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

  if (expCircuit.isOpen()) {
    // Return stale cache entry if one exists (ignore TTL when circuit is open)
    const staleEntry = getStaleConfigValue(key);
    if (staleEntry) {
      logWithTrace("debug", "Circuit open — returning stale cached value", {key}, "server");
      return staleEntry;
    }
    throw new ExpReadRefusedError(`exp circuit breaker open — skipping fetch for '${key}'`);
  }

  const request = readAndCachePayload(key).finally(() => {
    inflightConfigPayloads.delete(key);
  });
  inflightConfigPayloads.set(key, request);
  return request;
}

/**
 * Fetches a single config value from exp.
 * Server-only — guarded by the `server-only` package import.
 *
 * @remarks
 * A key in the run-time snapshot is answered from it, and an old snapshot starts a background refresh; any other key is
 * read from exp and cached for the TTL exp declares.
 */
export async function fetchConfigValue(key: string): Promise<string> {
  const snapshotValue = readSnapshotValue(key);
  if (snapshotValue !== undefined) {
    refreshSnapshotIfStale(createClient);
    return snapshotValue;
  }

  try {
    const payload = await getConfigPayload(key);
    return payload.value;
  } catch (error) {
    // A refused call is not a fresh failure: re-arming the cooldown here would keep the circuit open for as long as
    // callers keep asking. A per-key rejection is not an exp outage either.
    if (!(error instanceof ExpReadRefusedError)) {
      expCircuit.trip();
      logWithTrace(
        "warn",
        `Failed to fetch config key "${key}" from exp — circuit breaker tripped`,
        {key, error: describeConfigurationFailure(error)},
        "server",
      );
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

/**
 * Initializes private environment configuration before Next.js serves requests.
 *
 * @remarks
 * Called by the existing Node.js instrumentation hook. Fetches the complete exp run-time document and retains it as the
 * snapshot that the typed readers serve; after startup, the snapshot refreshes itself in the background. Only the Clerk
 * secret is mirrored into `process.env`, because the Clerk SDK reads it there once; every other value is read through the
 * typed helpers, so a rotated value applies without a restart while a rotated Clerk secret is logged as needing one.
 * Cloud HTTP deadlines, which cover both the response headers and body, allow up to three attempts
 * with fresh 30-second budgets, separated by short jittered waits, before startup fails; acquiring the Azure token has its own
 * 30-second budget first, so a fully unreachable exp can delay startup by about two minutes. Local deployments use one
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

  const startedAt = Date.now();
  const result = await createClient()
    .fetchRunTimeDocument()
    .catch((error: unknown): never => {
      if (!(error instanceof ExpRequestError)) throw error;

      const identityEndpointConfigured = Boolean(process.env["IDENTITY_ENDPOINT"] || process.env["MSI_ENDPOINT"]);
      throw new Error(
        `Unable to fetch private runtime configuration from exp (stage=${error.stage}; `
          + `failure=${describeConfigurationFailure(error)}; elapsedMs=${Date.now() - startedAt}; `
          + `identityEndpointConfigured=${identityEndpointConfigured}).`,
      );
    });
  if (result.kind === "status") {
    throw new Error(`Failed to fetch private runtime configuration from exp (status=${result.status}).`);
  }
  if (result.kind === "malformed") {
    throw result.invalidKey === undefined
      ? new Error("Invalid website runtime configuration document from exp.")
      : new TypeError(`Invalid runtime configuration value: ${describeKeyName(result.invalidKey)}.`);
  }

  const invalid = validateRunTimeConfig(result.config, environment);
  if (invalid !== undefined) throw new Error(invalid);

  mirrorRuntimeEnvironment(result.config);
  installSnapshot(result.config, result.refreshIntervalSeconds);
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

/** exp config key for the `iss` claim the API requires on every token. */
const EXP_KEY_API_JWT_ISSUER = "Auth:JWT:Issuer" as const;

/** exp config key for the `aud` claim the API requires on every token. */
const EXP_KEY_API_JWT_AUDIENCE = "Auth:JWT:Audience" as const;

/** exp config key for the Resend transactional-email API key (optional). */
const EXP_KEY_RESEND_API_KEY = "Communication:Email:ApiKey" as const;

/**
 * Returns the backend REST API base URL.
 *
 * @remarks
 * Returns the value from the live runtime snapshot, or from the exp proxy when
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
 * Returns the value from the live runtime snapshot, or from the exp proxy when
 * initialization has not supplied one. No environment variable substitutes for it.
 * A secret rotated in exp reaches this process within about two refresh intervals, and the
 * API picks it up on its own cadence, so rotate it with the procedure in docs/configuration/README.md.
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
 * Returns the `iss` claim BFF tokens must carry, which is the issuer the API validates against.
 *
 * @remarks
 * Served from the live runtime snapshot like the signing secret, so the website and the API read the same value from exp
 * and a rotated issuer reaches both without a restart (each on its own cadence).
 *
 * @returns The issuer string; rejects when exp cannot supply it.
 */
export async function fetchApiJwtIssuer(): Promise<string> {
  return fetchConfigValue(EXP_KEY_API_JWT_ISSUER);
}

/**
 * Returns the `aud` claim BFF tokens must carry, which is the audience the API validates against.
 *
 * @remarks
 * Served from the live runtime snapshot; see {@link fetchApiJwtIssuer}.
 *
 * @returns The audience string; rejects when exp cannot supply it.
 */
export async function fetchApiJwtAudience(): Promise<string> {
  return fetchConfigValue(EXP_KEY_API_JWT_AUDIENCE);
}

/**
 * Returns the Resend transactional-email API key.
 *
 * @remarks
 * Returns the value from the live runtime snapshot, or from the exp proxy when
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

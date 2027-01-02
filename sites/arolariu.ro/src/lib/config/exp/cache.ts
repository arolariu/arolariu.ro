/**
 * @fileoverview The typed exp single-key payload, its runtime guard, and the process-wide per-key cache.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/cache
 */

/**
 * Typed payload returned by `/api/v1/config?name=<config-key>`.
 */
export type ConfigValueResponse = Readonly<{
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
export function getStaleConfigValue(key: string): ConfigValueResponse | null {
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

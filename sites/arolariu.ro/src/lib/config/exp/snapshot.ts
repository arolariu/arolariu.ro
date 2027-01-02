/**
 * @fileoverview The website's copy of exp's run-time document, kept fresh by stale-while-revalidate.
 *
 * @remarks
 * Startup installs the document once. After that, a read that finds the snapshot older than the interval exp published
 * starts one background refresh and is still answered from the snapshot, so no request waits on exp and there is no
 * timer to keep alive: a process that nobody asks simply does not poll. A refresh that fails or brings an invalid
 * document leaves the last known values in place, warns, and is not tried again for 30 seconds after the failure.
 *
 * The state lives on `globalThis` because Next.js/Turbopack can instantiate this module once per bundle layer
 * (instrumentation, route handlers, server actions); a module-local variable would leave every layer but the one that
 * ran the startup fetch without the snapshot.
 *
 * @module sites/arolariu.ro/src/lib/config/exp/snapshot
 */

import {logWithTrace} from "@/instrumentation.server";
import type {ExpClient} from "@/lib/config/exp/client";
import {describeConfigurationFailure, describeKeyName} from "@/lib/config/exp/failure";

/** The private keys the run-time document must carry. Each is kept in the snapshot, which the typed readers serve. */
export const RUNTIME_REQUIRED_KEYS = [
  "Auth:Clerk:SecretKey",
  "Auth:JWT:Secret",
  "Auth:JWT:Issuer",
  "Auth:JWT:Audience",
  "Communication:Email:ApiKey",
  "Endpoints:Service:Api",
  "Endpoints:Storage:Blob",
] as const;

/** Clerk's SDK reads its secret from the process environment once, so this is the only snapshot value mirrored there. */
const RUNTIME_ENVIRONMENT_BRIDGE = {"Auth:Clerk:SecretKey": "CLERK_SECRET_KEY"} as const;

/** The keys whose new value cannot reach the process without a restart. */
export const RESTART_REQUIRED_KEYS = Object.keys(RUNTIME_ENVIRONMENT_BRIDGE) as Array<keyof typeof RUNTIME_ENVIRONMENT_BRIDGE>;

const MIN_INTERVAL_SECONDS = 30;
const MAX_INTERVAL_SECONDS = 3600;
const FAILURE_BACKOFF_MS = 30_000;
/** One token acquisition plus one request, each bounded at 30 s in the cloud, with slack; a refresh still pending after this is abandoned. */
const REFRESH_DEADLINE_MS = 90_000;

type SnapshotState = {
  values: Readonly<Record<string, string>>;
  fetchedAt: number;
  refreshIntervalMs: number;
  refreshing: boolean;
  retryNotBefore: number;
};

const SNAPSHOT_KEY = Symbol.for("arolariu.ro.config.runtimeSnapshot");

function readState(): SnapshotState | undefined {
  return (globalThis as {[SNAPSHOT_KEY]?: SnapshotState})[SNAPSHOT_KEY];
}

function intervalMs(refreshIntervalSeconds: number): number {
  return Math.min(Math.max(refreshIntervalSeconds, MIN_INTERVAL_SECONDS), MAX_INTERVAL_SECONDS) * 1000;
}

/**
 * Checks a run-time document against the rules startup and every refresh share.
 *
 * @param config - The document's values.
 * @param environment - The expected `Site:Environment`, upper-cased.
 * @returns A message naming the first problem (key names only, never values), or `undefined` when the document is valid.
 */
export function validateRunTimeConfig(config: Readonly<Record<string, string>>, environment: string): string | undefined {
  if (config["Site:Environment"]?.trim().toUpperCase() !== environment) {
    return `Runtime configuration environment does not match ${environment}. Check the exp configuration label.`;
  }
  for (const key of RUNTIME_REQUIRED_KEYS) {
    const value = config[key];
    if (value === undefined || (key !== "Communication:Email:ApiKey" && !value.trim())) {
      return `Missing private runtime configuration: ${key}. Configure the ${environment} label in exp.`;
    }
  }
  return undefined;
}

/**
 * Copies the values third-party SDKs read from the process environment. Called once, at startup.
 *
 * @param config - The validated startup document.
 */
export function mirrorRuntimeEnvironment(config: Readonly<Record<string, string>>): void {
  for (const [key, variable] of Object.entries(RUNTIME_ENVIRONMENT_BRIDGE)) {
    const value = config[key];
    if (value !== undefined) process.env[variable] = value;
  }
}

/**
 * Installs a validated document as the snapshot.
 *
 * @param config - The document's values.
 * @param refreshIntervalSeconds - The interval exp published; kept within 30 seconds and one hour.
 */
export function installSnapshot(config: Readonly<Record<string, string>>, refreshIntervalSeconds: number): void {
  const state: SnapshotState = {
    values: config,
    fetchedAt: Date.now(),
    refreshIntervalMs: intervalMs(refreshIntervalSeconds),
    refreshing: false,
    retryNotBefore: 0,
  };
  Object.defineProperty(globalThis, SNAPSHOT_KEY, {value: state, configurable: true, writable: true});
}

/**
 * Reads one value from the snapshot.
 *
 * @param key - The canonical exp key name.
 * @returns The value, or `undefined` when no snapshot is installed or it does not hold the key.
 */
export function readSnapshotValue(key: string): string | undefined {
  const values = readState()?.values;
  return values !== undefined && Object.hasOwn(values, key) ? values[key] : undefined;
}

function changedKeys(before: Readonly<Record<string, string>>, after: Readonly<Record<string, string>>): string[] {
  const names = new Set(Object.keys(before));
  for (const name of Object.keys(after)) names.add(name);
  const changed = [...names].filter((name) => before[name] !== after[name]).map((name) => describeKeyName(name));
  return [...new Set(changed)].toSorted((left, right) => left.localeCompare(right));
}

function reject(state: SnapshotState, now: number, reason: string): void {
  state.retryNotBefore = now + FAILURE_BACKOFF_MS;
  logWithTrace("warn", "Runtime configuration refresh failed; serving the last known values", {reason}, "server");
}

/** Applies a refresh outcome; returns why it was rejected, or `undefined` when it was adopted. */
function adopt(state: SnapshotState, result: Awaited<ReturnType<ExpClient["fetchRunTimeDocument"]>>, now: number): string | undefined {
  if (result.kind === "status") return `status=${result.status}`;
  if (result.kind === "malformed") {
    return result.invalidKey === undefined ? "malformed document" : `invalid value for ${describeKeyName(result.invalidKey)}`;
  }

  const environment = state.values["Site:Environment"]?.trim().toUpperCase() ?? "";
  const invalid = validateRunTimeConfig(result.config, environment);
  if (invalid !== undefined) return invalid;

  const changed = changedKeys(state.values, result.config);
  state.values = result.config;
  state.fetchedAt = now;
  state.refreshIntervalMs = intervalMs(result.refreshIntervalSeconds);
  state.retryNotBefore = 0;

  if (changed.length > 0) logWithTrace("info", "Runtime configuration refreshed from exp", {changedKeys: changed}, "server");
  const restartKeys = RESTART_REQUIRED_KEYS.filter((key) => changed.includes(key));
  if (restartKeys.length > 0) {
    logWithTrace("warn", "Runtime configuration changed in exp and needs a restart to take effect", {keys: restartKeys}, "server");
  }
  return undefined;
}

/**
 * Waits for `work`, but no longer than `ms`. The abandoned work is not cancelled (a credential that ignores its abort
 * signal cannot be); it only stops holding the single refresh slot.
 */
async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  const {promise: expired, reject} = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(new Error(`exp did not answer within ${ms / 1000} seconds`));
  }, ms);
  timer.unref();
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

async function refresh(createClient: () => ExpClient, state: SnapshotState, now: number): Promise<void> {
  const startedAt = Date.now();
  // Both the freshness interval and the back-off count from when the refresh ended, so a slow success is not stale the moment it
  // lands and a request that hung until its deadline is not retried at once.
  const endedAt = () => now + (Date.now() - startedAt);
  try {
    const result = await withDeadline(createClient().fetchRunTimeDocument({maxAttempts: 1}), REFRESH_DEADLINE_MS);
    const rejection = adopt(state, result, endedAt());
    if (rejection !== undefined) reject(state, endedAt(), rejection);
  } catch (error) {
    reject(state, endedAt(), describeConfigurationFailure(error));
  }
}

/**
 * Starts a background refresh when the snapshot is older than its interval. Never waits, never throws, and starts at
 * most one refresh at a time however many callers ask.
 *
 * @param client - The client to read the document with, or a factory for it. A factory is called only when a refresh
 *   actually starts, so a read that finds a fresh snapshot does not pay to build a client.
 * @param now - The current time in milliseconds; injectable for tests.
 */
export function refreshSnapshotIfStale(client: ExpClient | (() => ExpClient), now: number = Date.now()): void {
  const state = readState();
  if (state === undefined || state.refreshing || now - state.fetchedAt < state.refreshIntervalMs || now < state.retryNotBefore) return;

  state.refreshing = true;
  refresh(typeof client === "function" ? client : () => client, state, now)
    .finally(() => {
      state.refreshing = false;
    })
    .catch(() => undefined);
}

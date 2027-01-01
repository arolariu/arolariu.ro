/**
 * @fileoverview Server-only feature flag resolution via the exp config proxy.
 *
 * Feature flags are fetched as individual config values through the single-key
 * endpoint, not through the bulk run-time document. This keeps the config client
 * surface simple: every value goes through `fetchConfigValue(name)`.
 *
 * @module sites/arolariu.ro/src/lib/config/featureFlags.server
 */

// eslint-disable-next-line n/no-extraneous-import -- server-only is a Next.js build-time marker
import "server-only";

import {logWithTrace, setSpanAttributes} from "@/instrumentation.server";
import {fetchConfigValue} from "@/lib/config/configProxy";
import type {WebsiteFeatureFlags} from "@/lib/config/featureFlags.types";

export type {WebsiteFeatureFlags} from "@/lib/config/featureFlags.types";

const COMMANDER_FLAG_KEY = "website.commander.enabled";
const WEB_VITALS_FLAG_KEY = "website.web-vitals.enabled";

/** Last value exp returned for each flag, kept in this process to ride out a brief exp outage. */
const lastKnownFlagValues = new Map<string, boolean>();

/** Flags whose fallback is already reported, so an exp outage logs once per flag rather than once per render. */
const flagsServedFromFallback = new Set<string>();

/**
 * Reads one flag through the exp config proxy and its TTL cache.
 *
 * @param key - The exp feature flag key.
 * @returns The flag's value; the last known value when the read fails; `false` when it was never fetched.
 */
async function readFlag(key: string): Promise<boolean> {
  try {
    const enabled = (await fetchConfigValue(key)) === "true";
    lastKnownFlagValues.set(key, enabled);
    flagsServedFromFallback.delete(key);
    return enabled;
  } catch (error) {
    const lastKnown = lastKnownFlagValues.get(key);
    if (!flagsServedFromFallback.has(key)) {
      flagsServedFromFallback.add(key);
      logWithTrace(
        "warn",
        "Feature flag read from exp failed; serving the fallback value",
        {key, fallback: lastKnown === undefined ? "default-false" : "last-known", reason: error instanceof Error ? error.name : "unknown"},
        "server",
      );
    }
    return lastKnown ?? false;
  }
}

/**
 * Fetches website feature flags from the exp config proxy.
 *
 * Flags are read with the normal exp TTL cache, so a change in exp is picked up
 * once the cached value expires (300 seconds unless exp declares another interval).
 * exp caches its own reads for the same interval, so a change can take up to twice
 * that (up to 600 seconds by default) to reach a rendered page.
 * exp is the only source: when it cannot supply a flag, the last known value for
 * that flag is returned, and `false` when the flag was never fetched.
 *
 * @returns The resolved feature flags; never rejects.
 */
export async function getWebsiteFeatureFlags(): Promise<WebsiteFeatureFlags> {
  const [commanderEnabled, webVitalsEnabled] = await Promise.all([readFlag(COMMANDER_FLAG_KEY), readFlag(WEB_VITALS_FLAG_KEY)]);

  try {
    setSpanAttributes({
      "feature.commander.enabled": commanderEnabled,
      "feature.webVitals.enabled": webVitalsEnabled,
    });
  } catch {
    // Telemetry must never decide which features render.
  }

  return {commanderEnabled, webVitalsEnabled};
}

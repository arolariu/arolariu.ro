/**
 * @fileoverview Feature flag types shared between server and client.
 *
 * This module intentionally does NOT import "server-only" so it can be consumed
 * by both Server Components and Client Components. The actual flag resolution
 * lives in `featureFlags.server.ts` (server-only). There is no default flag
 * state: exp is the only source, and a flag that was never fetched is off.
 *
 * @module sites/arolariu.ro/src/lib/config/featureFlags.types
 */

/** Resolved feature flag state for the website. */
export type WebsiteFeatureFlags = {
  readonly commanderEnabled: boolean;
  readonly webVitalsEnabled: boolean;
};

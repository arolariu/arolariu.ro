/**
 * @fileoverview Unit tests for the exp config value guard and the process-wide per-key cache.
 * @module sites/arolariu.ro/src/lib/config/exp/cache.test
 */

import {describe, expect, it} from "vitest";

import {getCachedConfigValue, getStaleConfigValue, invalidateConfigValueCache, isConfigValueResponse, setCachedConfigValue} from "./cache";

describe("isConfigValueResponse", () => {
  it("returns true for a valid single-key config payload", () => {
    expect(
      isConfigValueResponse({
        name: "Endpoints:Service:Api",
        value: "https://api.example.test",
        availableForTargets: ["website"],
        availableInDocuments: ["website.build-time", "website.run-time"],
        requiredInDocuments: ["website.build-time", "website.run-time"],
        description: "API endpoint.",
        usage: "Server-only.",
        refreshIntervalSeconds: 300,
        fetchedAt: "2026-01-01T00:00:00Z",
      }),
    ).toBe(true);
  });

  it("returns false for null and non-object payloads", () => {
    expect(isConfigValueResponse(null)).toBe(false);
    expect(isConfigValueResponse("invalid")).toBe(false);
  });

  it("returns false when array metadata contains non-string values", () => {
    expect(
      isConfigValueResponse({
        name: "Endpoints:Service:Api",
        value: "https://api.example.test",
        availableForTargets: [42],
        availableInDocuments: ["website.build-time"],
        requiredInDocuments: ["website.build-time"],
        description: "API endpoint.",
        usage: "Server-only.",
        refreshIntervalSeconds: 300,
        fetchedAt: "2026-01-01T00:00:00Z",
      }),
    ).toBe(false);
  });

  it("returns false when refresh interval is not numeric", () => {
    expect(
      isConfigValueResponse({
        name: "Endpoints:Service:Api",
        value: "https://api.example.test",
        availableForTargets: ["website"],
        availableInDocuments: ["website.build-time"],
        requiredInDocuments: ["website.build-time"],
        description: "API endpoint.",
        usage: "Server-only.",
        refreshIntervalSeconds: "300",
        fetchedAt: "2026-01-01T00:00:00Z",
      }),
    ).toBe(false);
  });
});

const samplePayload = {
  name: "Endpoints:Service:Api",
  value: "https://api.example.test",
  availableForTargets: ["website"],
  availableInDocuments: ["website.build-time", "website.run-time"],
  requiredInDocuments: ["website.build-time", "website.run-time"],
  description: "API endpoint.",
  usage: "Server-only.",
  refreshIntervalSeconds: 300,
  fetchedAt: "2026-01-01T00:00:00Z",
} as const;

describe("config value cache", () => {
  it("stores and retrieves a config value entry", () => {
    invalidateConfigValueCache();
    setCachedConfigValue("Endpoints:Service:Api", samplePayload);

    expect(getCachedConfigValue("Endpoints:Service:Api")).toEqual(samplePayload);
  });

  it("returns null for missing entries", () => {
    invalidateConfigValueCache();
    expect(getCachedConfigValue("Endpoints:Service:Api")).toBeNull();
  });

  it("returns null for stale entries, but still offers them as stale", () => {
    invalidateConfigValueCache();
    const expired = {...samplePayload, refreshIntervalSeconds: 0};
    setCachedConfigValue("Endpoints:Service:Api", expired);

    expect(getCachedConfigValue("Endpoints:Service:Api")).toBeNull();
    expect(getStaleConfigValue("Endpoints:Service:Api")).toEqual(expired);
  });

  it("invalidates by key and globally", () => {
    invalidateConfigValueCache();
    setCachedConfigValue("Endpoints:Service:Api", samplePayload);
    setCachedConfigValue("Auth:JWT:Secret", {...samplePayload, name: "Auth:JWT:Secret"});

    invalidateConfigValueCache("Endpoints:Service:Api");
    expect(getCachedConfigValue("Endpoints:Service:Api")).toBeNull();
    expect(getCachedConfigValue("Auth:JWT:Secret")?.name).toBe("Auth:JWT:Secret");

    invalidateConfigValueCache();
    expect(getCachedConfigValue("Auth:JWT:Secret")).toBeNull();
  });

  it("never lets an older read replace a newer one", () => {
    invalidateConfigValueCache();
    setCachedConfigValue("Endpoints:Service:Api", {...samplePayload, value: "newer"}, 200);
    setCachedConfigValue("Endpoints:Service:Api", {...samplePayload, value: "older"}, 100);

    expect(getCachedConfigValue("Endpoints:Service:Api")?.value).toBe("newer");
  });
});

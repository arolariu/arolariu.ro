/**
 * @fileoverview Feature flags through the real exp config proxy; only the network and telemetry are faked.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/instrumentation.server", () => ({
  withSpan: vi.fn((_name: string, fn: () => unknown) => fn()),
  logWithTrace: vi.fn(),
  addSpanEvent: vi.fn(),
  setSpanAttributes: vi.fn(),
  getTraceparentHeader: vi.fn(() => ""),
  injectTraceContextHeaders: vi.fn((headers?: Headers) => headers ?? new Headers()),
}));

function configResponse(name: string, value: string, refreshIntervalSeconds = 300): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      name,
      value,
      availableForTargets: ["website"],
      availableInDocuments: ["website.run-time"],
      description: `${name} description`,
      fetchedAt: "2026-01-01T00:00:00Z",
      refreshIntervalSeconds,
      requiredInDocuments: [],
      usage: `${name} usage`,
    }),
  } as Response;
}

function requestedKey(input: unknown): string {
  return new URL(String(input)).searchParams.get("name") ?? "";
}

describe("getWebsiteFeatureFlags through the exp config proxy", () => {
  beforeEach(() => {
    vi.resetModules();
    // The TTL cache and the flag state outlive a module instance (they sit on globalThis), so each test clears them itself.
    Reflect.deleteProperty(globalThis, Symbol.for("arolariu.ro.config.valueCache"));
    Reflect.deleteProperty(globalThis, Symbol.for("arolariu.ro.config.featureFlagState"));
    // The website test project aliases the config proxy to a stub; this suite needs the real one, fresh per test so each
    // starts with a cold cache and a closed circuit.
    vi.doMock("@/lib/config/configProxy", async () => import("./configProxy"));
    vi.useFakeTimers();
    vi.stubEnv("INFRA", "");
    vi.stubEnv("WEBSITE_INSTANCE_ID", "");
    vi.stubEnv("EXP_PROXY_URL", "http://exp");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("asks exp once per flag, caches within the interval and refreshes after it", async () => {
    const fetchMock = vi.fn(async (input: unknown) => configResponse(requestedKey(input), "true", 60));
    vi.stubGlobal("fetch", fetchMock);
    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");

    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: true});
    expect(fetchMock.mock.calls.map(([input]) => requestedKey(input)).sort()).toEqual([
      "website.commander.enabled",
      "website.web-vitals.enabled",
    ]);

    await getWebsiteFeatureFlags();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(61_000);
    await getWebsiteFeatureFlags();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("keeps the last known values while exp is down and recovers once the circuit closes", async () => {
    const fetchMock = vi.fn(async (input: unknown) => configResponse(requestedKey(input), "true", 60));
    vi.stubGlobal("fetch", fetchMock);
    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    await getWebsiteFeatureFlags();

    fetchMock.mockRejectedValue(new Error("exp unavailable"));
    vi.advanceTimersByTime(61_000);
    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: true});

    fetchMock.mockImplementation(async (input: unknown) => configResponse(requestedKey(input), "false", 60));
    vi.advanceTimersByTime(31_000);
    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: false, webVitalsEnabled: false});
  });
});

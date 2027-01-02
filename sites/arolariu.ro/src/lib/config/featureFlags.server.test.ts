/**
 * @fileoverview Unit tests for the server-only feature flag helpers.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const mockFetchConfigValue = vi.fn<(key: string) => Promise<string>>();
const mockInvalidateConfigCache = vi.fn();
const mockSetSpanAttributes = vi.fn();
const mockLogWithTrace = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/instrumentation.server", () => ({
  setSpanAttributes: (...args: Parameters<typeof mockSetSpanAttributes>) => mockSetSpanAttributes(...args),
  logWithTrace: (...args: unknown[]) => mockLogWithTrace(...args),
  getTraceparentHeader: vi.fn(() => ""),
  injectTraceContextHeaders: vi.fn(() => ({})),
}));
vi.mock("@/lib/config/configProxy", () => ({
  fetchConfigValue: mockFetchConfigValue,
  invalidateConfigCache: mockInvalidateConfigCache,
  getExpBaseUrl: () => "http://exp",
  EXP_SERVICE_TOKEN_SCOPE: "api://test/.default",
}));

describe("featureFlags.server", () => {
  beforeEach(() => {
    vi.resetModules();
    // The last-known flag values live on `globalThis`, so a fresh module graph alone does not give a test a clean slate.
    Reflect.deleteProperty(globalThis, Symbol.for("arolariu.ro.config.featureFlagState"));
    mockFetchConfigValue.mockReset();
    mockInvalidateConfigCache.mockReset();
    mockSetSpanAttributes.mockReset();
    mockLogWithTrace.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns resolved flags when exp responds", async () => {
    mockFetchConfigValue.mockImplementation(async (key: string) => {
      if (key === "website.commander.enabled") return "true";
      if (key === "website.web-vitals.enabled") return "false";
      return "false";
    });

    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    const flags = await getWebsiteFeatureFlags();

    expect(flags.commanderEnabled).toBe(true);
    expect(flags.webVitalsEnabled).toBe(false);
  });

  it("neverFetched_failure_returnsFalse", async () => {
    mockFetchConfigValue.mockRejectedValue(new Error("exp unavailable"));

    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    const flags = await getWebsiteFeatureFlags();

    expect(flags).toEqual({commanderEnabled: false, webVitalsEnabled: false});
  });

  it("warnsOnceWhenAFlagFallsBackAndAgainAfterItRecovers", async () => {
    mockFetchConfigValue.mockRejectedValue(new Error("exp unavailable"));
    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");

    await getWebsiteFeatureFlags();
    await getWebsiteFeatureFlags();

    const warnings = mockLogWithTrace.mock.calls.filter(([level]) => level === "warn");
    expect(warnings).toHaveLength(2);
    expect(warnings.map(([, , context]) => context)).toEqual(
      expect.arrayContaining([
        {key: "website.commander.enabled", fallback: "default-false", reason: "Error"},
        {key: "website.web-vitals.enabled", fallback: "default-false", reason: "Error"},
      ]),
    );

    mockFetchConfigValue.mockResolvedValue("true");
    await getWebsiteFeatureFlags();
    mockLogWithTrace.mockReset();
    mockFetchConfigValue.mockRejectedValue(new Error("exp unavailable"));
    await getWebsiteFeatureFlags();

    expect(mockLogWithTrace.mock.calls.filter(([level]) => level === "warn")).toHaveLength(2);
    expect(mockLogWithTrace).toHaveBeenCalledWith(
      "warn",
      expect.any(String),
      {key: "website.commander.enabled", fallback: "last-known", reason: "Error"},
      "server",
    );
  });

  it("treats non-true strings as false", async () => {
    mockFetchConfigValue.mockResolvedValue("yes");

    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    const flags = await getWebsiteFeatureFlags();

    expect(flags.commanderEnabled).toBe(false);
    expect(flags.webVitalsEnabled).toBe(false);
  });

  it("fetchedThenFailing_returnsLastKnownValue", async () => {
    mockFetchConfigValue.mockResolvedValue("true");
    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: true});

    mockFetchConfigValue.mockRejectedValue(new Error("exp unavailable"));

    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: true});
  });

  it("shares the last known values with a second copy of the module, as Turbopack layers are separate module graphs", async () => {
    mockFetchConfigValue.mockResolvedValue("true");
    const first = await import("./featureFlags.server");
    await first.getWebsiteFeatureFlags();

    vi.resetModules();
    mockFetchConfigValue.mockRejectedValue(new Error("exp unavailable"));
    const second = await import("./featureFlags.server");

    expect(await second.getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: true});
  });

  it("keeps the last known value per flag when only one read fails", async () => {
    mockFetchConfigValue.mockResolvedValue("true");
    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    await getWebsiteFeatureFlags();

    mockFetchConfigValue.mockImplementation(async (key: string) => {
      if (key === "website.commander.enabled") throw new Error("exp unavailable");
      return "false";
    });

    expect(await getWebsiteFeatureFlags()).toEqual({commanderEnabled: true, webVitalsEnabled: false});
  });

  it("usesTtlCacheWithoutInvalidating", async () => {
    mockFetchConfigValue.mockResolvedValue("true");

    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    await getWebsiteFeatureFlags();
    await getWebsiteFeatureFlags();

    expect(mockInvalidateConfigCache).not.toHaveBeenCalled();
  });

  it("returns the resolved flags when span attribute recording fails", async () => {
    mockFetchConfigValue.mockResolvedValue("true");
    mockSetSpanAttributes.mockImplementationOnce(() => {
      throw new Error("Tracing system failure");
    });

    const {getWebsiteFeatureFlags} = await import("./featureFlags.server");
    const flags = await getWebsiteFeatureFlags();

    expect(flags).toEqual({commanderEnabled: true, webVitalsEnabled: true});
  });
});

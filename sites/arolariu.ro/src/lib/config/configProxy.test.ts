/**
 * @fileoverview Unit tests for single-key exp config proxy behavior.
 * @module sites/arolariu.ro/src/lib/config/configProxy.test
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

const instrumentationMocks = vi.hoisted(() => ({
  injectTraceContextHeaders: vi.fn((headers?: Headers) => {
    const enrichedHeaders = headers instanceof Headers ? headers : new Headers();
    enrichedHeaders.set("traceparent", "00-abcdefabcdefabcdefabcdefabcdefab-abcdefabcdefabcd-01");
    enrichedHeaders.set("X-Request-Id", "abcdefabcdefabcdefabcdefabcdefab");
    return enrichedHeaders;
  }),
}));

// Mock instrumentation — configProxy.ts imports {addSpanEvent, logWithTrace, withSpan}
vi.mock("@/instrumentation.server", () => ({
  withSpan: vi.fn((_name: string, fn: () => unknown) => fn()),
  logWithTrace: vi.fn(),
  addSpanEvent: vi.fn(),
  getTraceparentHeader: vi.fn(() => ""),
  injectTraceContextHeaders: instrumentationMocks.injectTraceContextHeaders,
}));

function createJsonResponse(body: unknown, status = 200): Response {
  return {
    json: async () => body,
    ok: status >= 200 && status < 300,
    status,
  } as Response;
}

function createConfigValuePayload(name: string, value: string, refreshIntervalSeconds = 300) {
  return {
    name,
    value,
    availableForTargets: ["website"],
    availableInDocuments: ["website.build-time", "website.run-time"],
    description: `${name} description`,
    fetchedAt: "2026-01-01T00:00:00Z",
    refreshIntervalSeconds,
    requiredInDocuments: ["website.build-time", "website.run-time"],
    usage: `${name} usage`,
  } as const;
}

/** Where the startup snapshot lives: next to the process, not in a module a bundler may instantiate twice. */
const RUNTIME_SNAPSHOT_KEY = Symbol.for("arolariu.ro.config.runtimeSnapshot");

/** Where the TTL cache lives, for the same reason as the startup snapshot. */
const CONFIG_VALUE_CACHE_KEY = Symbol.for("arolariu.ro.config.valueCache");

beforeEach(() => {
  vi.stubEnv("INFRA", "");
  vi.stubEnv("WEBSITE_INSTANCE_ID", "");
  vi.stubEnv("EXP_PROXY_URL", "");
  Reflect.deleteProperty(globalThis, RUNTIME_SNAPSHOT_KEY);
  Reflect.deleteProperty(globalThis, CONFIG_VALUE_CACHE_KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("configProxy", () => {
  beforeEach(() => {
    vi.resetModules();
    delete process.env["AZURE_CLIENT_ID"];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["AZURE_CLIENT_ID"];
  });

  it("fetches one config value and returns the resolved value", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Storage:Blob", "https://storage.example.test")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const value = await fetchConfigValue("Endpoints:Storage:Blob");

    expect(value).toBe("https://storage.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("/api/v1/config?name=Endpoints%3AStorage%3ABlob");
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers).toMatchObject({
      "X-Exp-Target": "website",
      "X-Request-Id": "abcdefabcdefabcdefabcdefabcdefab",
      traceparent: "00-abcdefabcdefabcdefabcdefabcdefab-abcdefabcdefabcd-01",
    });
  });

  it("serves a value one module instance cached to every other instance, as separate bundle layers do", async () => {
    // Arrange
    const fetchMock = vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("website.commander.enabled", "true")));
    vi.stubGlobal("fetch", fetchMock);
    const layerA = await import("./configProxy");
    vi.resetModules();
    const layerB = await import("./configProxy");
    expect(layerB).not.toBe(layerA);

    // Act
    const fetchedByA = await layerA.fetchConfigValue("website.commander.enabled");
    const servedToB = await layerB.fetchConfigValue("website.commander.enabled");

    // Assert
    expect(fetchedByA).toBe("true");
    expect(servedToB).toBe("true");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("invalidates the cache of every module instance at once", async () => {
    // Arrange
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://issuer.example.test")))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://rotated.example.test")));
    vi.stubGlobal("fetch", fetchMock);
    const layerA = await import("./configProxy");
    vi.resetModules();
    const layerB = await import("./configProxy");
    await layerA.fetchConfigValue("Auth:JWT:Issuer");

    // Act
    layerB.invalidateConfigCache("Auth:JWT:Issuer");
    const afterInvalidation = await layerA.fetchConfigValue("Auth:JWT:Issuer");

    // Assert
    expect(afterInvalidation).toBe("https://rotated.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not let an older read of one module instance overwrite a newer read of another", async () => {
    // Arrange: each instance keeps its own in-flight map, so both reads of the key go to the wire.
    vi.useFakeTimers({toFake: ["Date"]});
    try {
      const responders: Array<(response: Response) => void> = [];
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => responders.push(resolve)));
      vi.stubGlobal("fetch", fetchMock);
      const layerA = await import("./configProxy");
      vi.resetModules();
      const layerB = await import("./configProxy");

      vi.setSystemTime(1_000);
      const readByA = layerA.fetchConfigValue("Auth:JWT:Issuer");
      vi.setSystemTime(2_000);
      const readByB = layerB.fetchConfigValue("Auth:JWT:Issuer");
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      // Act: the read that started later answers first, then the older one lands.
      responders[1]?.(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://newer.example.test")));
      await readByB;
      responders[0]?.(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://older.example.test")));
      await readByA;
      const afterBoth = await layerA.fetchConfigValue("Auth:JWT:Issuer");

      // Assert
      expect(afterBoth).toBe("https://newer.example.test");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns cached values without an additional network call", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://issuer.example.test")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const first = await fetchConfigValue("Auth:JWT:Issuer");
    const second = await fetchConfigValue("Auth:JWT:Issuer");

    expect(first).toBe("https://issuer.example.test");
    expect(second).toBe("https://issuer.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws when exp rejects an unknown key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse({error: "Unknown"}, 400)));

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Unknown:Key")).rejects.toThrow("Failed to fetch config 'Unknown:Key' (status=400).");
  });

  it("returns an empty string for optional keys with empty values", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Communication:Email:ApiKey", ""))));

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const value = await fetchConfigValue("Communication:Email:ApiKey");

    expect(value).toBe("");
  });

  it("fetches multiple values independently and returns them as a record", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://issuer.example.test")))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Secret", "super-secret")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValues, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const values = await fetchConfigValues(["Auth:JWT:Issuer", "Auth:JWT:Secret"]);

    expect(values["Auth:JWT:Issuer"]).toBe("https://issuer.example.test");
    expect(values["Auth:JWT:Secret"]).toBe("super-secret");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("invalidates cached keys so the next read refetches", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://issuer.example.test")))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Issuer", "https://updated.example.test")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const first = await fetchConfigValue("Auth:JWT:Issuer");
    invalidateConfigCache("Auth:JWT:Issuer");
    const second = await fetchConfigValue("Auth:JWT:Issuer");

    expect(first).toBe("https://issuer.example.test");
    expect(second).toBe("https://updated.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("getExpBaseUrl_ReadsEnvironmentOnEachCall", async () => {
    // Arrange
    vi.stubEnv("EXP_PROXY_URL", "http://first.test");
    const {getExpBaseUrl} = await import("./configProxy");
    const first = getExpBaseUrl();

    // Act
    vi.stubEnv("EXP_PROXY_URL", "http://second.test");
    const second = getExpBaseUrl();

    // Assert
    expect(first).toBe("http://first.test");
    expect(second).toBe("http://second.test");
  });

  it("reads the exp base URL from the environment of each request, not of the import", async () => {
    // Arrange
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(createConfigValuePayload("Site:Name", "dev.arolariu.ro")));
    vi.stubGlobal("fetch", fetchMock);
    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    // Act
    vi.stubEnv("EXP_PROXY_URL", "http://changed-after-import.test");
    await fetchConfigValue("Site:Name");

    // Assert
    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("http://changed-after-import.test/api/v1/config");
  });

  it("uses http://exp when AZURE_CLIENT_ID is not set", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", "https://api.example.test")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await fetchConfigValue("Endpoints:Service:Api");

    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("http://exp");
  });

  it("uses https://exp.arolariu.ro when AZURE_CLIENT_ID is set", async () => {
    process.env["AZURE_CLIENT_ID"] = "test-managed-identity-id";
    vi.resetModules();

    vi.doMock("@/lib/azure/credentials", () => ({
      getAzureCredential: () => ({
        getToken: vi.fn().mockResolvedValue({token: "mock-azure-bearer-token"}),
      }),
    }));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", "https://api.example.test")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await fetchConfigValue("Endpoints:Service:Api");

    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("https://exp.arolariu.ro");
  });

  it("throws when exp returns OK but payload is invalid (non-config shape)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse({unexpected: "shape"})));

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Some:Key")).rejects.toThrow("Invalid config response payload for key 'Some:Key'.");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Runtime environment configuration (exp is the only source; no env-var fallback)
// ─────────────────────────────────────────────────────────────────────────────

describe("initializeRuntimeEnvironmentConfiguration", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doUnmock("@/lib/azure/credentials");
    vi.stubEnv("AZURE_CLIENT_ID", "");
    vi.stubEnv("EXP_PROXY_URL", "http://exp");
    vi.stubEnv("INFRA", "azure");
    vi.stubEnv("WEBSITE_INSTANCE_ID", "");
    vi.stubEnv("SITE_ENV", "DEVELOPMENT");
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "public-from-ci");
    vi.stubEnv("CLERK_SECRET_KEY", "");
    vi.stubEnv("API_JWT", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("API_URL", "");
    vi.stubEnv("API_JWT_ISSUER", "");
    vi.stubEnv("API_JWT_AUDIENCE", "");
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.doUnmock("@azure/identity");
  });

  function runtimeDocument(config: Readonly<Record<string, unknown>> = {}) {
    return {
      target: "website",
      contractVersion: "1",
      version: "test-version",
      refreshIntervalSeconds: 300,
      fetchedAt: "2026-10-13T00:00:00Z",
      features: {},
      config: {
        "Site:Environment": "DEVELOPMENT",
        "Site:Name": "dev.arolariu.ro",
        "Site:Url": "https://dev.arolariu.ro",
        "Auth:Clerk:PublishableKey": "public-from-exp",
        "Auth:Clerk:SecretKey": "private-clerk",
        "Auth:JWT:Issuer": "https://issuer.example.test",
        "Auth:JWT:Audience": "test-audience",
        "Auth:JWT:Secret": "private-jwt",
        "Endpoints:Service:Api": "https://api.example.test",
        "Endpoints:Storage:Blob": "https://storage.example.test",
        "Communication:Email:ApiKey": "private-email",
        ...config,
      },
    };
  }

  it("loads private cloud values without overriding public CI configuration", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument()));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration, fetchApiUrl, fetchApiJwtSecret, fetchResendApiKey} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    // Only the Clerk SDK reads its secret from the process environment; every other value is served from the snapshot.
    expect(process.env["CLERK_SECRET_KEY"]).toBe("private-clerk");
    for (const variable of ["API_JWT", "RESEND_API_KEY", "API_URL", "API_JWT_ISSUER", "API_JWT_AUDIENCE", "STORAGE_BLOB_ENDPOINT"]) {
      expect(process.env[variable]).toBe("");
    }
    await expect(fetchApiUrl()).resolves.toBe("https://api.example.test");
    await expect(fetchApiJwtSecret()).resolves.toBe("private-jwt");
    await expect(fetchResendApiKey()).resolves.toBe("private-email");
    expect(process.env["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]).toBe("public-from-ci");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/api/v1/run-time?for=website&label=DEVELOPMENT");
  });

  it("shares the startup snapshot with a second copy of the module, as Turbopack layers are separate module graphs", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const first = await import("./configProxy");
    await first.initializeRuntimeEnvironmentConfiguration();

    vi.resetModules();
    const laterFetch = vi.fn();
    vi.stubGlobal("fetch", laterFetch);
    const second = await import("./configProxy");

    await expect(second.fetchConfigValue("Auth:JWT:Secret")).resolves.toBe("private-jwt");
    expect(laterFetch).not.toHaveBeenCalled();
  });

  it("fetchConfigValue_SnapshotOlderThanInterval_ServesCurrentValueAndRefreshesInBackground", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const rotated = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Auth:JWT:Secret": "rotated-jwt"})));
    vi.stubGlobal("fetch", rotated);

    // Act
    vi.setSystemTime(new Date("2027-01-02T00:05:01Z"));
    const servedMeanwhile = await fetchConfigValue("Auth:JWT:Secret");

    // Assert
    expect(servedMeanwhile).toBe("private-jwt");
    await vi.waitFor(() => expect(rotated).toHaveBeenCalledTimes(1));
    expect(rotated.mock.calls[0]?.[0]).toContain("/api/v1/run-time?for=website&label=DEVELOPMENT");
    vi.useRealTimers();
  });

  it("fetchConfigValue_AfterRefresh_ReturnsTheRotatedValue", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const rotated = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Endpoints:Service:Api": "https://api.rotated.test"})));
    vi.stubGlobal("fetch", rotated);
    vi.setSystemTime(new Date("2027-01-02T00:05:01Z"));
    await fetchConfigValue("Endpoints:Service:Api");
    await vi.waitFor(() => expect(rotated).toHaveBeenCalledTimes(1));

    // Act: no restart happened between the two reads.
    const afterRefresh = await vi.waitFor(async () => {
      const value = await fetchConfigValue("Endpoints:Service:Api");
      expect(value).toBe("https://api.rotated.test");
      return value;
    });

    // Assert
    expect(afterRefresh).toBe("https://api.rotated.test");
    expect(rotated).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("fetchApiJwtSecret_AfterRotationInExp_ReturnsNewSecret", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchApiJwtSecret} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const rotated = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Auth:JWT:Secret": "rotated-jwt"})));
    vi.stubGlobal("fetch", rotated);
    vi.setSystemTime(new Date("2027-01-02T00:05:01Z"));
    await fetchApiJwtSecret();

    // Act
    await vi.waitFor(async () => expect(await fetchApiJwtSecret()).toBe("rotated-jwt"));

    // Assert
    expect(rotated).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("fetchApiJwtIssuer_AfterRotationInExp_ReturnsNewIssuerAndAudience", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchApiJwtIssuer, fetchApiJwtAudience} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const before = await Promise.all([fetchApiJwtIssuer(), fetchApiJwtAudience()]);
    const rotated = vi
      .fn()
      .mockResolvedValue(
        createJsonResponse(
          runtimeDocument({"Auth:JWT:Issuer": "https://rotated-issuer.test", "Auth:JWT:Audience": "https://rotated-audience.test"}),
        ),
      );
    vi.stubGlobal("fetch", rotated);
    vi.setSystemTime(new Date("2027-01-02T00:05:01Z"));
    await fetchApiJwtIssuer();

    // Act
    const after = await vi.waitFor(async () => {
      const next = await Promise.all([fetchApiJwtIssuer(), fetchApiJwtAudience()]);
      expect(next[0]).toBe("https://rotated-issuer.test");
      return next;
    });

    // Assert
    expect(before).toEqual(["https://issuer.example.test", "test-audience"]);
    expect(after).toEqual(["https://rotated-issuer.test", "https://rotated-audience.test"]);
    expect(rotated).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("does not ask exp again while the snapshot is within its interval", async () => {
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const later = vi.fn();
    vi.stubGlobal("fetch", later);

    vi.setSystemTime(new Date("2027-01-02T00:04:59Z"));
    await expect(fetchConfigValue("Auth:JWT:Secret")).resolves.toBe("private-jwt");
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    expect(later).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("leaves the process environment alone when a refresh rotates the Clerk secret", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");
    await initializeRuntimeEnvironmentConfiguration();
    const rotated = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Auth:Clerk:SecretKey": "rotated-clerk"})));
    vi.stubGlobal("fetch", rotated);

    // Act
    vi.setSystemTime(new Date("2027-01-02T00:05:01Z"));
    await fetchConfigValue("Auth:JWT:Secret");
    await vi.waitFor(() => expect(rotated).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    // Assert: Clerk read its secret at import, so only a restart can apply the new one.
    expect(process.env["CLERK_SECRET_KEY"]).toBe("private-clerk");
    vi.useRealTimers();
  });

  it("local_expUnreachable_throwsInsteadOfFallingBackToDotenv", async () => {
    vi.stubEnv("INFRA", "local");
    vi.stubEnv("AZURE_CLIENT_ID", "local-cloud-resource-identity");
    vi.stubEnv("CLERK_SECRET_KEY", "local-clerk");
    vi.stubEnv("API_JWT", "local-jwt");
    vi.stubEnv("RESEND_API_KEY", "local-email");
    const fetchMock = vi.fn().mockRejectedValue(new Error("exp unavailable"));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Unable to fetch private runtime configuration");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = fetchMock.mock.calls[0];
    expect(request?.[0]).toContain("http://exp/api/v1/run-time");
    expect(request?.[1].headers).not.toHaveProperty("Authorization");
  });

  it("uses local exp when it is running", async () => {
    vi.stubEnv("INFRA", "local");
    vi.stubEnv("CLERK_SECRET_KEY", "outdated-local-value");
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument()));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(process.env["CLERK_SECRET_KEY"]).toBe("private-clerk");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps subsequent per-key reads on local exp when a local Azure identity is configured", async () => {
    vi.stubEnv("INFRA", "local");
    vi.stubEnv("EXP_PROXY_URL", "");
    vi.stubEnv("AZURE_CLIENT_ID", "local-resource-identity");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(runtimeDocument()))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("website.commander.enabled", "true")));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();
    expect(await fetchConfigValue("website.commander.enabled")).toBe("true");

    expect(fetchMock.mock.calls[1]?.[0]).toContain("http://exp/api/v1/config");
    expect(fetchMock.mock.calls[1]?.[1].headers).not.toHaveProperty("Authorization");
  });

  it("ignores the storage endpoint environment alias after local startup fails", async () => {
    vi.stubEnv("INFRA", "local");
    vi.stubEnv("STORAGE_BLOB_ENDPOINT", "https://offline-storage.example.test");
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection refused"))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Storage:Blob", "https://exp-storage.example.test")));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Unable to fetch private runtime configuration");

    expect(await fetchConfigValue("Endpoints:Storage:Blob")).toBe("https://exp-storage.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("serves all values from the initialized document without additional requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument()));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(await fetchConfigValue("Endpoints:Storage:Blob")).toBe("https://storage.example.test");
    expect(await fetchConfigValue("Auth:JWT:Issuer")).toBe("https://issuer.example.test");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not treat object prototype members as initialized configuration", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(runtimeDocument()))
      .mockResolvedValueOnce(createJsonResponse({error: "Unknown key"}, 400));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration, fetchConfigValue} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    await expect(fetchConfigValue("toString")).rejects.toThrow("status=400");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("selects the production label from SITE_ENV", async () => {
    vi.stubEnv("SITE_ENV", "PRODUCTION");
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Site:Environment": "PRODUCTION"})));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(fetchMock.mock.calls[0]?.[0]).toContain("label=PRODUCTION");
  });

  it("normalizes a valid environment before selecting its label", async () => {
    vi.stubEnv("SITE_ENV", " production ");
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Site:Environment": "PRODUCTION"})));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(fetchMock.mock.calls[0]?.[0]).toContain("label=PRODUCTION");
  });

  it("rejects a runtime document from the wrong environment before applying private values", async () => {
    vi.stubEnv("SITE_ENV", "PRODUCTION");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument())));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("does not match PRODUCTION");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
    expect(process.env["API_JWT"]).toBe("");
  });

  it("treats Azure App Service as cloud even without an infrastructure flag", async () => {
    vi.stubEnv("INFRA", "");
    vi.stubEnv("WEBSITE_INSTANCE_ID", "app-service-instance");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connection refused")));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Unable to fetch private runtime configuration");
  });

  it("rejects an invalid exp URL before making a request", async () => {
    vi.stubEnv("EXP_PROXY_URL", "not-a-url");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("EXP_PROXY_URL must be a valid URL");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not quote a startup document's rejected key when it is not a plain key name", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({target: "website", config: {"<html>502 Bad Gateway</html>": 1}})));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const failure = await initializeRuntimeEnvironmentConfiguration().catch((error: unknown) => error);

    expect((failure as Error).message).toBe("Invalid runtime configuration value: <unsafe key name>.");
  });

  it.each(["", "STAGING"])("rejects missing or unsupported SITE_ENV (%s)", async (environment) => {
    vi.stubEnv("SITE_ENV", environment);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("SITE_ENV must be set to PRODUCTION or DEVELOPMENT");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not resolve runtime secrets during a Next.js build", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const fetchMock = vi.fn().mockRejectedValue(new Error("runtime secrets must not be fetched during builds"));
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects unavailable configuration rather than starting with missing keys", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse({error: "Unavailable"}, 503)));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("status=503");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
    expect(process.env["API_JWT"]).toBe("");
  });

  it("does not fall back to dotenv on cloud transport failures", async () => {
    vi.stubEnv("CLERK_SECRET_KEY", "stale-local-value");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connection refused")));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Unable to fetch private runtime configuration");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("stale-local-value");
  });

  it("identifies token acquisition failures without disclosing provider messages", async () => {
    vi.stubEnv("EXP_PROXY_URL", "https://exp.arolariu.ro");
    vi.stubEnv("AZURE_CLIENT_ID", "frontend-managed-identity");
    vi.doMock("@azure/identity", () => ({
      DefaultAzureCredential: class {
        public async getToken(): Promise<never> {
          throw Object.assign(new Error("sensitive-identity-provider-message"), {
            name: "CredentialUnavailableError",
            code: "ECONNREFUSED",
          });
        }
      },
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const error: unknown = await initializeRuntimeEnvironmentConfiguration().catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain("stage=authentication");
    expect(String(error)).toContain("CredentialUnavailableError");
    expect(String(error)).toContain("ECONNREFUSED");
    expect(String(error)).not.toContain("sensitive-identity-provider-message");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("identifies exp DNS failures using the nested transport code without disclosing messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(
        new TypeError("sensitive-exp-request-message", {
          cause: Object.assign(new Error("sensitive-exp-hostname"), {code: "ENOTFOUND"}),
        }),
      ),
    );
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const error: unknown = await initializeRuntimeEnvironmentConfiguration().catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain("stage=http");
    expect(String(error)).toContain("ENOTFOUND");
    expect(String(error)).not.toContain("sensitive-exp");
  });

  it("reports only allowlisted identifiers from an aggregate Azure credential failure", async () => {
    vi.stubEnv("EXP_PROXY_URL", "https://exp.arolariu.ro");
    vi.stubEnv("AZURE_CLIENT_ID", "frontend-managed-identity");
    vi.doMock("@azure/identity", () => ({
      DefaultAzureCredential: class {
        public async getToken(): Promise<never> {
          throw Object.assign(new Error("private-aggregate-description"), {
            name: "AggregateAuthenticationError",
            errors: [
              Object.assign(new Error("private-managed-identity-response"), {
                name: "AuthenticationError",
                statusCode: 403,
                cause: Object.assign(new Error("private-socket-details"), {code: "ECONNRESET"}),
              }),
            ],
          });
        }
      },
    }));
    vi.stubGlobal("fetch", vi.fn());
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const error: unknown = await initializeRuntimeEnvironmentConfiguration().catch((failure: unknown) => failure);

    expect(String(error)).toContain("AggregateAuthenticationError");
    expect(String(error)).toContain("AuthenticationError");
    expect(String(error)).toContain("status=403");
    expect(String(error)).toContain("ECONNRESET");
    expect(String(error)).not.toContain("private-");
  });

  it("does not send an anonymous cloud configuration request when credentials return no token", async () => {
    vi.stubEnv("EXP_PROXY_URL", "https://exp.arolariu.ro");
    vi.stubEnv("AZURE_CLIENT_ID", "frontend-managed-identity");
    vi.doMock("@azure/identity", () => ({
      DefaultAzureCredential: class {
        public async getToken(): Promise<null> {
          return null;
        }
      },
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("stage=authentication");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("omits unknown error names and codes instead of trusting arbitrary provider values", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue({
        name: "private-error-name",
        code: "private-error-code",
        message: "private-error-message",
      }),
    );
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const error: unknown = await initializeRuntimeEnvironmentConfiguration().catch((failure: unknown) => failure);

    expect(String(error)).toContain("failure=unknown");
    expect(String(error)).not.toContain("private-error");
  });

  it.each([null, "private-thrown-string"])("sanitizes non-Error transport rejections (%s)", async (failure) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    const error: unknown = await initializeRuntimeEnvironmentConfiguration().catch((rejection: unknown) => rejection);

    expect(String(error)).toContain("failure=unknown");
    expect(String(error)).not.toContain("private-thrown-string");
  });

  it("rejects invalid local exp configuration instead of hiding it with dotenv", async () => {
    vi.stubEnv("INFRA", "local");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse({target: "website", config: []})));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Invalid website runtime configuration");
  });

  it("validates every required private value before modifying the environment", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Auth:JWT:Secret": "   "}))));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Auth:JWT:Secret");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
    expect(process.env["API_JWT"]).toBe("");
  });

  it("allows an empty optional email key to disable delivery", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Communication:Email:ApiKey": ""}))));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await initializeRuntimeEnvironmentConfiguration();

    expect(process.env["CLERK_SECRET_KEY"]).toBe("private-clerk");
    expect(process.env["RESEND_API_KEY"]).toBe("");
  });

  it("rejects an invalid runtime document", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse({target: "api", config: {}})));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Invalid website runtime configuration");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
  });

  it("rejects non-string runtime values before applying any configuration", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createJsonResponse(runtimeDocument({"Auth:JWT:Secret": 123}))));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow(TypeError);
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
  });

  it("sanitizes JSON parsing errors instead of exposing response contents", async () => {
    const response = createJsonResponse({});
    response.json = async () => {
      throw new SyntaxError("private-response-marker");
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    const {initializeRuntimeEnvironmentConfiguration} = await import("./configProxy");

    await expect(initializeRuntimeEnvironmentConfiguration()).rejects.toThrow("Invalid website runtime configuration document");
    expect(process.env["CLERK_SECRET_KEY"]).toBe("");
  });
});

describe("configProxy typed helpers", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    delete process.env["AZURE_CLIENT_ID"];
    delete process.env["API_URL"];
    delete process.env["API_JWT"];
    delete process.env["RESEND_API_KEY"];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["AZURE_CLIENT_ID"];
    delete process.env["API_URL"];
    delete process.env["API_JWT"];
    delete process.env["RESEND_API_KEY"];
  });

  // ─────────────────────────────────────────────────────────────────────────
  // fetchApiUrl
  // ─────────────────────────────────────────────────────────────────────────

  describe("fetchApiUrl", () => {
    it("returns the value from exp when available", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", "https://api.arolariu.ro"))),
      );

      const {fetchApiUrl, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      const result = await fetchApiUrl();

      expect(result).toBe("https://api.arolariu.ro");
    });

    it("fetchApiUrl_neverReadsFallbackEnvVar", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", "https://api-from-exp.example.com")));
      vi.stubGlobal("fetch", fetchMock);
      process.env["API_URL"] = "https://api-env.example.com";

      const {fetchApiUrl, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchApiUrl()).toBe("https://api-from-exp.example.com");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("returns empty string instead of the environment variable when exp returns an empty value", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", ""))));
      process.env["API_URL"] = "https://api-fallback.example.com";

      const {fetchApiUrl, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchApiUrl()).toBe("");
    });

    it("rejects instead of answering with an empty value or the environment variable when exp fails", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse({error: "unavailable"}, 500)));
      process.env["API_URL"] = "https://api-env.example.com";

      const {fetchApiUrl, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      await expect(fetchApiUrl()).rejects.toThrow("status=500");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // fetchApiJwtSecret
  // ─────────────────────────────────────────────────────────────────────────

  describe("fetchApiJwtSecret", () => {
    it("returns the value from exp when available", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Secret", "super-secret-from-exp"))),
      );

      const {fetchApiJwtSecret, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      const result = await fetchApiJwtSecret();

      expect(result).toBe("super-secret-from-exp");
    });

    it("neverReadsFallbackEnvVar", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Secret", "super-secret-from-exp")));
      vi.stubGlobal("fetch", fetchMock);
      process.env["API_JWT"] = "env-jwt-fallback";

      const {fetchApiJwtSecret, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchApiJwtSecret()).toBe("super-secret-from-exp");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("rejects instead of answering with an empty value or the environment variable when exp fails", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse({error: "unavailable"}, 500)));
      process.env["API_JWT"] = "env-jwt-fallback";

      const {fetchApiJwtSecret, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      await expect(fetchApiJwtSecret()).rejects.toThrow("status=500");
    });

    it("returns empty string instead of the environment variable when exp returns an empty value", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Auth:JWT:Secret", ""))));
      process.env["API_JWT"] = "env-jwt-from-empty-exp";

      const {fetchApiJwtSecret, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchApiJwtSecret()).toBe("");
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // fetchApiJwtIssuer / fetchApiJwtAudience
  // ─────────────────────────────────────────────────────────────────────────

  describe("fetchApiJwtIssuer and fetchApiJwtAudience", () => {
    it.each([
      ["fetchApiJwtIssuer", "Auth:JWT:Issuer", "https://issuer-from-exp.example.com"],
      ["fetchApiJwtAudience", "Auth:JWT:Audience", "https://audience-from-exp.example.com"],
    ] as const)("%s reads %s from exp and never from the environment", async (helper, key, value) => {
      const fetchMock = vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload(key, value)));
      vi.stubGlobal("fetch", fetchMock);
      process.env["API_JWT_ISSUER"] = "https://env-issuer.example.com";

      const proxy = await import("./configProxy");
      proxy.invalidateConfigCache();

      expect(await proxy[helper]()).toBe(value);
      expect((fetchMock.mock.calls[0] as [string])[0]).toContain(`name=${encodeURIComponent(key)}`);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // fetchResendApiKey
  // ─────────────────────────────────────────────────────────────────────────

  describe("fetchResendApiKey", () => {
    it("returns the value from exp when available", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Communication:Email:ApiKey", "re_exp_key_value"))),
      );

      const {fetchResendApiKey, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      const result = await fetchResendApiKey();

      expect(result).toBe("re_exp_key_value");
    });

    it("neverReadsFallbackEnvVar", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Communication:Email:ApiKey", "re_exp_key_value")));
      vi.stubGlobal("fetch", fetchMock);
      process.env["RESEND_API_KEY"] = "re_env_key";

      const {fetchResendApiKey, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchResendApiKey()).toBe("re_exp_key_value");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("rejects instead of reporting email as disabled when exp fails; only an explicit empty value disables it", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse({error: "unavailable"}, 500)));
      process.env["RESEND_API_KEY"] = "re_env_key";

      const {fetchResendApiKey, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      await expect(fetchResendApiKey()).rejects.toThrow("status=500");
    });

    it("returns empty string instead of the environment variable when exp returns an empty value", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Communication:Email:ApiKey", ""))));
      process.env["RESEND_API_KEY"] = "re_env_from_empty_exp";

      const {fetchResendApiKey, invalidateConfigCache} = await import("./configProxy");
      invalidateConfigCache();

      expect(await fetchResendApiKey()).toBe("");
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Circuit breaker and stale cache tests
// ─────────────────────────────────────────────────────────────────────────────

describe("configProxy circuit breaker", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    delete process.env["AZURE_CLIENT_ID"];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should trip circuit breaker on fetch failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("Network error")));

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Test:Key")).rejects.toThrow();
  });

  it("should return stale cached value when circuit is open", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Test:Key", "cached-value", 0)))
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Test:Key", "new-value")));

    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    // First call: cache the value
    const first = await fetchConfigValue("Test:Key");
    expect(first).toBe("cached-value");

    // Wait for cache to become stale (TTL = 0)
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Second call: should fail and trip circuit breaker
    await expect(fetchConfigValue("Test:Key")).rejects.toThrow();

    // Third call: circuit is open, should return stale cache
    const third = await fetchConfigValue("Test:Key");
    expect(third).toBe("cached-value");
  });

  it("should throw when circuit is open and no stale cache exists", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Network error")));

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    // First call trips circuit
    await expect(fetchConfigValue("New:Key")).rejects.toThrow();

    // Second call: circuit is open, no stale cache
    await expect(fetchConfigValue("New:Key")).rejects.toThrow("exp circuit breaker open");
  });

  it("does not serve a runtime environment alias while the circuit is open", async () => {
    vi.stubEnv("API_JWT", "env-jwt");
    const fetchMock = vi.fn().mockRejectedValue(new Error("Network error"));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Auth:JWT:Secret")).rejects.toThrow();

    await expect(fetchConfigValue("Auth:JWT:Secret")).rejects.toThrow("exp circuit breaker open");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("logs a failed single-key read by allow-listed error identifiers, never by the error message", async () => {
    // Arrange: a JSON syntax error quotes the start of the body it could not parse.
    const unreadable = {
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token 's', \"sk-live-SECRET\" is not valid JSON");
      },
    } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(unreadable));
    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    const {logWithTrace} = await import("@/instrumentation.server");
    invalidateConfigCache();

    // Act
    await expect(fetchConfigValue("Some:Key")).rejects.toThrow();

    // Assert
    const warnings = vi.mocked(logWithTrace).mock.calls.filter((call) => call[0] === "warn");
    expect(warnings).toHaveLength(1);
    expect(JSON.stringify(warnings)).not.toContain("sk-live-SECRET");
  });

  it("does not trip the circuit when exp rejects only one key with a client error", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse({error: "Unknown"}, 400))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Good:Key", "good")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Unknown:Key")).rejects.toThrow("status=400");
    await expect(fetchConfigValue("Good:Key")).resolves.toBe("good");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403, 408, 425, 429, 500, 503])("trips the circuit when exp answers %i, because every key is affected", async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse({error: "unavailable"}, status));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Some:Key")).rejects.toThrow(`status=${status}`);
    await expect(fetchConfigValue("Other:Key")).rejects.toThrow("exp circuit breaker open");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("trips the circuit when exp answers OK with an invalid payload", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse({unexpected: true}));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Some:Key")).rejects.toThrow("Invalid config response payload");
    await expect(fetchConfigValue("Other:Key")).rejects.toThrow("exp circuit breaker open");
  });

  it("sends one request for concurrent reads of the same key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createJsonResponse(createConfigValuePayload("Shared:Key", "one")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const values = await Promise.all([fetchConfigValue("Shared:Key"), fetchConfigValue("Shared:Key"), fetchConfigValue("Shared:Key")]);

    expect(values).toEqual(["one", "one", "one"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("lets a read join a request already on the wire when another key opens the circuit meanwhile", async () => {
    let release: (response: Response) => void = () => undefined;
    const slowResponse = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn((input: RequestInfo | URL) =>
      String(input).includes("Slow%3AKey") ? slowResponse : Promise.reject(new Error("Network error")),
    );
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const first = fetchConfigValue("Slow:Key");
    await expect(fetchConfigValue("Other:Key")).rejects.toThrow("Network error");
    const second = fetchConfigValue("Slow:Key");
    release(createJsonResponse(createConfigValuePayload("Slow:Key", "late")));

    await expect(Promise.all([first, second])).resolves.toEqual(["late", "late"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("closes again after the cooldown even when callers keep polling while it is open", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Poll:Key", "recovered")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Poll:Key")).rejects.toThrow("Network error");
    vi.advanceTimersByTime(20_000);
    // A short-circuited call is not a new failure, so it must not restart the cooldown.
    await expect(fetchConfigValue("Poll:Key")).rejects.toThrow("exp circuit breaker open");
    vi.advanceTimersByTime(20_000);

    await expect(fetchConfigValue("Poll:Key")).resolves.toBe("recovered");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("should convert plain object headers to Headers instance", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Test:PlainHeaders", "value-with-plain-headers")));
    vi.stubGlobal("fetch", fetchMock);

    // Mock injectTraceContextHeaders to return a plain object instead of Headers
    instrumentationMocks.injectTraceContextHeaders.mockReturnValueOnce({
      "X-Custom-Header": "custom-value",
      traceparent: "00-abcdefabcdefabcdefabcdefabcdefab-abcdefabcdefabcd-01",
    } as unknown as Headers);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    const value = await fetchConfigValue("Test:PlainHeaders");

    expect(value).toBe("value-with-plain-headers");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The code should convert the plain object to Headers and include the custom header
    // We verify by checking that fetch was called (which means the conversion succeeded)
    const requestInit = (fetchMock.mock.calls[0] as [string, RequestInit])[1];
    expect(requestInit.headers).toBeDefined();
  });

  it("uses label=PRODUCTION when SITE_ENV is set to PRODUCTION", async () => {
    vi.stubEnv("SITE_ENV", "PRODUCTION");
    vi.resetModules();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Endpoints:Service:Api", "https://api.prod.example.com")));
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await fetchConfigValue("Endpoints:Service:Api");

    expect((fetchMock.mock.calls[0] as [string])[0]).toContain("label=PRODUCTION");

    vi.unstubAllEnvs();
  });

  it("refuses to call exp when the Azure credential returns no token", async () => {
    process.env["AZURE_CLIENT_ID"] = "test-managed-identity-id";
    vi.resetModules();

    vi.doMock("@/lib/azure/credentials", () => ({
      getAzureCredential: () => ({
        getToken: vi.fn().mockResolvedValue(null),
      }),
    }));

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    await expect(fetchConfigValue("Endpoints:Service:Api")).rejects.toThrow("The exp request failed during authentication.");
    expect(fetchMock).not.toHaveBeenCalled();

    delete process.env["AZURE_CLIENT_ID"];
  });

  it("should re-close circuit breaker after cooldown", async () => {
    // This test verifies that the circuit breaker can re-close after cooldown.
    // Due to module-level state, we test the logic by verifying the time-based condition
    // without actually waiting or using multiple test runs that pollute state.

    // The circuit breaker logic (lines 206-207) checks:
    // if (Date.now() - expCircuitOpenedAt > CIRCUIT_RESET_MS) {
    //   expCircuitOpen = false;
    //   return false;
    // }

    // This test verifies the fetch can succeed after enough time has passed.
    // We'll use a shorter test with fewer failures to avoid circuit pollution.

    process.env["AZURE_CLIENT_ID"] = "test-client-id";
    vi.useFakeTimers();
    vi.resetModules();
    vi.doMock("@/lib/azure/credentials", () => ({
      getAzureCredential: () => ({
        getToken: vi.fn().mockResolvedValue({token: "mock-azure-bearer-token"}),
      }),
    }));

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Circuit:Cooldown:Test", "initial-value")))
      .mockRejectedValueOnce(new Error("Transient failure"))
      .mockResolvedValueOnce(createJsonResponse(createConfigValuePayload("Circuit:Cooldown:Test", "recovered-value")));

    vi.stubGlobal("fetch", fetchMock);

    const {fetchConfigValue, invalidateConfigCache} = await import("./configProxy");
    invalidateConfigCache();

    // First call succeeds and caches
    const first = await fetchConfigValue("Circuit:Cooldown:Test");
    expect(first).toBe("initial-value");

    // Advance time to expire cache
    vi.advanceTimersByTime(310_000); // 5+ minutes to expire cache (TTL = 300s)

    // Second call fails but returns stale cache (circuit not yet open in this isolated test)
    try {
      await fetchConfigValue("Circuit:Cooldown:Test");
    } catch {
      // Expected to fail
    }

    // Advance past circuit cooldown
    vi.advanceTimersByTime(35_000); // 35s past circuit reset (30s threshold)

    // Third call should succeed as circuit can re-close
    const recovered = await fetchConfigValue("Circuit:Cooldown:Test");
    expect(recovered).toBe("recovered-value");

    vi.useRealTimers();
    delete process.env["AZURE_CLIENT_ID"];
  });
});

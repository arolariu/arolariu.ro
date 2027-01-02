// @vitest-environment node

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {logWithTrace} from "@/instrumentation.server";

import type {ExpClient, ExpRunTimeResult} from "./client";

vi.mock("@/instrumentation.server", () => ({
  withSpan: vi.fn((_name: string, fn: () => unknown) => fn()),
  logWithTrace: vi.fn(),
  addSpanEvent: vi.fn(),
  injectTraceContextHeaders: vi.fn((headers: Headers) => headers),
}));

import {
  installSnapshot,
  mirrorRuntimeEnvironment,
  readSnapshotValue,
  refreshSnapshotIfStale,
  RESTART_REQUIRED_KEYS,
  validateRunTimeConfig,
} from "./snapshot";

const SNAPSHOT_KEY = Symbol.for("arolariu.ro.config.runtimeSnapshot");

const baseConfig = {
  "Site:Environment": "Development",
  "Auth:Clerk:SecretKey": "clerk-one",
  "Auth:JWT:Secret": "jwt-one",
  "Auth:JWT:Issuer": "issuer-one",
  "Auth:JWT:Audience": "audience-one",
  "Communication:Email:ApiKey": "",
  "Endpoints:Service:Api": "https://api.one.test",
  "Endpoints:Storage:Blob": "https://blob.one.test",
} as const;

const T0 = 1_000_000;
const SECOND = 1000;

function document(overrides: Record<string, string | undefined> = {}, refreshIntervalSeconds = 300): ExpRunTimeResult {
  const config: Record<string, string> = {...baseConfig};
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete config[key];
    else config[key] = value;
  }
  return {kind: "document", config, refreshIntervalSeconds};
}

function clientReturning(...results: Array<ExpRunTimeResult | Error>): ExpClient & {calls: () => number} {
  let calls = 0;
  return {
    fetchRunTimeDocument: vi.fn(async () => {
      const next = results[Math.min(calls, results.length - 1)];
      calls += 1;
      if (next instanceof Error) throw next;
      if (next === undefined) throw new Error("no result configured");
      return next;
    }),
    fetchConfigPayload: vi.fn(),
    calls: () => calls,
  };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function logged(level: string): Array<{message: string; fields: Record<string, unknown>}> {
  return vi
    .mocked(logWithTrace)
    .mock.calls.filter((call) => call[0] === level)
    .map((call) => ({message: String(call[1]), fields: (call[2] ?? {}) as Record<string, unknown>}));
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, SNAPSHOT_KEY);
  vi.mocked(logWithTrace).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("validateRunTimeConfig", () => {
  it("accepts a document with every required key for the expected environment", () => {
    expect(validateRunTimeConfig({...baseConfig}, "DEVELOPMENT")).toBeUndefined();
  });

  it("accepts an empty email key, which is optional", () => {
    expect(validateRunTimeConfig({...baseConfig, "Communication:Email:ApiKey": ""}, "DEVELOPMENT")).toBeUndefined();
  });

  it("rejects a document for another environment", () => {
    expect(validateRunTimeConfig({...baseConfig, "Site:Environment": "Production"}, "DEVELOPMENT")).toBe(
      "Runtime configuration environment does not match DEVELOPMENT. Check the exp configuration label.",
    );
  });

  it.each(["Auth:JWT:Secret", "Endpoints:Service:Api"])("rejects a blank %s and names it", (key) => {
    expect(validateRunTimeConfig({...baseConfig, [key]: "  "}, "DEVELOPMENT")).toBe(
      `Missing private runtime configuration: ${key}. Configure the DEVELOPMENT label in exp.`,
    );
  });

  it("rejects an absent key and names it", () => {
    const {"Auth:JWT:Issuer": _omitted, ...rest} = baseConfig;

    expect(validateRunTimeConfig(rest, "DEVELOPMENT")).toBe(
      "Missing private runtime configuration: Auth:JWT:Issuer. Configure the DEVELOPMENT label in exp.",
    );
  });
});

describe("mirrorRuntimeEnvironment", () => {
  it("mirrors only the Clerk secret into the process environment", () => {
    vi.stubEnv("CLERK_SECRET_KEY", "");
    vi.stubEnv("API_JWT", "");

    mirrorRuntimeEnvironment({...baseConfig});

    expect(process.env["CLERK_SECRET_KEY"]).toBe("clerk-one");
    expect(process.env["API_JWT"]).toBe("");
  });

  it("lists the Clerk secret as the one value a restart is needed for", () => {
    expect(RESTART_REQUIRED_KEYS).toEqual(["Auth:Clerk:SecretKey"]);
  });
});

describe("readSnapshotValue", () => {
  it("returns undefined before a snapshot is installed", () => {
    expect(readSnapshotValue("Auth:JWT:Secret")).toBeUndefined();
  });

  it("serves an installed value, including an empty one", () => {
    installSnapshot({...baseConfig}, 300);

    expect(readSnapshotValue("Auth:JWT:Secret")).toBe("jwt-one");
    expect(readSnapshotValue("Communication:Email:ApiKey")).toBe("");
    expect(readSnapshotValue("Not:Installed")).toBeUndefined();
  });

  it("does not treat an inherited property name as a value", () => {
    installSnapshot({...baseConfig}, 300);

    expect(readSnapshotValue("toString")).toBeUndefined();
  });
});

describe("refreshSnapshotIfStale", () => {
  it("does not call exp while the snapshot is within its interval", async () => {
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document());
    const installedAt = Date.now();

    refreshSnapshotIfStale(client, installedAt + 299 * SECOND);
    await flush();

    expect(client.calls()).toBe(0);
  });

  it("serves the old value while one refresh runs, then the rotated value", async () => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Auth:JWT:Secret": "jwt-two"}));

    // Act
    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    const during = readSnapshotValue("Auth:JWT:Secret");
    await flush();
    const after = readSnapshotValue("Auth:JWT:Secret");

    // Assert
    expect(during).toBe("jwt-one");
    expect(after).toBe("jwt-two");
    expect(client.calls()).toBe(1);
  });

  it("asks exp once for many concurrent callers", async () => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    let release: (result: ExpRunTimeResult) => void = () => undefined;
    const fetchRunTimeDocument = vi.fn(
      () =>
        new Promise<ExpRunTimeResult>((resolve) => {
          release = resolve;
        }),
    );
    const client: ExpClient = {fetchRunTimeDocument, fetchConfigPayload: vi.fn()};

    // Act
    for (let caller = 0; caller < 5; caller += 1) refreshSnapshotIfStale(client, T0 + 400 * SECOND);
    release(document({"Auth:JWT:Secret": "jwt-two"}));
    await flush();

    // Assert
    expect(fetchRunTimeDocument).toHaveBeenCalledTimes(1);
  });

  it("makes a single attempt, leaving the next read to try again", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document());

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(client.fetchRunTimeDocument).toHaveBeenCalledWith({maxAttempts: 1});
  });

  it("does not ask again within the interval after a successful refresh", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document());

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();
    refreshSnapshotIfStale(client, T0 + 400 * SECOND);
    await flush();

    expect(client.calls()).toBe(1);
  });

  it("adopts the interval exp publishes, kept within 30 seconds and one hour", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 5);
    const client = clientReturning(document());

    refreshSnapshotIfStale(client, T0 + 29 * SECOND);
    await flush();
    expect(client.calls()).toBe(0);

    refreshSnapshotIfStale(client, T0 + 31 * SECOND);
    await flush();
    expect(client.calls()).toBe(1);
  });

  it.each<[string, ExpRunTimeResult | Error]>([
    ["a non-OK status", {kind: "status", status: 503}],
    ["a malformed body", {kind: "malformed"}],
    ["a thrown failure", new Error("network down")],
  ])("keeps the last values and warns once after %s", async (_name, outcome) => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(outcome);

    // Act
    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    // Assert
    expect(readSnapshotValue("Auth:JWT:Secret")).toBe("jwt-one");
    expect(logged("warn")).toHaveLength(1);
  });

  it("does not retry for 30 seconds after a failure, then tries again", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning({kind: "status", status: 503}, document({"Auth:JWT:Secret": "jwt-two"}));

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();
    refreshSnapshotIfStale(client, T0 + 320 * SECOND);
    await flush();
    expect(client.calls()).toBe(1);

    refreshSnapshotIfStale(client, T0 + 332 * SECOND);
    await flush();
    expect(client.calls()).toBe(2);
    expect(readSnapshotValue("Auth:JWT:Secret")).toBe("jwt-two");
  });

  it("counts the 30 seconds from when a slow refresh failed, not from when it started", async () => {
    // Arrange
    const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const fetchRunTimeDocument = vi
      .fn<ExpClient["fetchRunTimeDocument"]>()
      .mockImplementationOnce(async () => {
        clock.mockReturnValue(T0 + 30 * SECOND);
        throw new Error("deadline expired");
      })
      .mockResolvedValue(document());
    const client: ExpClient = {fetchRunTimeDocument, fetchConfigPayload: vi.fn()};

    // Act
    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();
    refreshSnapshotIfStale(client, T0 + 341 * SECOND);
    await flush();

    // Assert
    expect(fetchRunTimeDocument).toHaveBeenCalledTimes(1);

    refreshSnapshotIfStale(client, T0 + 362 * SECOND);
    await flush();
    expect(fetchRunTimeDocument).toHaveBeenCalledTimes(2);
  });

  it("counts the interval from when a slow refresh succeeded, not from when it started", async () => {
    // Arrange
    const clock = vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const fetchRunTimeDocument = vi
      .fn<ExpClient["fetchRunTimeDocument"]>()
      .mockImplementationOnce(async () => {
        clock.mockReturnValue(T0 + 30 * SECOND);
        return document({}, 30);
      })
      .mockResolvedValue(document());
    const client: ExpClient = {fetchRunTimeDocument, fetchConfigPayload: vi.fn()};

    // Act: the refresh starts at +301 s and takes 30 s, so the 30 s interval it published runs from +331 s.
    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();
    refreshSnapshotIfStale(client, T0 + 340 * SECOND);
    await flush();

    // Assert
    expect(fetchRunTimeDocument).toHaveBeenCalledTimes(1);

    refreshSnapshotIfStale(client, T0 + 362 * SECOND);
    await flush();
    expect(fetchRunTimeDocument).toHaveBeenCalledTimes(2);
  });

  it("rejects a refreshed document that lost a required key and keeps the old values", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Auth:JWT:Issuer": undefined, "Auth:JWT:Secret": "jwt-two"}));

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(readSnapshotValue("Auth:JWT:Secret")).toBe("jwt-one");
    expect(logged("warn")[0]?.fields["reason"]).toContain("Auth:JWT:Issuer");
  });

  it("rejects a refreshed document for a different environment", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Site:Environment": "Production", "Auth:JWT:Secret": "jwt-two"}));

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(readSnapshotValue("Auth:JWT:Secret")).toBe("jwt-one");
  });

  it("logs a changed key by name only, never by value", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Auth:JWT:Secret": "jwt-SECRET-two"}));

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(logged("info")[0]?.fields["changedKeys"]).toEqual(["Auth:JWT:Secret"]);
    expect(JSON.stringify(vi.mocked(logWithTrace).mock.calls)).not.toContain("jwt-SECRET-two");
  });

  it("names no key a document invents unless it looks like a configuration key, so a response cannot put its text into a log", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Auth:JWT:Secret": "jwt-two", "forged\nlevel=error token": "x", "Tenant:New-Key.1": "y"}));

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(logged("info")[0]?.fields["changedKeys"]).toEqual(["<unsafe key name>", "Auth:JWT:Secret", "Tenant:New-Key.1"]);
    expect(JSON.stringify(vi.mocked(logWithTrace).mock.calls)).not.toContain("forged");
  });

  it("does not quote a rejected value's key when it is not a plain key name", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning({kind: "malformed", invalidKey: "<html>502 Bad Gateway</html>"});

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(logged("warn")[0]?.fields["reason"]).toBe("invalid value for <unsafe key name>");
  });

  it("stays silent when nothing changed", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document());

    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    expect(logged("info")).toHaveLength(0);
    expect(logged("warn")).toHaveLength(0);
  });

  it("says a restart is needed when the Clerk secret changes, names the key, and leaves the environment alone", async () => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    vi.stubEnv("CLERK_SECRET_KEY", "clerk-one");
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document({"Auth:Clerk:SecretKey": "clerk-SECRET-two"}));

    // Act
    refreshSnapshotIfStale(client, T0 + 301 * SECOND);
    await flush();

    // Assert
    const [restart] = logged("warn");
    expect(restart?.message).toContain("restart");
    expect(restart?.fields["keys"]).toEqual(["Auth:Clerk:SecretKey"]);
    expect(process.env["CLERK_SECRET_KEY"]).toBe("clerk-one");
    expect(JSON.stringify(vi.mocked(logWithTrace).mock.calls)).not.toContain("clerk-SECRET-two");
  });

  it("does not throw when the client fails synchronously", () => {
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client: ExpClient = {
      fetchRunTimeDocument: () => {
        throw new Error("boom");
      },
      fetchConfigPayload: vi.fn(),
    };

    expect(() => refreshSnapshotIfStale(client, T0 + 301 * SECOND)).not.toThrow();
  });

  it("does nothing before a snapshot is installed", async () => {
    const client = clientReturning(document());

    refreshSnapshotIfStale(client, T0);
    await flush();

    expect(client.calls()).toBe(0);
  });

  it("builds the client only when a refresh will actually start", async () => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const client = clientReturning(document());
    const createClient = vi.fn(() => client);

    // Act
    refreshSnapshotIfStale(createClient, T0 + 299 * SECOND);
    await flush();
    const builtWhileFresh = createClient.mock.calls.length;
    refreshSnapshotIfStale(createClient, T0 + 301 * SECOND);
    await flush();

    // Assert
    expect(builtWhileFresh).toBe(0);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(client.calls()).toBe(1);
  });

  it("contains a failure to build the client and waits out the back-off", async () => {
    // Arrange
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const createClient = vi.fn((): ExpClient => {
      throw new Error("identity unavailable");
    });

    // Act
    expect(() => refreshSnapshotIfStale(createClient, T0 + 301 * SECOND)).not.toThrow();
    await flush();
    refreshSnapshotIfStale(createClient, T0 + 310 * SECOND);
    await flush();

    // Assert
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(logged("warn")).toHaveLength(1);
  });

  it("gives up on a refresh that never answers, so a later read can try again", async () => {
    // Arrange
    vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
    vi.spyOn(Date, "now").mockReturnValue(T0);
    installSnapshot({...baseConfig}, 300);
    const fetchRunTimeDocument = vi.fn(() => new Promise<ExpRunTimeResult>(() => undefined));
    const client: ExpClient = {fetchRunTimeDocument, fetchConfigPayload: vi.fn()};

    try {
      // Act
      refreshSnapshotIfStale(client, T0 + 301 * SECOND);
      refreshSnapshotIfStale(client, T0 + 302 * SECOND);
      const askedWhileHung = fetchRunTimeDocument.mock.calls.length;
      await vi.advanceTimersByTimeAsync(120 * SECOND);
      refreshSnapshotIfStale(client, T0 + 400 * SECOND);

      // Assert
      expect(askedWhileHung).toBe(1);
      expect(fetchRunTimeDocument).toHaveBeenCalledTimes(2);
      expect(logged("warn")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// @vitest-environment node

import {readFileSync} from "node:fs";
import {createServer, type RequestListener, type Server} from "node:http";
import type {AddressInfo} from "node:net";
import {fileURLToPath} from "node:url";
import {afterEach, describe, expect, it, vi} from "vitest";

import {ExpReadRefusedError} from "./failure";
import {resolveExpSettings, type ExpSettings} from "./settings";

vi.mock("@/instrumentation.server", () => ({
  withSpan: vi.fn((_name: string, fn: () => unknown) => fn()),
  logWithTrace: vi.fn(),
  addSpanEvent: vi.fn(),
  injectTraceContextHeaders: vi.fn((headers: Headers) => headers),
}));

import {createExpClient, ExpRequestError} from "./client";

function fixture(name: string): unknown {
  const path = fileURLToPath(new URL(`../../../../../../docs/configuration/fixtures/${name}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

const settings: ExpSettings = resolveExpSettings({INFRA: "local", SITE_ENV: "DEVELOPMENT", EXP_PROXY_URL: "http://exp.test"});
const identity = {name: "website-server", version: "abc123", instance: "host-1234abcd"} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, {status});
}

type FetchCall = Readonly<{url: string; init: RequestInit}>;

function recordingFetch(respond: () => Response | Promise<Response>): {fetchImpl: typeof fetch; calls: FetchCall[]} {
  const calls: FetchCall[] = [];
  const fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({url: String(input), init: init ?? {}});
    return Promise.resolve(respond());
  }) as typeof fetch;
  return {fetchImpl, calls};
}

function header(call: FetchCall | undefined, name: string): string | null {
  return new Headers(call?.init.headers).get(name);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("createExpClient.fetchRunTimeDocument", () => {
  it("sends the target, the identity, and a request id with the run-time request", async () => {
    // Arrange
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse(fixture("run-time.website.json")));
    const client = createExpClient({settings, identity, fetchImpl, getBearerToken: async () => "token-1"});

    // Act
    await client.fetchRunTimeDocument();

    // Assert
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://exp.test/api/v1/run-time?for=website&label=DEVELOPMENT");
    expect(header(calls[0], "X-Exp-Target")).toBe("website");
    expect(header(calls[0], "X-Exp-Client")).toBe("website-server");
    expect(header(calls[0], "X-Exp-Version")).toBe("abc123");
    expect(header(calls[0], "X-Exp-Instance")).toBe("host-1234abcd");
    expect(header(calls[0], "User-Agent")).toBe("website-server/abc123");
    expect(header(calls[0], "X-Request-Id")).toMatch(/^[0-9a-f]{32}$/u);
    expect(header(calls[0], "Authorization")).toBe("Bearer token-1");
  });

  it("keeps the request id the trace context already set", async () => {
    // Arrange
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse(fixture("run-time.website.json")));
    const injectTraceHeaders = (headers: Headers): Headers => {
      headers.set("X-Request-Id", "trace-id-from-active-span");
      return headers;
    };
    const client = createExpClient({settings, identity, fetchImpl, injectTraceHeaders});

    // Act
    await client.fetchRunTimeDocument();

    // Assert
    expect(header(calls[0], "X-Request-Id")).toBe("trace-id-from-active-span");
  });

  it("parses the shared website fixture into a document", async () => {
    // Arrange
    const body = fixture("run-time.website.json") as {config: Record<string, string>};
    const {fetchImpl} = recordingFetch(() => jsonResponse(body));
    const client = createExpClient({settings, identity, fetchImpl});

    // Act
    const result = await client.fetchRunTimeDocument();

    // Assert
    expect(result).toEqual({kind: "document", config: body.config, refreshIntervalSeconds: 300});
  });

  it("reports a missing published interval as the contract default", async () => {
    const {fetchImpl} = recordingFetch(() => jsonResponse({target: "website", config: {"Site:Name": "x"}}));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).resolves.toEqual({
      kind: "document",
      config: {"Site:Name": "x"},
      refreshIntervalSeconds: 300,
    });
  });

  it.each([
    ["error-unauthorized.json", 401],
    ["error-missing-keys.json", 500],
  ])("maps the %s answer to a status outcome", async (name, status) => {
    const {fetchImpl} = recordingFetch(() => jsonResponse(fixture(name), status));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).resolves.toEqual({kind: "status", status});
  });

  it("maps a body that is not JSON to a malformed outcome", async () => {
    const {fetchImpl} = recordingFetch(() => new Response("<html>", {status: 200}));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).resolves.toEqual({kind: "malformed"});
  });

  it.each([
    ["a document for another target", {target: "api", config: {}}],
    ["a document without a config object", {target: "website"}],
    ["an array", []],
  ])("maps %s to a malformed outcome", async (_name, body) => {
    const {fetchImpl} = recordingFetch(() => jsonResponse(body));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).resolves.toEqual({kind: "malformed"});
  });

  it("names the key whose value is not a string, and never the value", async () => {
    const {fetchImpl} = recordingFetch(() => jsonResponse({target: "website", config: {"Auth:JWT:Secret": 42}}));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).resolves.toEqual({kind: "malformed", invalidKey: "Auth:JWT:Secret"});
  });

  it("wraps a credential failure as an authentication-stage error", async () => {
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse({}));
    const cause = new Error("no token");
    const client = createExpClient({
      settings,
      identity,
      fetchImpl,
      getBearerToken: () => Promise.reject(cause),
    });

    const failure: unknown = await client.fetchRunTimeDocument().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExpRequestError);
    expect((failure as ExpRequestError).stage).toBe("authentication");
    expect((failure as ExpRequestError).cause).toBe(cause);
    expect(calls).toHaveLength(0);
  });

  it("wraps a network failure as an http-stage error without retrying it", async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    const client = createExpClient({settings: {...settings, runtimeMaxAttempts: 3}, identity, fetchImpl, sleep: async () => undefined});

    const failure: unknown = await client.fetchRunTimeDocument().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExpRequestError);
    expect((failure as ExpRequestError).stage).toBe("http");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries an expired deadline with jittered exponential waits, then gives up", async () => {
    // Arrange: the request never answers, so each attempt ends when its own deadline aborts it.
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {once: true});
        }),
    ) as unknown as typeof fetch;
    const waits: number[] = [];
    const client = createExpClient({
      settings: {...settings, runtimeFetchTimeoutMs: 5, runtimeMaxAttempts: 3},
      identity,
      fetchImpl,
      sleep: async (milliseconds) => {
        waits.push(milliseconds);
      },
    });

    // Act
    const failure: unknown = await client.fetchRunTimeDocument().catch((error: unknown) => error);

    // Assert
    expect(failure).toBeInstanceOf(ExpRequestError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeGreaterThanOrEqual(750);
    expect(waits[0]).toBeLessThanOrEqual(1250);
    expect(waits[1]).toBeGreaterThanOrEqual(1500);
    expect(waits[1]).toBeLessThanOrEqual(2500);
  });

  it("makes a single attempt when the caller asks for one", async () => {
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {once: true});
        }),
    ) as unknown as typeof fetch;
    const client = createExpClient({
      settings: {...settings, runtimeFetchTimeoutMs: 5, runtimeMaxAttempts: 3},
      identity,
      fetchImpl,
      sleep: async () => undefined,
    });

    await client.fetchRunTimeDocument({maxAttempts: 1}).catch(() => undefined);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid base URL before any request is made", async () => {
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse({}));
    const client = createExpClient({settings: {...settings, baseUrl: "not a url"}, identity, fetchImpl});

    await expect(client.fetchRunTimeDocument()).rejects.toThrow("EXP_PROXY_URL must be a valid URL.");
    expect(calls).toHaveLength(0);
  });

  it.each(["https://operator:pa55word@exp.example.test", "https://:pa55word@exp.example.test"])(
    "refuses a base URL that carries credentials, without quoting it or making a request (%s)",
    async (baseUrl) => {
      const {fetchImpl, calls} = recordingFetch(() => jsonResponse({}));
      const client = createExpClient({settings: {...settings, baseUrl}, identity, fetchImpl});

      const failure = await client.fetchRunTimeDocument().catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe("EXP_PROXY_URL must not contain credentials.");
      expect(calls).toHaveLength(0);
    },
  );
});

describe("createExpClient.fetchConfigPayload", () => {
  it("returns the typed payload and sends the identity with the request", async () => {
    // Arrange
    const payload = fixture("config-value.json");
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse(payload));
    const client = createExpClient({settings, identity, fetchImpl});

    // Act
    const result = await client.fetchConfigPayload("Site:Name");

    // Assert
    expect(result).toEqual(payload);
    expect(calls[0]?.url).toBe("http://exp.test/api/v1/config?name=Site%3AName&label=DEVELOPMENT");
    expect(header(calls[0], "X-Exp-Client")).toBe("website-server");
    expect(header(calls[0], "X-Exp-Target")).toBe("website");
  });

  it("refuses a key exp answered with an ordinary client error, so the circuit stays closed", async () => {
    const {fetchImpl} = recordingFetch(() => jsonResponse(fixture("error-unauthorized.json"), 400));
    const client = createExpClient({settings, identity, fetchImpl});

    const failure: unknown = await client.fetchConfigPayload("Nope").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExpReadRefusedError);
    expect((failure as Error).message).toBe("Failed to fetch config 'Nope' (status=400).");
  });

  it.each([401, 403, 429, 503])("treats status %i as a failure of the whole exchange", async (status) => {
    const {fetchImpl} = recordingFetch(() => jsonResponse({}, status));
    const client = createExpClient({settings, identity, fetchImpl});

    const failure: unknown = await client.fetchConfigPayload("Some:Key").catch((error: unknown) => error);

    expect(failure).not.toBeInstanceOf(ExpReadRefusedError);
    expect((failure as Error).message).toBe(`Failed to fetch config 'Some:Key' (status=${status}).`);
  });

  it("rejects a payload that is not a config value", async () => {
    const {fetchImpl} = recordingFetch(() => jsonResponse({value: "x"}));
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchConfigPayload("Some:Key")).rejects.toThrow("Invalid config response payload for key 'Some:Key'.");
  });

  it.each([
    ["https://operator:pa55word@exp.example.test", "EXP_PROXY_URL must not contain credentials."],
    ["not a url", "EXP_PROXY_URL must be a valid URL."],
  ])("refuses the base URL %s before any request, so a span never records a fetch error that quotes it", async (baseUrl, message) => {
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse({}));
    const getBearerToken = vi.fn(async () => "token-1");
    const client = createExpClient({settings: {...settings, baseUrl}, identity, fetchImpl, getBearerToken});

    const failure = await client.fetchConfigPayload("Some:Key").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe(message);
    expect(calls).toHaveLength(0);
    expect(getBearerToken).not.toHaveBeenCalled();
  });

  it("does not let a body that is not JSON put its text into the failure, which a span records", async () => {
    // JSON.parse quotes the start of the text it could not parse, so that message must never escape.
    const {fetchImpl} = recordingFetch(() => new Response("sentinel-secret-value is not json", {status: 200}));
    const client = createExpClient({settings, identity, fetchImpl});

    const failure: unknown = await client.fetchConfigPayload("Some:Key").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe("Invalid config response payload for key 'Some:Key'.");
    expect((failure as Error).cause).toBeUndefined();
  });

  it("lets a deadline that expires while the body is read pass through instead of calling the payload invalid", async () => {
    const expired = new DOMException("The operation timed out.", "TimeoutError");
    const {fetchImpl} = recordingFetch(() => ({ok: true, status: 200, json: () => Promise.reject(expired)}) as unknown as Response);
    const client = createExpClient({settings, identity, fetchImpl});

    await expect(client.fetchConfigPayload("Some:Key")).rejects.toBe(expired);
  });

  it("gives up on a key whose token never arrives once the authentication deadline passes", async () => {
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse({}));
    const getBearerToken = (signal?: AbortSignal): Promise<string> =>
      new Promise<string>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), {once: true});
      });
    const client = createExpClient({settings: {...settings, authTimeoutMs: 20}, identity, fetchImpl, getBearerToken});

    const failure: unknown = await client.fetchConfigPayload("Some:Key").catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ExpRequestError);
    expect((failure as ExpRequestError).stage).toBe("authentication");
    expect(calls).toHaveLength(0);
  });
});

describe("createExpClient redirects", () => {
  async function listen(handler: RequestListener): Promise<{server: Server; url: string}> {
    const server = createServer(handler);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    return {server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`};
  }

  function close(server: Server): Promise<void> {
    return new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  it("does not follow a redirect for either read, so another host's document is never adopted", async () => {
    // Arrange
    const landed: string[] = [];
    const target = await listen((request, response) => {
      landed.push(request.url ?? "");
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(fixture("run-time.website.json")));
    });
    const origin = await listen((_request, response) => {
      response.statusCode = 302;
      response.setHeader("Location", `${target.url}/api/v1/run-time`);
      response.end();
    });
    const redirected = resolveExpSettings({INFRA: "local", SITE_ENV: "DEVELOPMENT", EXP_PROXY_URL: origin.url});
    const client = createExpClient({settings: redirected, identity});

    try {
      // Act
      const document = await client.fetchRunTimeDocument();
      const singleKey = client.fetchConfigPayload("Site:Name");

      // Assert
      expect(document).toEqual({kind: "status", status: 302});
      await expect(singleKey).rejects.toThrow("status=302");
      expect(landed).toEqual([]);
    } finally {
      await Promise.all([close(origin.server), close(target.server)]);
    }
  });
});

describe("createExpClient construction", () => {
  it("uses the settings it was given and ignores the environment", async () => {
    // Arrange
    vi.stubEnv("EXP_PROXY_URL", "http://from-environment");
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse(fixture("config-value.json")));
    const client = createExpClient({settings, identity, fetchImpl});

    // Act
    await client.fetchConfigPayload("Site:Name");

    // Assert
    expect(calls[0]?.url.startsWith("http://exp.test/")).toBe(true);
  });

  it("looks up the global fetch when a request is made, not when the client is created", async () => {
    // Arrange
    const client = createExpClient({settings, identity});
    const stub = vi.fn(() => Promise.resolve(jsonResponse(fixture("config-value.json"))));
    vi.stubGlobal("fetch", stub);

    // Act
    await client.fetchConfigPayload("Site:Name");

    // Assert
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it("asks for an Azure token only when the settings require Azure authentication", async () => {
    const {fetchImpl, calls} = recordingFetch(() => jsonResponse(fixture("config-value.json")));
    const bearer = vi.fn(async () => "unexpected");
    const local = createExpClient({settings, identity, fetchImpl});
    const azure = createExpClient({settings: {...settings, useAzureAuth: true}, identity, fetchImpl, getBearerToken: bearer});

    await local.fetchConfigPayload("Site:Name");
    await azure.fetchConfigPayload("Site:Name");

    expect(header(calls[0], "Authorization")).toBeNull();
    expect(header(calls[1], "Authorization")).toBe("Bearer unexpected");
    expect(bearer).toHaveBeenCalledTimes(1);
  });
});

/**
 * @fileoverview Unit tests for the website's exp client identity.
 * @module sites/arolariu.ro/src/lib/config/exp/identity.test
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {expIdentityHeaders, resolveExpIdentity} from "./identity";

const os = vi.hoisted(() => ({hostname: vi.fn<() => string>()}));

vi.mock("node:os", async (importOriginal) => ({...(await importOriginal<typeof import("node:os")>()), hostname: os.hostname}));

const INSTANCE_KEY = Symbol.for("arolariu.ro.config.expInstanceNonce");

beforeEach(() => {
  Reflect.deleteProperty(globalThis, INSTANCE_KEY);
  os.hostname.mockReturnValue("test-host");
});

describe("resolveExpIdentity", () => {
  it("names the client website-server in the shape exp accepts", () => {
    const identity = resolveExpIdentity({COMMIT_SHA: "abc123"});

    expect(identity.name).toBe("website-server");
    expect(identity.name).toMatch(/^[a-z][a-z0-9-]{1,39}$/u);
  });

  it("reports the build commit as the version and dev when there is none", () => {
    expect(resolveExpIdentity({COMMIT_SHA: "abc123"}).version).toBe("abc123");
    expect(resolveExpIdentity({}).version).toBe("dev");
    expect(resolveExpIdentity({COMMIT_SHA: "   "}).version).toBe("dev");
  });

  it("identifies the instance as host name plus a short nonce that stays stable for the process", () => {
    const first = resolveExpIdentity({});
    const second = resolveExpIdentity({});

    expect(first.instance).toMatch(/^[A-Za-z0-9._-]+-[0-9a-f]{8}$/u);
    expect(second.instance).toBe(first.instance);
  });

  it("shares the nonce with a second copy of the module, as Turbopack layers are separate module graphs", async () => {
    const first = resolveExpIdentity({});
    vi.resetModules();
    const {resolveExpIdentity: resolveInAnotherLayer} = await import("./identity");

    expect(resolveInAnotherLayer).not.toBe(resolveExpIdentity);
    expect(resolveInAnotherLayer({}).instance).toBe(first.instance);
  });

  it("strips control characters and bounds the version so a header cannot inject a log line", () => {
    const hostile = resolveExpIdentity({COMMIT_SHA: `abc\r\nforged=1${"x".repeat(100)}`});

    expect(hostile.version).not.toMatch(/[\r\n]/u);
    expect(hostile.version.length).toBeLessThanOrEqual(64);
    expect(hostile.version.startsWith("abcforged=1")).toBe(true);
  });

  it("shortens a very long host name to fit 64 characters and keeps the nonce", () => {
    os.hostname.mockReturnValueOnce("h".repeat(200));

    const {instance} = resolveExpIdentity({});

    expect(instance).toHaveLength(64);
    expect(instance).toMatch(/^h{55}-[0-9a-f]{8}$/u);
  });
});

describe("expIdentityHeaders", () => {
  it("sends the client, version, instance, a User-Agent, and the correlation id", () => {
    const headers = expIdentityHeaders({name: "website-server", version: "abc123", instance: "host-0a1b2c3d"}, "req-1");

    expect(headers).toEqual({
      "X-Exp-Client": "website-server",
      "X-Exp-Version": "abc123",
      "X-Exp-Instance": "host-0a1b2c3d",
      "User-Agent": "website-server/abc123",
      "X-Request-Id": "req-1",
    });
  });
});

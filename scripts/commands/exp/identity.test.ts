// @vitest-environment node
/**
 * @fileoverview Tests for the identity the build launcher reports to exp.
 * @module scripts/commands/exp/identity.test
 */

import {describe, expect, it} from "vitest";

import packageJson from "../../../package.json" with {type: "json"};
import {expIdentityHeaders, resolveLauncherIdentity} from "./identity.ts";

describe("resolveLauncherIdentity", () => {
  it("reports itself as website-build with the package version", () => {
    const identity = resolveLauncherIdentity({}, "1a2b3c4d");

    expect(identity.name).toBe("website-build");
    expect(identity.version).toBe(packageJson.version);
  });

  it("names the GitHub run and attempt as the instance in CI", () => {
    const identity = resolveLauncherIdentity({GITHUB_RUN_ID: "987654", GITHUB_RUN_ATTEMPT: "2", COMPUTERNAME: "ignored"}, "1a2b3c4d");

    expect(identity.instance).toBe("gh-987654-2-1a2b3c4d");
  });

  it("falls back to the machine name, then to local, outside CI", () => {
    expect(resolveLauncherIdentity({COMPUTERNAME: "DEV-BOX"}, "1a2b3c4d").instance).toBe("DEV-BOX-1a2b3c4d");
    expect(resolveLauncherIdentity({HOSTNAME: "linux-box"}, "1a2b3c4d").instance).toBe("linux-box-1a2b3c4d");
    expect(resolveLauncherIdentity({}, "1a2b3c4d").instance).toBe("local-1a2b3c4d");
  });

  it("keeps printable ASCII only and at most 64 characters, so a variable cannot inject a line into exp's logs", () => {
    const identity = resolveLauncherIdentity({COMPUTERNAME: `box\r\nX-Injected: yes${"é".repeat(10)}${"x".repeat(100)}`}, "1a2b3c4d");

    expect(identity.instance).not.toMatch(/[\r\n]/u);
    expect(identity.instance).toMatch(/^[\u0020-\u007E]+$/u);
    expect(identity.instance.length).toBeLessThanOrEqual(64);
  });

  it("keeps the nonce when a long machine name is shortened, so two launches on one machine stay distinguishable", () => {
    const identity = resolveLauncherIdentity({COMPUTERNAME: "m".repeat(100)}, "1a2b3c4d");

    expect(identity.instance).toHaveLength(64);
    expect(identity.instance.endsWith("-1a2b3c4d")).toBe(true);
  });
});

describe("expIdentityHeaders", () => {
  it("carries the client, version, instance, user agent, and request id", () => {
    const headers = expIdentityHeaders({name: "website-build", version: "0.0.0", instance: "local-1a2b3c4d"}, "req-1");

    expect(headers).toEqual({
      "X-Exp-Client": "website-build",
      "X-Exp-Version": "0.0.0",
      "X-Exp-Instance": "local-1a2b3c4d",
      "User-Agent": "website-build/0.0.0",
      "X-Request-Id": "req-1",
    });
  });
});

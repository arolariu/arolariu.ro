/**
 * @fileoverview Unit tests for exp connection settings resolution.
 * @module sites/arolariu.ro/src/lib/config/exp/settings.test
 */

import {describe, expect, it} from "vitest";

import {AZURE_EXP_URL, LOCAL_EXP_URL, resolveExpSettings} from "./settings";

describe("resolveExpSettings", () => {
  it("uses the Azure exp service, managed-identity auth, and the long cloud budgets when INFRA is azure", () => {
    const settings = resolveExpSettings({INFRA: "azure", SITE_ENV: "PRODUCTION"});

    expect(settings).toEqual({
      baseUrl: AZURE_EXP_URL,
      isCloud: true,
      useAzureAuth: true,
      label: "PRODUCTION",
      configFetchTimeoutMs: 10_000,
      runtimeFetchTimeoutMs: 30_000,
      runtimeMaxAttempts: 3,
      authTimeoutMs: 30_000,
    });
  });

  it("uses the Docker-internal exp, no auth, and the short single-attempt budgets locally", () => {
    const settings = resolveExpSettings({});

    expect(settings).toEqual({
      baseUrl: LOCAL_EXP_URL,
      isCloud: false,
      useAzureAuth: false,
      label: "DEVELOPMENT",
      configFetchTimeoutMs: 2000,
      runtimeFetchTimeoutMs: 2000,
      runtimeMaxAttempts: 1,
      authTimeoutMs: 30_000,
    });
  });

  it("treats a managed-identity client id as cloud unless INFRA is local", () => {
    expect(resolveExpSettings({AZURE_CLIENT_ID: "client"}).isCloud).toBe(true);
    expect(resolveExpSettings({AZURE_CLIENT_ID: "client", INFRA: "local"})).toMatchObject({
      isCloud: false,
      baseUrl: LOCAL_EXP_URL,
      useAzureAuth: false,
    });
  });

  it("treats Azure App Service as cloud even when INFRA says local", () => {
    expect(resolveExpSettings({WEBSITE_INSTANCE_ID: "instance", INFRA: "local"}).isCloud).toBe(true);
  });

  it("normalizes INFRA before comparing it", () => {
    expect(resolveExpSettings({INFRA: " Azure "}).isCloud).toBe(true);
    expect(resolveExpSettings({INFRA: " LOCAL ", AZURE_CLIENT_ID: "client"}).isCloud).toBe(false);
  });

  it("lets EXP_PROXY_URL override the endpoint and skips Azure auth for a non-Azure origin", () => {
    const settings = resolveExpSettings({INFRA: "azure", EXP_PROXY_URL: "  http://localhost:5002  "});

    expect(settings.baseUrl).toBe("http://localhost:5002");
    expect(settings.isCloud).toBe(true);
    expect(settings.useAzureAuth).toBe(false);
  });

  it("keeps an unparseable EXP_PROXY_URL for the caller to reject, without Azure auth", () => {
    const settings = resolveExpSettings({EXP_PROXY_URL: "not a url"});

    expect(settings.baseUrl).toBe("not a url");
    expect(settings.useAzureAuth).toBe(false);
  });

  it("uses Azure auth when EXP_PROXY_URL names the Azure exp origin explicitly", () => {
    expect(resolveExpSettings({EXP_PROXY_URL: `${AZURE_EXP_URL}/`}).useAzureAuth).toBe(true);
  });

  it.each([
    ["PRODUCTION", "PRODUCTION"],
    [" production ", "PRODUCTION"],
    ["DEVELOPMENT", "DEVELOPMENT"],
    ["STAGING", "DEVELOPMENT"],
    ["", "DEVELOPMENT"],
    [undefined, "DEVELOPMENT"],
  ])("derives the label from SITE_ENV %j as %s", (siteEnv, label) => {
    expect(resolveExpSettings({SITE_ENV: siteEnv}).label).toBe(label);
  });

  it("reads only the environment it is given", () => {
    const before = process.env["INFRA"];
    process.env["INFRA"] = "azure";
    try {
      expect(resolveExpSettings({}).isCloud).toBe(false);
    } finally {
      if (before === undefined) delete process.env["INFRA"];
      else process.env["INFRA"] = before;
    }
  });
});

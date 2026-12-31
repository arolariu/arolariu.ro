import {existsSync, readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

import type {Config} from "@docusaurus/types";
import {afterEach, describe, expect, it, vi} from "vitest";

async function siteMode() {
  expect(existsSync(fileURLToPath(new URL("./siteMode.ts", import.meta.url)))).toBe(true);
  return import("./siteMode.ts");
}

function pluginIds(config: Config): readonly string[] {
  return (config.plugins ?? []).flatMap((plugin) => {
    if (!Array.isArray(plugin)) return [];
    const options: unknown = plugin[1];
    return typeof options === "object" && options !== null && "id" in options && typeof options.id === "string" ? [options.id] : [];
  });
}

function pluginOptions(config: Config, id: string): unknown {
  return (config.plugins ?? [])
    .map((plugin): unknown => (Array.isArray(plugin) ? plugin[1] : undefined))
    .find((options) => typeof options === "object" && options !== null && "id" in options && options.id === id);
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("documentation site mode", () => {
  it("exposes docs unit tests to Nx without assembling generated references", () => {
    const project: unknown = JSON.parse(readFileSync(new URL("../../project.json", import.meta.url), "utf8"));

    expect(project).toMatchObject({
      targets: {
        test: {
          executor: "nx:run-commands",
          options: {command: "npm run test:unit", cwd: "sites/docs.arolariu.ro"},
          configurations: {unit: {command: "npm run test:unit"}},
        },
      },
    });
    expect(project).not.toHaveProperty("targets.test.dependsOn");
  });

  it("keeps site-only output out of the full-site Nx build cache", () => {
    const project: unknown = JSON.parse(readFileSync(new URL("../../project.json", import.meta.url), "utf8"));

    expect(project).toMatchObject({
      targets: {build: {inputs: expect.arrayContaining(["production", {env: "AROLARIU_DOCS_SITE_ONLY"}])}},
    });
  });

  it.each([
    [undefined, "full"],
    ["0", "full"],
    ["1", "site-only"],
  ] as const)("resolves the explicit switch %s to %s", async (input, expected) => {
    const {readDocsSiteMode} = await siteMode();
    expect(readDocsSiteMode(input)).toBe(expected);
  });

  it.each(["", "true", "yes", "2"])("rejects an invalid explicit switch %s", async (input) => {
    const {readDocsSiteMode} = await siteMode();
    expect(() => readDocsSiteMode(input)).toThrow(/AROLARIU_DOCS_SITE_ONLY/);
  });

  it.each([
    ["/internals/dotnet", false],
    ["/internals/dotnet/Core/", false],
    ["/reference/typescript/", false],
    ["/reference/typescript?search=component", false],
    ["/internals/experimental/config", false],
    ["/internals/dotnet-extra", true],
    ["/reference/typescript-extra", true],
    ["/monorepo/frontend/", true],
    ["https://api.arolariu.ro/index.html", true],
  ])("scopes the site-only destination %s", async (href, expected) => {
    const {includesDocumentationPath} = await siteMode();
    expect(includesDocumentationPath(String(href), "site-only")).toBe(expected);
    expect(includesDocumentationPath(String(href), "full")).toBe(true);
  });

  it("omits generated reference plugins and navigation only in explicit site-only mode", async () => {
    vi.stubEnv("AROLARIU_DOCS_SITE_ONLY", "1");
    const {default: config} = await import("../../docusaurus.config.ts");
    expect(pluginIds(config)).toEqual(["monorepo"]);
    expect(config.customFields).toMatchObject({docsSiteOnly: true});
    expect(config.themeConfig).toMatchObject({
      navbar: {items: expect.not.arrayContaining([expect.objectContaining({to: "/internals/dotnet"})])},
    });
  });

  it("preserves all normal reference plugins by default", async () => {
    vi.stubEnv("AROLARIU_DOCS_SITE_ONLY", undefined);
    const {default: config} = await import("../../docusaurus.config.ts");
    expect(pluginIds(config)).toEqual(["monorepo", "dotnet-internals", "ts-reference", "python-internals"]);
    expect(config.customFields).toMatchObject({docsSiteOnly: false});
  });

  it("publishes reference pages for underscore-prefixed modules, which Docusaurus excludes by default", async () => {
    vi.stubEnv("AROLARIU_DOCS_SITE_ONLY", undefined);
    const {default: config} = await import("../../docusaurus.config.ts");
    expect(pluginOptions(config, "ts-reference")).toMatchObject({exclude: []});
  });
});

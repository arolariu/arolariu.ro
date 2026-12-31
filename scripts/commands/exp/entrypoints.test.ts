// @vitest-environment node
/**
 * @fileoverview Contract tests for the website entry points that receive exp-owned build values.
 * @module scripts/commands/exp/entrypoints.test
 *
 * @remarks
 * Local entry points run through the `exp run` launcher. Container builds never do: the image does not
 * contain `scripts/`, so they receive the same values as build arguments and run the raw build script.
 */

import {readFile} from "node:fs/promises";

import {describe, expect, it} from "vitest";

const repositoryFile = (path: string): Promise<string> => readFile(new URL(`../../../${path}`, import.meta.url), "utf8");

const websitePackage = async (): Promise<Record<string, string>> => {
  const manifest: unknown = JSON.parse(await repositoryFile("sites/arolariu.ro/package.json"));
  const scripts = typeof manifest === "object" && manifest !== null && "scripts" in manifest ? manifest.scripts : {};
  return scripts as Record<string, string>;
};

describe("website entry points", () => {
  it("dev_and_build_run_through_the_exp_launcher", async () => {
    // Arrange
    const scripts = await websitePackage();

    // Assert
    expect(scripts["dev"]).toContain("scripts/cli.ts exp run");
    expect(scripts["build"]).toContain("scripts/cli.ts exp run");
    expect(scripts["build"]).toContain("npm run build:next");
  });

  it("build_next_is_the_launcher_free_build", async () => {
    // Arrange
    const scripts = await websitePackage();

    // Assert
    expect(scripts["build:next"]).toBe("npm run build:before && next build && npm run build:after");
  });

  it("playwright_dev_server_runs_through_the_exp_launcher", async () => {
    // Act
    const config = await repositoryFile("sites/arolariu.ro/tests/config/index.ts");

    // Assert
    expect(config).toContain("scripts/cli.ts exp run -- npx next dev --experimental-https");
  });

  it.each(["infra/containers/Dockerfile.frontend", "sites/arolariu.ro/Dockerfile"])(
    "%s_builds_without_the_launcher_or_a_build_secret",
    async (dockerfile) => {
      // Act
      const source = await repositoryFile(dockerfile);

      // Assert
      expect(source).toContain("npm run build:next");
      expect(source).not.toContain("website_env");
      expect(source).not.toContain("exp run");
    },
  );

  it("selfhost_frontend_compose_takes_build_values_from_the_environment_and_has_no_secret", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Frontend/docker-compose.yml");

    // Assert
    expect(compose).toContain("SITE_ENV: ${SITE_ENV:-}");
    expect(compose).toContain("SITE_URL: ${SITE_URL:-}");
    expect(compose).toContain("SITE_NAME: ${SITE_NAME:-}");
    expect(compose).toContain("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: ${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}");
    expect(compose).not.toContain("website_env");
    expect(compose).not.toContain("secrets:");
  });
});

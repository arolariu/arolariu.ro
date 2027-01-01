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

  it("every_script_that_starts_next_or_storybook_runs_through_the_exp_launcher", async () => {
    // Arrange
    const scripts = await websitePackage();
    // `build:next` is the launcher-free build the container recipe and `build` call; `start:debug` runs the standalone
    // server, which reads its runtime configuration from exp at startup and has no build inputs.
    const launcherFree = new Set(["build:next", "start:debug"]);
    const startsNextOrStorybook = /\b(next (dev|build|start)|storybook (dev|build))\b/u;

    // Act
    const unwrapped = Object.entries(scripts)
      .filter(([name, command]) => startsNextOrStorybook.test(command) && !launcherFree.has(name))
      .filter(([, command]) => !command.includes("scripts/cli.ts exp run"))
      .map(([name]) => name);

    // Assert
    expect(Object.keys(scripts).filter((name) => startsNextOrStorybook.test(scripts[name] ?? ""))).not.toEqual([]);
    expect(unwrapped).toEqual([]);
  });

  it.each(["build", "test"])("the_nx_website_%s_target_is_not_cached_because_exp_values_are_not_an_input", async (name) => {
    // Act: `test` runs the Storybook build under the launcher, so a replayed pass could hide a changed Site URL or Clerk key.
    const project: unknown = JSON.parse(await repositoryFile("sites/arolariu.ro/project.json"));
    const targets = typeof project === "object" && project !== null && "targets" in project ? project.targets : {};
    const target = (targets as Record<string, {cache?: boolean}>)[name];

    // Assert
    expect(target?.cache).toBe(false);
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

  it("selfhost_frontend_compose_runtime_gets_private_values_only_from_exp", async () => {
    // Act
    const compose = await repositoryFile("infra/Local/Frontend/docker-compose.yml");
    const runtime = compose.slice(compose.indexOf("    environment:"), compose.indexOf("    ports:"));

    // Assert
    expect(runtime).toContain("EXP_PROXY_URL: http://exp:8080");
    expect(runtime).not.toContain("CLERK");
    expect(compose).not.toMatch(/(?:pk|sk)_test_/u);
  });
});

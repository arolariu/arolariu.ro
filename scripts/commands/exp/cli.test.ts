// @vitest-environment node
/**
 * @fileoverview Tests for the effect/cli `exp` command group.
 * @module scripts/commands/exp/cli.test
 *
 * @remarks
 * Each case runs a real `runCli` invocation on the in-memory harness with scripted exp responses.
 */

import {Effect} from "effect";
import {describe, expect, it} from "vitest";

import {makeRootCommand, runCli} from "../../cli.ts";
import {exitCodeFor, type CommandExitCode} from "../../platform/exit.ts";
import {ProcessExited} from "../../platform/Process.ts";
import {makeTestLayer, type ScriptedProcess, type TestHarness} from "../../platform/testing.ts";
import {makeExpCommand} from "./cli.ts";

const publicConfig: Readonly<Record<string, string>> = {
  "Site:Environment": "DEVELOPMENT",
  "Site:Name": "dev.arolariu.ro",
  "Site:Url": "https://localhost:3000",
  "Auth:Clerk:PublishableKey": "pk_test_exp",
};
const githubEnv = [
  "SITE_ENV=DEVELOPMENT",
  "SITE_NAME=dev.arolariu.ro",
  "SITE_URL=https://localhost:3000",
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_exp",
  "",
].join("\n");

interface ExpRun {
  readonly code: CommandExitCode;
  readonly stdout: string;
  readonly stderr: string;
  readonly harness: TestHarness;
}

/**
 * Runs `exp` against `argv` on a fresh harness with a scripted local exp.
 *
 * @param argv - Arguments after the program name.
 * @param options - Extra variables, the scripted exp response, and the scripted child.
 * @returns The exit code, the written streams, and the harness.
 */
async function run(
  argv: readonly string[],
  options: {
    readonly variables?: Readonly<Record<string, string>>;
    readonly config?: Readonly<Record<string, string>>;
    readonly child?: ScriptedProcess["respond"];
  } = {},
): Promise<ExpRun> {
  const harness = makeTestLayer({
    environment: {variables: {EXP_PROXY_URL: "http://localhost:5002", COMMIT_SHA: "abc123", ...options.variables}},
    http: [
      {
        match: (request) => request.url.includes("/api/v1/build-time?for=website"),
        respond: {status: 200, body: JSON.stringify({config: options.config ?? publicConfig})},
      },
    ],
    processes: [{match: (request) => request.command === "next", respond: options.child ?? {stdout: "", stderr: "", durationMs: 1}}],
  });
  const exit = await Effect.runPromiseExit(runCli(argv, makeRootCommand([makeExpCommand()])).pipe(Effect.provide(harness.layer)));
  const text = (stream: string): string =>
    harness
      .output()
      .filter((record) => record.stream === stream)
      .map((record) => record.text)
      .join("");
  return {code: exitCodeFor(exit, undefined), stdout: text("stdout"), stderr: text("stderr"), harness};
}

const requestedUrls = (result: ExpRun): readonly string[] => result.harness.httpCalls().map((request) => request.url);

describe("exp env", () => {
  it("prints_the_github_env_assignments_to_stdout_and_exits_0", async () => {
    const result = await run(["exp", "env", "--format", "github-env"]);

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(githubEnv);
  });

  it("defaults_to_json_output", async () => {
    const result = await run(["exp", "env"]);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      SITE_ENV: "DEVELOPMENT",
      SITE_NAME: "dev.arolariu.ro",
      SITE_URL: "https://localhost:3000",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
    });
  });

  it("derives_the_label_from_SITE_ENV_when_no_label_is_given", async () => {
    const result = await run(["exp", "env", "--format", "github-env"], {
      variables: {SITE_ENV: "PRODUCTION"},
      config: {...publicConfig, "Site:Environment": "Production"},
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("SITE_ENV=PRODUCTION\n");
    expect(requestedUrls(result)).toEqual(["http://localhost:5002/api/v1/build-time?for=website&label=PRODUCTION"]);
  });

  it("rejects_an_unknown_SITE_ENV_as_a_usage_failure_without_calling_exp", async () => {
    const result = await run(["exp", "env"], {variables: {SITE_ENV: "staging"}});

    expect(result.code).toBe(2);
    expect(result.stderr).toContain("SITE_ENV must be DEVELOPMENT or PRODUCTION");
    expect(requestedUrls(result)).toEqual([]);
  });

  it("lets_an_explicit_label_override_SITE_ENV", async () => {
    const result = await run(["exp", "env", "--label", "development"], {variables: {SITE_ENV: "PRODUCTION"}});

    expect(requestedUrls(result)).toEqual(["http://localhost:5002/api/v1/build-time?for=website&label=DEVELOPMENT"]);
  });

  it("rejects_an_unknown_label_as_a_usage_failure_without_calling_exp", async () => {
    const result = await run(["exp", "env", "--label", "staging"]);

    expect(result.code).toBe(2);
    expect(result.stderr).toContain("--label must be DEVELOPMENT or PRODUCTION.");
    expect(requestedUrls(result)).toEqual([]);
  });

  it("fails_naming_the_missing_key_and_writes_nothing_to_stdout", async () => {
    const {"Site:Name": _omitted, ...incomplete} = publicConfig;

    const result = await run(["exp", "env", "--format", "github-env"], {config: incomplete});

    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Site:Name");
  });
});

describe("exp run", () => {
  it("runs_the_command_with_the_build_environment_and_exits_0", async () => {
    const result = await run(["exp", "run", "--label", "DEVELOPMENT", "--", "next", "dev"]);

    expect(result.code).toBe(0);
    const [call] = result.harness.processCalls().filter((entry) => entry.request.command === "next");
    expect(call?.request).toEqual({command: "next", args: ["dev"]});
    expect(call?.options.env).toMatchObject({
      SITE_ENV: "DEVELOPMENT",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
      COMMIT_SHA: "abc123",
    });
  });

  it("fails_with_exit_1_naming_the_child_exit_code", async () => {
    const child = new ProcessExited({
      command: "next dev",
      stdout: "",
      stderr: "",
      durationMs: 1,
      message: "next exited with code 3",
      exitCode: 3,
    });

    const result = await run(["exp", "run", "--", "next", "dev"], {child});

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("next exited with code 3");
  });

  it("requires_a_command_after_the_separator", async () => {
    const result = await run(["exp", "run"]);

    expect(result.code).toBe(2);
    expect(result.harness.processCalls()).toEqual([]);
  });
});

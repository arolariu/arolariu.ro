// @vitest-environment node
/**
 * @fileoverview Tests for running a command with the exp-supplied public build environment.
 * @module scripts/commands/exp/run.test
 */

import {Duration, Effect, Fiber} from "effect";
import {TestClock} from "effect/testing";
import {describe, expect} from "vitest";

import {ProcessExited} from "../../platform/Process.ts";
import {effectTest, makeTestLayer, type ScriptedProcess} from "../../platform/testing.ts";
import {runWithBuildEnvironment} from "./run.ts";

const FIXED_NOW = Date.parse("2025-01-01T00:00:00.000Z");
const publicConfig = {
  "Site:Environment": "DEVELOPMENT",
  "Site:Name": "dev.arolariu.ro",
  "Site:Url": "https://localhost:3000",
  "Auth:Clerk:PublishableKey": "pk_test_exp",
  "Auth:Clerk:SecretKey": "sk_test_must_not_leak",
};
const isNext = (request: {readonly command: string}): boolean => request.command === "next";
const succeeded: ScriptedProcess["respond"] = {stdout: "", stderr: "", durationMs: 1};

/**
 * Builds a harness with a local exp and one scripted child command.
 *
 * @param respond - The child outcome.
 * @param exp - The scripted exp status and body.
 * @returns The harness.
 */
function launcherHarness(respond: ScriptedProcess["respond"], exp: {readonly status: number; readonly body: string}) {
  return makeTestLayer({
    environment: {variables: {EXP_PROXY_URL: "http://localhost:5002", COMMIT_SHA: "abc123"}},
    http: [{match: (request) => request.url.includes("/api/v1/build-time?for=website"), respond: exp}],
    processes: [{match: isNext, respond}],
  });
}

describe("runWithBuildEnvironment", () => {
  {
    const harness = launcherHarness(succeeded, {status: 200, body: JSON.stringify({config: publicConfig})});
    effectTest(
      "passes_environment_to_child_and_inherits_its_output",
      () =>
        Effect.gen(function* () {
          // Arrange
          yield* TestClock.setTime(FIXED_NOW);

          // Act
          yield* runWithBuildEnvironment("DEVELOPMENT", ["next", "dev", "--port", "3000"]);

          // Assert
          expect(harness.processCalls()).toEqual([
            {
              request: {command: "next", args: ["dev", "--port", "3000"]},
              options: {
                output: "inherit",
                env: {
                  SITE_ENV: "DEVELOPMENT",
                  SITE_NAME: "dev.arolariu.ro",
                  SITE_URL: "https://localhost:3000",
                  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
                  COMMIT_SHA: "abc123",
                  TIMESTAMP: "2025-01-01T00:00:00.000Z",
                },
              },
            },
          ]);
          expect(JSON.stringify(harness.processCalls())).not.toContain("must_not_leak");
        }),
      harness.layer,
    );
  }

  {
    const harness = makeTestLayer({
      environment: {
        variables: {
          EXP_PROXY_URL: "http://localhost:5002",
          COMMIT_SHA: "abc123",
          SITE_NAME: "parent.example",
          NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_parent",
          TIMESTAMP: "parent-timestamp",
        },
      },
      http: [
        {
          match: (request) => request.url.includes("/api/v1/build-time?for=website"),
          respond: {status: 200, body: JSON.stringify({config: publicConfig})},
        },
      ],
      processes: [{match: isNext, respond: succeeded}],
    });
    effectTest(
      "supplies_exp_values_for_variables_the_parent_environment_already_defines",
      () =>
        Effect.gen(function* () {
          // Arrange
          yield* TestClock.setTime(FIXED_NOW);

          // Act
          yield* runWithBuildEnvironment("DEVELOPMENT", ["next", "build"]);

          // Assert
          expect(harness.processCalls()[0]?.options.env).toMatchObject({
            SITE_NAME: "dev.arolariu.ro",
            NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_exp",
            TIMESTAMP: "2025-01-01T00:00:00.000Z",
          });
        }),
      harness.layer,
    );
  }

  {
    const failure = new ProcessExited({
      command: "next dev",
      stdout: "",
      stderr: "",
      durationMs: 1,
      message: "next exited with code 3",
      exitCode: 3,
    });
    const harness = launcherHarness(failure, {status: 200, body: JSON.stringify({config: publicConfig})});
    effectTest(
      "propagates_the_child_failure_with_its_exit_code",
      () =>
        Effect.gen(function* () {
          // Act
          const error = yield* Effect.flip(runWithBuildEnvironment("DEVELOPMENT", ["next", "dev"]));

          // Assert
          expect(error).toBe(failure);
        }),
      harness.layer,
    );
  }

  {
    const harness = launcherHarness(succeeded, {status: 503, body: "down"});
    effectTest(
      "never_starts_the_child_when_exp_cannot_supply_the_build_environment",
      () =>
        Effect.gen(function* () {
          // Act: a 503 is transient, so the launcher asks twice more before it gives up.
          const fiber = yield* Effect.forkChild(Effect.flip(runWithBuildEnvironment("DEVELOPMENT", ["next", "dev"])));
          yield* TestClock.adjust(Duration.seconds(30));
          const error = yield* Fiber.join(fiber);

          // Assert
          expect(error).toMatchObject({_tag: "ExpUnavailable", status: 503});
          expect(harness.httpCalls()).toHaveLength(3);
          expect(harness.processCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }
});

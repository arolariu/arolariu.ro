// @vitest-environment node
/**
 * @fileoverview Tests for the build metadata resolved by the exp launcher.
 * @module scripts/commands/exp/metadata.test
 */

import {Effect} from "effect";
import {TestClock} from "effect/testing";
import {describe, expect} from "vitest";

import {ProcessExited} from "../../platform/Process.ts";
import {effectTest, makeTestLayer} from "../../platform/testing.ts";
import {resolveBuildMetadata} from "./metadata.ts";

const FIXED_NOW = Date.parse("2025-01-01T00:00:00.000Z");
const isGitHead = (request: {readonly command: string; readonly args: readonly string[]}): boolean =>
  request.command === "git" && request.args.join(" ") === "rev-parse HEAD";

describe("resolveBuildMetadata", () => {
  {
    const harness = makeTestLayer({processes: [{match: isGitHead, respond: {stdout: "0123456789abcdef\n", stderr: "", durationMs: 1}}]});
    effectTest(
      "uses_git_sha_and_utc_iso_timestamp",
      () =>
        Effect.gen(function* () {
          // Arrange
          yield* TestClock.setTime(FIXED_NOW);

          // Act
          const metadata = yield* resolveBuildMetadata;

          // Assert
          expect(metadata).toEqual({COMMIT_SHA: "0123456789abcdef", TIMESTAMP: "2025-01-01T00:00:00.000Z"});
        }),
      harness.layer,
    );
  }

  {
    const harness = makeTestLayer({environment: {variables: {COMMIT_SHA: "explicitsha", GITHUB_SHA: "ci-sha"}}});
    effectTest(
      "prefers_an_explicit_COMMIT_SHA_and_never_runs_git",
      () =>
        Effect.gen(function* () {
          // Act
          const metadata = yield* resolveBuildMetadata;

          // Assert
          expect(metadata.COMMIT_SHA).toBe("explicitsha");
          expect(harness.processCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    const harness = makeTestLayer({environment: {variables: {GITHUB_SHA: "ci-sha"}}});
    effectTest(
      "falls_back_to_GITHUB_SHA_before_git",
      () =>
        Effect.gen(function* () {
          // Act
          const metadata = yield* resolveBuildMetadata;

          // Assert
          expect(metadata.COMMIT_SHA).toBe("ci-sha");
          expect(harness.processCalls()).toEqual([]);
        }),
      harness.layer,
    );
  }

  {
    const failure = new ProcessExited({
      command: "git rev-parse HEAD",
      stdout: "",
      stderr: "fatal: not a git repository",
      durationMs: 1,
      message: "git exited with code 128",
      exitCode: 128,
    });
    const harness = makeTestLayer({processes: [{match: isGitHead, respond: failure}]});
    effectTest(
      "reports_N_A_when_git_is_unavailable",
      () =>
        Effect.gen(function* () {
          // Act
          const metadata = yield* resolveBuildMetadata;

          // Assert
          expect(metadata.COMMIT_SHA).toBe("N/A");
        }),
      harness.layer,
    );
  }
});

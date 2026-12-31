/**
 * @fileoverview Build metadata the exp launcher passes to a website build.
 * @module scripts/commands/exp/metadata
 *
 * @remarks
 * `COMMIT_SHA` and `TIMESTAMP` describe the build, not configuration, so they never come from exp.
 * The commit is the explicit `COMMIT_SHA`, else CI's `GITHUB_SHA`, else `git rev-parse HEAD`, else
 * `N/A`; the timestamp is the current instant in ISO 8601 UTC.
 */

import {DateTime, Duration, Effect} from "effect";

import {Environment} from "../../platform/Environment.ts";
import {Process} from "../../platform/Process.ts";

/** Metadata the website build embeds next to the public configuration values. */
export type BuildMetadata = Readonly<{COMMIT_SHA: string; TIMESTAMP: string}>;

/** Commit reported when no source can name one. */
const UNKNOWN_COMMIT = "N/A";

/** Upper bound of the `git rev-parse HEAD` probe. */
const GIT_TIMEOUT = Duration.seconds(10);

/**
 * Returns the first value that is not blank.
 *
 * @param candidates - Possible values, in order of precedence.
 * @returns The trimmed value, or `undefined` when every candidate is blank.
 */
function firstNonBlank(...candidates: readonly (string | undefined)[]): string | undefined {
  return candidates.map((candidate) => candidate?.trim() ?? "").find((candidate) => candidate !== "");
}

/**
 * Resolves the build metadata for the invocation.
 *
 * @returns The commit SHA and the ISO 8601 UTC timestamp. It never fails: an unreadable git
 * history reports the commit as `N/A`.
 */
export const resolveBuildMetadata: Effect.Effect<BuildMetadata, never, Environment | Process> = Effect.gen(function* () {
  const environment = yield* Environment;
  const process = yield* Process;
  const timestamp = DateTime.formatIso(yield* DateTime.now);
  const declared = firstNonBlank(environment.variables["COMMIT_SHA"], environment.variables["GITHUB_SHA"]);
  if (declared !== undefined) {
    return {COMMIT_SHA: declared, TIMESTAMP: timestamp};
  }
  const head = yield* process.run({command: "git", args: ["rev-parse", "HEAD"]}, {timeout: GIT_TIMEOUT}).pipe(
    Effect.map((result) => firstNonBlank(result.stdout)),
    Effect.orElseSucceed(() => undefined),
  );
  return {COMMIT_SHA: head ?? UNKNOWN_COMMIT, TIMESTAMP: timestamp};
});

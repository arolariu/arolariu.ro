/**
 * @fileoverview Runs a command with the public website build environment supplied by exp.
 * @module scripts/commands/exp/run
 *
 * @remarks
 * The launcher fetches the public build values from exp and passes them, with the build metadata,
 * to the child process through its environment only; nothing is written to disk. The child never
 * starts when exp cannot supply a complete environment.
 */

import {Effect} from "effect";
import type {HttpClient} from "effect/http";

import type {Environment} from "../../platform/Environment.ts";
import type {Sink} from "../../platform/Output.ts";
import {Process, type ProcessError} from "../../platform/Process.ts";
import {fetchWebsiteBuildEnvironmentWithRetry, type ExpLabel} from "./env.ts";
import type {ExpBuildConfigurationInvalid, ExpUnavailable} from "./errors.ts";
import {resolveBuildMetadata} from "./metadata.ts";

/**
 * Runs a command with the exp-supplied public build environment and the build metadata.
 *
 * @param label - The App Configuration label to read the environment from.
 * @param command - The executable followed by its arguments.
 * @returns An effect that completes when the child exits with code `0`. It fails with the exp
 * failures of {@link fetchWebsiteBuildEnvironmentWithRetry} before any child starts, or with the child's
 * {@link ProcessError} (for example `ProcessExited` carrying its exit code).
 */
export function runWithBuildEnvironment(
  label: ExpLabel,
  command: readonly [string, ...string[]],
): Effect.Effect<void, ExpUnavailable | ExpBuildConfigurationInvalid | ProcessError, Environment | HttpClient.HttpClient | Process | Sink> {
  return Effect.gen(function* () {
    const buildEnvironment = yield* fetchWebsiteBuildEnvironmentWithRetry(label);
    const metadata = yield* resolveBuildMetadata;
    const process = yield* Process;
    const [executable, ...args] = command;
    yield* process.run({command: executable, args}, {env: {...buildEnvironment, ...metadata}, output: "inherit"});
  });
}

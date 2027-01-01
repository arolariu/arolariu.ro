/**
 * @fileoverview effect/cli `exp` command group: the launcher that supplies exp-owned build values.
 * @module scripts/commands/exp/cli
 *
 * @remarks
 * `exp env` prints the public website build environment as `json`, `github-env`, or `build-args`
 * to stdout and nothing else, so its output can be appended to `$GITHUB_ENV`. `exp run -- <command…>`
 * runs a command with that environment plus build metadata. Both read exp's build-time document for
 * `--label` (default: `PRODUCTION` when `SITE_ENV` says so, otherwise `DEVELOPMENT`); the exp base
 * URL comes from `EXP_PROXY_URL`. A non-zero child exit fails with `ReportedFailure{exitCode: 1}`
 * naming the child's exit code.
 */

import {Effect, Option} from "effect";
import {Argument, Command, Flag} from "effect/cli";

import type {CliSubcommand} from "../../cli.ts";
import {Environment} from "../../platform/Environment.ts";
import {reportUsageFailure, type ReportedFailure} from "../../platform/exit.ts";
import {Sink, type Presenter} from "../../platform/Output.ts";
import {reportChildExit} from "../containers/output.ts";
import {withCommandOutput} from "../flags.ts";
import {defaultExpLabel, fetchWebsiteBuildEnvironmentWithRetry, formatBuildEnvironment, parseExpLabel, type ExpLabel} from "./env.ts";
import {runWithBuildEnvironment} from "./run.ts";

/** Every output format accepted by `exp env --format`. */
const buildEnvironmentFormats = ["json", "github-env", "build-args"] as const;

/** The `--label` option shared by `exp env` and `exp run`. */
const labelFlag = Flag.String("label").pipe(
  Flag.optional,
  Flag.withDescription(
    "App Configuration label: DEVELOPMENT or PRODUCTION (default: the label SITE_ENV names, DEVELOPMENT when it is unset).",
  ),
);

/**
 * Resolves the label of an invocation.
 *
 * @param requested - The `--label` value, when given.
 * @returns The label; fails with a usage failure (exit `2`) when the value is not a label.
 */
function resolveLabel(requested: Option.Option<string>): Effect.Effect<ExpLabel, ReportedFailure, Environment | Presenter> {
  return Effect.gen(function* () {
    if (Option.isNone(requested)) {
      const derived = defaultExpLabel((yield* Environment).variables);
      return derived ?? (yield* reportUsageFailure("SITE_ENV must be DEVELOPMENT or PRODUCTION, or unset; pass --label to choose one."));
    }
    const label = parseExpLabel(requested.value);
    if (label === undefined) {
      return yield* reportUsageFailure("--label must be DEVELOPMENT or PRODUCTION.");
    }
    return label;
  });
}

/**
 * Builds the `exp` command group.
 *
 * @returns The `exp` group with its `env` and `run` subcommands.
 */
export function makeExpCommand(): CliSubcommand {
  const env = Command.make(
    "env",
    {
      label: labelFlag,
      format: Flag.Literals("format", buildEnvironmentFormats).pipe(
        Flag.withDefault("json"),
        Flag.withDescription("Output format: json, github-env (NAME=value lines), or build-args (--build-arg NAME=value lines)."),
      ),
    },
    ({label, format}) =>
      Effect.gen(function* () {
        const environment = yield* fetchWebsiteBuildEnvironmentWithRetry(yield* resolveLabel(label));
        const sink = yield* Sink;
        yield* sink.write({stream: "stdout", text: formatBuildEnvironment(environment, format)});
      }).pipe(withCommandOutput("exp")),
  ).pipe(Command.withDescription("Prints the public website build environment supplied by exp."));

  const run = Command.make(
    "run",
    {
      label: labelFlag,
      command: Argument.String("command").pipe(
        Argument.withDescription("Command to run after --, for example: exp run -- next dev."),
        Argument.variadic(),
      ),
    },
    ({label, command}) =>
      Effect.gen(function* () {
        const [executable, ...args] = command;
        if (executable === undefined) {
          return yield* reportUsageFailure("exp run requires a command after --, for example: exp run -- next dev.");
        }
        yield* runWithBuildEnvironment(yield* resolveLabel(label), [executable, ...args]);
      }).pipe(Effect.catchTag("ProcessExited", reportChildExit), withCommandOutput("exp")),
  ).pipe(Command.withDescription("Runs a command with the public website build environment supplied by exp."));

  return Command.make("exp").pipe(
    Command.withDescription("Supplies exp-owned build values to local builds, containers, and CI."),
    Command.withSubcommands([env, run]),
  );
}

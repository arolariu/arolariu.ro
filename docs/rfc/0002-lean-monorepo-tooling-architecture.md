# RFC 0002: Lean Monorepo Tooling Architecture

- **Status**: Implemented
- **Date**: 2026-09-01
- **Revision**: 3, Effect Command Platform (2026-10-05)
- **Authors**: Alexandru-Razvan Olariu, GitHub Copilot
- **Related Components**: `scripts/`, `package.json`, `.arolariu/tooling.local.json`
- **Supersedes**: Revision 2 of this RFC (Declarative Monorepo Command Runtime), which superseded revision 1 of 2026-08-31
- **Last Updated**: 2026-12-30

## Summary

Every root tooling command is an [Effect](https://effect.website/) program behind one command line, `scripts/cli.ts`. A command asks for
typed services: environment, output, child processes, files, HTTP, prompts and repository facts. One layer connects those services to
Node.js, and another keeps them in memory for tests.

Commands contain only the rules of this repository, such as what setup may change or what doctor checks. Parsing, output, cancellation,
cleanup and exit codes are shared. Formatting and linting are the exception: they keep an older implementation on worker threads.

This RFC records the decisions. The [scripts guide](https://github.com/arolariu/arolariu.ro/blob/main/scripts/README.md) explains how to use
and change the commands.

## Context

The root scripts prepare a developer's machine, diagnose it, generate files, start local environments and run end-to-end tests. They run on
Windows, macOS, Linux and in CI. They install software, handle secrets and start long-running processes, so consent, cancellation, errors
and output must behave the same everywhere.

Revision 1 moved the scripts to shared parsing, process and logging helpers, and revision 2 added a runtime library that this repository
wrote and maintained itself. Effect provides the same mechanics as a maintained library, so revision 3 adopted it and deleted that code.

### Goals

- A command declares only its flags, its program and its result.
- There is one entrypoint and one mapping to exit codes.
- Expected failures are part of a program's type.
- The compiler stops a read-only command from writing.
- Every command can be tested in memory, without mocking repository modules.
- The npm script names stay the same.

### Non-goals

- Changing how format and lint behave.
- One abstraction for child processes and worker threads.
- Turning pure helper functions into services.

## Decision

### One command line

`scripts/cli.ts` is the only entrypoint for commands. It builds the `arolariu` root command with `effect/cli`, which parses arguments and
provides help, the version and shell completions. The npm scripts are aliases for its commands. Builds, tests and standalone development
servers call Nx instead.

- A command family lives in `scripts/commands/<family>/cli.ts` and exports a factory. The type `CliSubcommand` limits what its handler may
  require, so a family that forgets to provide a service does not compile.
- `--json` and `--verbose` are global flags and work before or after the command name.
- Commands compose as programs. `status` runs doctor's program directly; commands never start each other as processes or exchange JSON.
- A group without a subcommand prints its help and succeeds.

### Division of responsibility

| Layer        | Location                                                                               | Decides                                                                       |
| ------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Command line | `cli.ts`, `commands/flags.ts`, `platform/exit.ts`, `platform/signals.ts`               | Parsing, global flags, how a failure is printed, the exit code                |
| Platform     | `platform/`, `inspection/Inspection.ts`                                                | How a program reaches the machine                                             |
| Commands     | `commands/`, `container-runtime/`, `inspection/` and three shared modules in `common/` | What to check, change and report, and whether a partial failure stops the run |

The three shared modules are `repository-paths.ts`, `requirements.ts` and `tooling-config.ts`. Pure functions, such as path handling,
parsing and plan building, stay plain functions.

### Services and layers

Every service is a `Context.Service` with the key `arolariu/scripts/<Name>`. There are three layers:

- **Base layer.** Built once: environment, files, HTTP, prompts and the output stream.
- **Command layer.** Built for each invocation, after the global flags are known: output settings, presenter, processes and inspection. No
  invocation reuses the processes or facts of another.
- **Test layer.** The same services in memory, with a clock that the test controls.

The services follow these rules:

- `Environment` is a snapshot taken at start. A program never reads `process.env`, and an override for one child process does not change the
  snapshot.
- `Sink` is the only writer of the process streams. The presenter and the logger write to it, so a test can read every line. In JSON mode it
  carries one document, and a second one is an error.
- Response bodies are read as a stream and stop at 10 MiB.
- `Prompts` never waits for input without a terminal. A question with a default returns it, and any other question fails.
- Concurrency is explicit, with `Effect.all` or `Effect.forEach`.

### Capability profiles

| Profile   | Used by                                          | May use                                                                                                              |
| --------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Read-only | Doctor, status and inspection                    | File reads, bounded `GET` requests, commands from an allowlist, and temporary folders outside the repository         |
| Mutating  | Setup, generate, docs, rates, containers and E2E | The above, plus file writes, any HTTP method, any command, and prompts, within the limits that each family documents |

A profile is a requirement type, so the compiler checks it. A test also compares `.nx` and `.arolariu` before and after real doctor runs.

### Child processes

`Process.run` takes a command and separate arguments, never a shell string. It succeeds only when the exit code is `0`. Every other outcome
is a typed failure:

| Failure              | Meaning                                        |
| -------------------- | ---------------------------------------------- |
| `ProcessExited`      | The exit code was not `0`                      |
| `ProcessSignalled`   | A signal that the command did not send         |
| `ProcessSpawnFailed` | The process did not start, or its output broke |
| `ProcessTimedOut`    | The time limit passed                          |

- A failure carries the command and the end of its output. A caller that must parse the output of a failed command can ask for all of it.
- Input and environment values never appear in a message or an echoed command.
- Output is captured, shown live while it is captured, or handed to the terminal.
- `platform/windows.ts` finds `.cmd` and `.bat` files and escapes their arguments, because Node.js does neither.

### Cancellation and cleanup

`NodeRuntime.runMain` interrupts the program on `SIGINT` and `SIGTERM`. `platform/signals.ts` only records which signal arrived.
Interruption stops requests, waits and prompts, and closes every process scope:

- **Captured child.** It runs in its own process group and is stopped at once with everything it started: `SIGTERM`, then `SIGKILL` after
  one second. Windows uses `taskkill /T /F`.
- **Child attached to the terminal.** It stays in the terminal's group, so it can ask questions and receives Ctrl+C itself. It then has 15
  seconds to stop, and a second Ctrl+C ends the wait. This gives the AppHost and Compose time for a clean shutdown.
- **`SIGTERM` sent to the command alone.** It is forwarded to the direct child, with the same time limit.

Cleanup is registered in the scope and runs in reverse order after success, failure or interruption. A failure during cleanup is added to
the original failure and never replaces it. An interrupted command does not turn the work it cancelled into failed rows or a partial
document.

### Exit codes and failures

`exitCodeFor` in `platform/exit.ts` is the only mapping to an exit code. Only `cli.ts` and the worker runner call it. A signal's code wins
over any failure that happens at the same time. An interruption without a recorded signal exits with `130` only when nothing else failed.

- An expected failure is a `Schema.TaggedError` class with a readable message. A broken assumption is a defect.
- A command that prints a negative result itself then fails with `ReportedFailure`, which only selects exit code `1` or `2`.
- With `--json`, each finished command writes one document, and a failure has the same shape in every command. The scripts guide lists the
  shapes and the exceptions.

The platform never turns a failure into a value that looks like success. Only these rules allow a partial result:

| Command        | Rule                                                            |
| -------------- | --------------------------------------------------------------- |
| Status         | A section that cannot be read is `null`. Health is never `null` |
| Doctor         | A module that breaks becomes one failed row                     |
| Setup          | A failed phase skips only the phases that need it               |
| Exchange rates | A failed year is reported and the other years are written       |
| E2E            | A failed report cleanup is added to the failure of the run      |

### Secrets

A secret is a `Redacted<string>` from the moment it is read, and is unwrapped only where it is used. Effect prints it as `<redacted>`. It
goes to a child process through the environment where the tool allows that.

Protection comes from the type, not from filtering output, so no code may put a raw secret in a log line, an echoed command or a message.
Two commands add their own measures: selfhost passes the SQL password to the container as an environment variable, and E2E prints Newman's
output only after removing tokens from it.

### Repository facts

Setup, doctor and status read facts about the repository through `Inspection`. A session collects each fact at most once and returns it as
available, unavailable or invalid, so a failed probe is data and not an exception.

Work that changes state or loads slowly runs in separate Node.js processes:

| Worker                      | Why it is separate                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `workspace.worker.ts`       | Nx rewrites its workspace database when it builds the project graph. The worker sends that database to a temporary folder |
| `aggregate-worker.ts`       | It is the only module that loads `envinfo` and `systeminformation`                                                        |
| `workspace-facts.worker.ts` | It gives CI's change planning the same project facts, so CI does not need a second implementation                         |

A worker takes fixed arguments, never a command to run, and writes one JSON document. The parent validates that document before it uses it.
A quick doctor run does not start the aggregate worker.

### Command rules

- **Setup** changes the machine only through `SetupActions`, which decides whether an action runs, is planned or is declined. System-wide
  actions need consent. `--dry-run` changes nothing. Setup checks the result of each action afterwards.
- **Doctor** runs its modules at the same time and reports them in a fixed order. It suggests fixes and never applies one.
- **Status** always succeeds when it completes, because findings are data. A defect in doctor fails it.
- **Generate** runs its tasks in a fixed order and stops at the first failure.
- **Documentation** runs the extractors at the same time and removes partial output after a failure.
- **Exchange rates** are requested one year at a time, with a pause between requests.
- **Containers** take the engine from the flag, then the variable, then the saved choice, and check it before they start anything. They
  never fall back to another engine.
- **Selfhost** starts its projects in order. It leaves them running after a failed start and refuses to touch a database container that uses
  unknown storage.
- **E2E** runs its targets one after another and cleans the reports on every exit path.

### Frozen format and lint closure

`format.ts`, `lint.ts` and their workers keep the implementation they had before Effect. `cli.ts` starts them as a child process with
inherited output. Worker threads differ from child processes in lifecycle, cancellation, serialization and output, so moving them needs its
own design. Until then their behavior must not change.

The closure is every module that these files load at run time. The architecture test computes it and compares it with this list:

- `eslint.config.ts`
- `scripts/format.ts` and `scripts/lint.ts`
- `scripts/workers/format.worker.ts`, `scripts/workers/lint.worker.ts` and `scripts/workers/shell.ts`
- `scripts/common/index.ts`, `logger.ts`, `runner.ts`, `runner.execa.ts` and `runtime.node.ts`

The five `common/` modules are private to the closure. Outside it, `container-runtime/adapters.ts` and `inspection/probes.ts` may import one
type from `runner.ts` and nothing else. The closure itself imports only types from `platform/Environment.ts`, `types/format.ts` and
`types/lint.ts`. `runner.execa.ts` is the only production module that imports `execa`.

### Architecture rules

`scripts/architecture.test.ts` reads the source with the TypeScript compiler and enforces these rules.
`scripts/common/output-policy.test.ts` adds checks for direct output, and two ESLint configurations give early feedback on it.

1. The format and lint closure matches the list above, including its type-only imports.
2. Each closure module may break only the rules it breaks today. An exemption that is no longer needed also fails the test.
3. No production module imports `node:child_process`, and `workers/shell.ts` starts processes only through the closure's own runner.
4. Outside `scripts/platform/` and the closure, no production module uses Node.js directly for files, HTTP, the network, processes, the
   operating system, timers, the environment or output, or runs promises concurrently.
5. No production module outside the closure calls `process.exit()` or sets `process.exitCode`.
6. Only `scripts/platform/` and `cli.ts` import `@effect/platform-node`.
7. Only `cli.ts`, `platform/worker.ts`, `platform/testing.ts` and the logger in `platform/Output.ts` start an Effect runtime.
8. Only `cli.ts`, `format.ts`, `lint.ts` and the three inspection workers have an `import.meta.main` block. In `cli.ts` it may read only
   `process.argv`. In a worker it is one call to `runWorker`.
9. `scripts/inspection/`, `scripts/commands/doctor/` and `scripts/commands/status/` never import a capability that writes, in any import
   form.
10. Only `scripts/commands/`, `cli.ts`, `platform/exit.ts` and `platform/Prompts.ts` import `effect/cli`.
11. Only the fixtures in `scripts/platform/__fixtures__/` are exempt from these rules.
12. No marker of a temporary migration remains under `scripts/`.

These rules do not replace tests of what a command does.

### Packages

| Package                        | Used for                                                                      | Allowed in                       |
| ------------------------------ | ----------------------------------------------------------------------------- | -------------------------------- |
| `effect`                       | Services, layers, typed failures, scopes, the command line and the test clock | Everywhere outside the closure   |
| `@effect/platform-node`        | The Node.js side of those services                                            | `scripts/platform/` and `cli.ts` |
| `@nx/devkit`                   | The project graph                                                             | The workspace worker             |
| `envinfo`, `systeminformation` | Facts about installed tools and the machine                                   | The aggregate worker             |
| `@azure/storage-blob`          | Creating local storage containers                                             | Selfhost                         |
| `execa`, `piscina`             | Processes and worker threads of format and lint                               | The closure                      |

The root [`package.json`](https://github.com/arolariu/arolariu.ro/blob/main/package.json) pins exact versions. Upgrade `effect` and
`@effect/platform-node` together. A new package needs a missing capability that the current platform cannot provide, an owner for its
adapter and a way to remove it again.

### Testing

`makeTestLayer` provides every service in memory. A process, request, prompt or fact that the test did not script stops it, so a test cannot
reach the real machine or pass on a silent default. Only real external boundaries are replaced.

One integration test starts a real process tree and cancels it. On POSIX it sends `SIGINT` to the group and `SIGTERM` to the command alone.
Node.js cannot send a catchable signal to another process on Windows, so there the program interrupts itself.

`@effect/vitest` is not used. The local `effectTest` helper is enough.

## Consequences

- A new command needs only its flags, its program and its failures. It gets help, JSON output, cancellation and exit codes from the
  platform.
- The compiler and the architecture test reject a read-only command that writes, and a command that uses Node.js directly.
- Tests run without waiting and without touching the machine.
- Contributors need to know the basics of Effect.
- `effect/cli` is part of the public behavior: an upgrade can change help text and supported shells.
- Two implementations of process handling and logging exist until format and lint are migrated.

### Accepted risks

| Risk                                                                                                   | Decision                                                                |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| CI runs the scripts tests without coverage and does not type-check `scripts/`                          | Authors run both locally. A CI check is a separate workflow change      |
| Branch coverage was below its 90% threshold when revision 3 landed, so a run with coverage fails       | Keep the threshold and raise the coverage                               |
| Signal handling is tested on POSIX only                                                                | Windows covers the same path by interrupting itself                     |
| `SIGTERM` sent to a command alone does not reach the grandchildren of a child attached to the terminal | Send the signal to the process group. Ctrl+C in a terminal already does |
| E2E shows no output until a target finishes                                                            | The output must be cleaned before it is printed                         |
| Every command loads every family, which slows down short commands such as `--help`                     | Accepted. Loading families on demand would fix it                       |

## Alternatives considered

- **One base class for commands.** It would combine parsing, logging, HTTP, files and processes. Rejected: it couples unrelated
  capabilities, weakens doctor's read-only boundary and forces tests to replace one large object.
- **Declarative commands without services.** Scripts would describe themselves to a host but still use Node.js directly. Rejected: entry
  files become shorter, but the code stays hard to test and to restrict.
- **Keep the runtime library of revision 2.** It worked and was tested. Rejected: this repository would maintain dependency injection,
  scheduling, cleanup, cancellation and test doubles that a library already provides.
- **Independent scripts instead of one command line.** Rejected: one parser, one help system, one place for signals and one exit-code
  mapping are worth more, and the npm aliases keep automation unchanged.
- **A terminal UI library, such as Clack or Listr.** Rejected: `effect/cli` prompts and the presenter cover the need without another
  dependency.
- **One runner for child processes and Piscina.** Rejected for now, for the reasons in
  [Frozen format and lint closure](#frozen-format-and-lint-closure).
- **`@effect/vitest`.** Rejected: the local helper is a few lines, and it avoids another package that must match the Effect version.

## References

- [Scripts guide](https://github.com/arolariu/arolariu.ro/blob/main/scripts/README.md)
- [Architecture test](https://github.com/arolariu/arolariu.ro/blob/main/scripts/architecture.test.ts)
- [Effect documentation](https://effect.website/)
- [Nx Devkit](https://nx.dev/reference/core-api/devkit/documents/createProjectGraphAsync)
- [Execa](https://github.com/sindresorhus/execa) and [Piscina](https://github.com/piscinajs/piscina)

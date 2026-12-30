# Scripts guide

Most root `npm run` commands that prepare, check, generate or start something are aliases for one command of [`cli.ts`](./cli.ts). For
example, `npm run doctor` runs `node scripts/cli.ts doctor`. This page describes those commands and how to change them.
[RFC 0002](../docs/rfc/0002-lean-monorepo-tooling-architecture.md) records why they are built this way.

## Commands

```text
setup [--dry-run] [--yes] [--engine <rancher|podman>]
doctor [--quick]
status
generate [env] [i18n] [gql] [artifacts]
generate --website-licenses-only
docs assemble
docs prepare-site
rates update [--year <y>] [--from <y>] [--to <y>]
dev aspire [--engine <rancher|podman>]
dev selfhost [start|stop|logs] [--engine <rancher|podman>]
containers build|run --target <frontend|backend|cv|exp> [--engine <rancher|podman>]
containers compose --file <path> [--engine <rancher|podman>] -- <compose arguments...>
test e2e <all|frontend|backend|cv>
format <all|packages|website|cv|status|api|exp> [patterns...]
lint <all|packages|website|cv|status|api|exp> [patterns...]
```

Through npm, put arguments after `--`: `npm run doctor -- --quick --json`. A group without a subcommand, such as `docs`, prints its help.

### Global flags

Every command accepts these before or after its name:

| Flag                    | Meaning                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `--json`                | Write one JSON document to stdout and hide the human output                                       |
| `--verbose`             | Also show debug messages. It has no short form                                                    |
| `--log-level <level>`   | Lowest level of log line to show; the default is `info`. It does not hide tables, results or JSON |
| `--help`, `-h`          | Show help and do nothing else, even next to an unknown flag                                       |
| `--version`, `-v`       | Show the version from the root `package.json`                                                     |
| `--completions <shell>` | Print completions for bash, zsh, fish or PowerShell                                               |
| `--wizard`              | Build a command line interactively                                                                |

### Exit codes

| Code  | Meaning                               |
| ----- | ------------------------------------- |
| `0`   | Success, or help and version output   |
| `1`   | The command found a problem or failed |
| `2`   | The command line is wrong             |
| `130` | Ctrl+C, or a prompt that you closed   |
| `143` | Stopped by `SIGTERM`                  |

After a signal, its code wins even when cleanup fails too. `exitCodeFor` in [`platform/exit.ts`](./platform/exit.ts) is the only place that
chooses a code.

### JSON output

With `--json`, a finished command writes its result as one document:

| Command                            | Document                                             |
| ---------------------------------- | ---------------------------------------------------- |
| `setup`                            | `{phases}`                                           |
| `doctor`                           | `{score, grade, summary, checks, timestamp}`         |
| `status`                           | `{workspaces, nxEdges, git, security, disk, health}` |
| `generate`                         | `{selected, completed, failed?}`                     |
| `generate --website-licenses-only` | `{paths}`                                            |
| `docs assemble`                    | `{generatedTiers, extractorCount}`                   |
| `docs prepare-site`                | `{scope}`                                            |
| `rates update`                     | `{years, updatedYears, failedYears}`                 |
| `dev aspire`                       | `{engine}`                                           |
| `dev selfhost`                     | `{action, engine, stacks}`                           |
| `containers build`, `run`          | `{engine, action, target}`                           |
| `containers compose`               | `{engine, file, passthrough}`                        |
| `test e2e`                         | `{targets, completed}`                               |

A failure writes `{status: "failed", kind, message, evidence}`. The `kind` is `usage` for a wrong command line, `operational` for an
expected failure and `internal` for a bug. A command that finished with a negative result, such as doctor with a failed check, writes its
normal document and exits with `1`.

Some cases do not produce a clean document:

- Help, version and completion output, and an interrupted command, write no document.
- `format` and `lint` print their own output and write no document.
- `dev aspire` and some installs in `setup` print to the same stream as their document.
- A prompt draws on the terminal. For machine-readable setup, use `--yes` or `--dry-run`, or run it without a terminal.

Without `--json`, a failure prints one line that starts with `[arolariu::cli] ⛔`. When a child process failed, the end of its output
follows.

### Interruption

Ctrl+C stops the work in progress, runs the cleanup and exits. A child that shares your terminal, such as the AppHost or
`docker compose up`, has 15 seconds to stop by itself; press Ctrl+C again to stop waiting. Background checks stop at once. An interrupted
command does not report the work it cancelled as failed.

## Setup

`npm run setup` prepares a checkout. It installs missing toolchains with your consent, restores dependencies and writes local files. It
never builds, type-checks, tests or starts anything. Install the root packages with `npm ci` first, because setup only checks them.

| Phase                                   | Prepares                                                                                    | Needs                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `workspace.prerequisites`               | Checks Git, Node.js and npm                                                                 |                                                       |
| `workspace.root-dependencies`           | Checks the root packages                                                                    | `workspace.prerequisites`                             |
| `workspace.github-scripts-dependencies` | Packages of `.github/scripts`                                                               | `workspace.prerequisites`                             |
| `workspace.generators`                  | Generated files, such as the website license manifest                                       | `workspace.root-dependencies`                         |
| `dotnet`                                | .NET SDK, workloads, packages, tools, AppHost secrets and the HTTPS development certificate |                                                       |
| `react`                                 | Website `.env` defaults and Playwright Chromium                                             | `workspace.root-dependencies`, `workspace.generators` |
| `svelte`                                | Generated SvelteKit files of the CV and status sites                                        | `workspace.root-dependencies`                         |
| `python`                                | Python, and the virtual environment and packages of exp                                     |                                                       |
| `infrastructure`                        | Container engine and selfhost certificates; checks the local ports                          |                                                       |

Phases run in this order. When one fails, only the phases that need it are skipped. Every phase is required, so any failure makes setup exit
with `1`. A phase can also finish as degraded, for example without Clerk keys. Setup then exits with `0` and lists what is limited.

### Consent

| Scope      | Asks first | Examples                                                                                                                       |
| ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Repository | No         | Packages, generated files, website `.env`, the exp virtual environment, Playwright Chromium, the saved engine                  |
| User       | No         | .NET tools, AppHost secrets, creating the development and selfhost certificates                                                |
| System     | Yes        | Installing the .NET SDK, workloads, Python, a container engine or mkcert; trusting a certificate; Playwright's Linux libraries |

- `--dry-run` plans every action, changes nothing and wins over `--yes`.
- `--yes` approves the system actions. It does not choose an engine or fill in a secret.
- Without a terminal, setup declines the system actions.
- Setup takes the engine from `--engine`, then `AROLARIU_CONTAINER_ENGINE`, then the saved choice, and then asks. It saves the answer in
  `.arolariu/tooling.local.json`.

## Doctor

`npm run doctor` checks the toolchains that setup prepares. It only reads: it never changes the repository, `.nx` or `.arolariu`, and never
installs, builds, tests, starts or stops anything. Package managers and container tools can still update their own caches.

Six modules run at the same time, and the report always lists them in this order:

| Module         | Checks                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Workspace      | Git, Node.js, npm, installed packages, the Nx project graph, configuration files, host capacity, npm audit and outdated packages |
| .NET           | SDK, workloads, NuGet packages, solution, tools, HTTPS certificate trust, AppHost settings and secrets, the NuGet feed           |
| React          | Website packages, `.env`, dictionaries, category catalogs, licenses, Playwright, framework configuration                         |
| Svelte         | Packages, scripts, generated files and adapter of the CV and status sites                                                        |
| Python         | Interpreter, virtual environment, exp packages and their conflicts, exp configuration files, PyPI                                |
| Infrastructure | Selected engine, its command line, backend and Compose provider, local ports, certificates, Compose files, known containers      |

Each check passes, warns, fails or is skipped. A warning or failure shows its evidence, its likely cause and a suggested fix, which doctor
never runs for you.

- `--quick` skips the checks that use the network and the host capacity check.
- `--verbose` also shows the evidence of the checks that pass.
- Without a network, the online checks are skipped, not failed.
- Only a failed check makes doctor exit with `1`.
- If the root packages are broken, run `npm ci`. Setup does not install them.

Every check has a weight. A pass earns all of it, a warning earns half and a failure earns nothing. Skipped checks do not count. The grade
is A+ from 95 points, A from 90, B from 80, C from 70, D from 60 and F below that.

## Status

`npm run status` shows the projects, their dependencies, the Git state, npm audit and outdated packages, disk use, and doctor's score from a
quick run. It exits with `0` when it finishes, whatever it finds. A section that it cannot read is `null` in the JSON document. Health is
the exception: when doctor itself breaks, status fails instead of reporting an empty result.

## Generated files

### Generate

| Task        | Writes                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env`       | The root `.env` and `sites/arolariu.ro/.env`, replacing both. With `INFRA=azure` it reads the values from exp; otherwise it asks for the ones that are missing |
| `i18n`      | Missing keys in the Romanian and French dictionaries, as empty strings to translate                                                                            |
| `gql`       | Only a placeholder file in `scripts/__generated__/gql/`, which nothing reads; setup just checks that it exists                                                 |
| `artifacts` | `sites/arolariu.ro/licenses.json`, from the installed packages                                                                                                 |

The tasks run one after another in this order and stop at the first failure. `i18n` also stops the run with exit code `1` when it added
keys, so that you notice them. Translate them and run the command again.

`generate --website-licenses-only` writes only the license manifest. The website devcontainer uses it.

### Exchange rates

`npm run rates:update` adds yearly averages from Frankfurter to `sites/arolariu.ro/public/data/exchange-rates.csv`, from 2018 to the current
year. Limit it with `--year`, or with `--from` and `--to`. When a year fails, the others are still written and the command exits with `1`.

### Documentation

`npm run docs:assemble` extracts the TypeScript, Python and .NET reference into `sites/docs.arolariu.ro/_generated/` and copies `docs/` into
the site. A failed or interrupted run removes its partial output. `docs prepare-site` copies only the written documentation; the docs site
runs it for its prose-only preview.

## Local environments and images

The [runbook](../infra/Local/readme.md) covers Aspire and selfhost, and the [images guide](../infra/containers/README.md) covers
`containers`. All of these commands choose the engine like setup does, but they stop instead of asking. They also check that the engine and
its Compose provider work before they start anything.

You see the output of the engine and the AppHost as it happens. When one of them fails, the command prints `<tool> exited with code <n>` and
exits with `1`.

## End-to-end tests

`npm run test:e2e` runs the Newman collections of the website, the API and the CV site, one after another. `test:e2e:frontend`,
`test:e2e:backend` and `test:e2e:cv` run one.

| Variable               | Meaning                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| `E2E_TEST_ENVIRONMENT` | `production` (the default) or `local`. The API collection also accepts `aspire` |
| `E2E_TEST_AUTH_TOKEN`  | Required for the API, optional for the website, not used for the CV site        |

The output of a target appears when that target finishes. The script first removes tokens from it, and does the same with the report files,
even when the run fails or is interrupted.

## Format and lint

`npm run format` rewrites files and `npm run lint` only checks. Add a target to limit either one: `npm run lint:website`.

| Target                | Format                       | Lint                                |
| --------------------- | ---------------------------- | ----------------------------------- |
| `packages`, `website` | Prettier                     | ESLint                              |
| `cv`, `status`        | Prettier                     | `svelte-check`, then ESLint         |
| `api`                 | `dotnet format`              | `dotnet format` check, then a build |
| `exp`                 | Ruff format and import order | Ruff                                |

- When a target has two steps, the second runs only if the first passes.
- A target is skipped, not failed, when `dotnet` or Ruff is not installed.
- `packages` is the component library; its aliases are `format:components` and `lint:components`.
- Neither command checks `scripts/`. Use `npx eslint scripts`.

Pull requests run ESLint without this wrapper, once per project so that each run releases its memory. To repeat that check without a cache:

```powershell
$env:NODE_OPTIONS = "--max-old-space-size=8192"
npx --no-install eslint sites/arolariu.ro --no-cache --max-warnings 0
npx --no-install eslint packages/components --no-cache --max-warnings 0
npx --no-install eslint sites/cv.arolariu.ro --no-cache --max-warnings 0
npx --no-install eslint sites/status.arolariu.ro --no-cache --max-warnings 0
npx --no-install eslint . --no-cache --max-warnings 0 --ignore-pattern "sites/arolariu.ro/**" --ignore-pattern "packages/components/**" --ignore-pattern "sites/cv.arolariu.ro/**" --ignore-pattern "sites/status.arolariu.ro/**"
```

Generate the SvelteKit files and build the component library first. The pull request check fails on errors only, so a green result can still
contain warnings. ESLint covers what `eslint.config.ts` selects: tests, stories, configuration files and `.svelte` markup are not included.

## Working on the scripts

### Layout

| Path                               | Contains                                                                                                                                            |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cli.ts`                           | The entrypoint: the root command, failure output and the exit code                                                                                  |
| `commands/<family>/`               | One command family. `cli.ts` declares its flags and prints its result, `errors.ts` holds its typed failures                                         |
| `container-runtime/`               | Engine choice, engine checks, Aspire, Compose, images and selfhost                                                                                  |
| `inspection/`                      | Read-only facts about the repository and the machine, shared by setup, doctor and status                                                            |
| `platform/`                        | The services that every command uses, and the test harness                                                                                          |
| `common/`                          | Repository paths, version requirements and the saved engine, plus private modules of format and lint                                                |
| `azure/`                           | The mapping from exp keys to website variables that `generate env` uses                                                                             |
| `format.ts`, `lint.ts`, `workers/` | Format and lint, which keep their own [older implementation](../docs/rfc/0002-lean-monorepo-tooling-architecture.md#frozen-format-and-lint-closure) |

### Services

Commands are [Effect](https://effect.website/) programs. They ask for services instead of using Node.js directly:

| Service                                         | Use it for                                                                                                        |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `Environment`                                   | Variables, the working directory, the platform, and CI and terminal flags, read once at start                     |
| `Presenter`                                     | Everything the user sees: lines, tables, progress and the JSON document                                           |
| `Process`                                       | Child processes. Choose captured, live or attached output; a failure is typed and carries the end of the output   |
| `ReadOnlyFiles`, `Glob`, `TemporaryDirectories` | Reading files, and temporary folders that disappear with their scope. `writeTextAtomic` writes a file in one step |
| `GetOnlyHttp`                                   | Read-only requests. `readBoundedText` stops at a size limit                                                       |
| `Prompts`                                       | Questions. Without a terminal, a question with a default answers itself and any other fails                       |
| `Inspection`                                    | Repository facts. Each fact is collected once per command, even when several modules ask for it                   |

### Add a command

1. Create `commands/<family>/cli.ts` that exports `make<Family>Command`. [`commands/rates/cli.ts`](./commands/rates/cli.ts) is a small
   example. Declare the flags with `Flag` and `Argument`, and wrap the program in `withCommandOutput("<context>")`, which provides the
   output, process and inspection services.
2. Write the program with `Effect.fn("<family>.<name>")`. Put its failures in `errors.ts` as `Schema.TaggedError` classes with a clear
   `message`.
3. Print the result through `Presenter`. For a negative result, print everything first and then fail with `ReportedFailure`. For input that
   parsed but makes no sense, use `reportUsageFailure`.
4. Register the command in `cli.ts` and add an npm alias in the root `package.json`.

Call another command's program directly, as `status` does with doctor. Do not start it as a process.

### Rules to keep

- **Output.** Print only through `Presenter` and the Effect logger.
- **Cleanup.** Register it in the scope with `Effect.acquireRelease` or `Effect.ensuring`, so it also runs after a failure or Ctrl+C.
- **Secrets.** Read a secret as `Redacted<string>` and unwrap it only where it is used. Pass it to a child through `env`. Never put it in a
  log line, an echoed command or an error message.
- **Setup changes.** Every change that setup makes goes through `SetupActions` in
  [`commands/setup/actions.ts`](./commands/setup/actions.ts), which applies the consent rules.
- **Read-only commands.** Doctor, status and `inspection/` cannot use a service that writes. New diagnostic commands go on the list in
  [`inspection/probes.ts`](./inspection/probes.ts). Read the Nx graph through `Inspection`: Nx rewrites its database whenever it builds the
  graph, so that work runs in a separate process with a temporary folder.
- **Doctor checks.** A check has a stable id and a weight in [`commands/doctor/reporter.ts`](./commands/doctor/reporter.ts). A warning or
  failure needs evidence, a fix, and either one root cause or a ranked list of possible causes.

[`architecture.test.ts`](./architecture.test.ts) enforces these
[boundaries](../docs/rfc/0002-lean-monorepo-tooling-architecture.md#architecture-rules). When it fails, move the code behind a service
instead of adding an exception.

### Test your change

`makeTestLayer` from [`platform/testing.ts`](./platform/testing.ts) provides every service in memory. Create one harness per test and do not
mock repository modules:

```ts
const harness = makeTestLayer({
  processes: [{match: (request) => request.command === "git", respond: {stdout: "main\n", stderr: "", durationMs: 1}}],
});
effectTest(
  "reads the current branch",
  () =>
    Effect.gen(function* () {
      const result = yield* (yield* Process).run({command: "git", args: ["branch", "--show-current"]});
      expect(result.stdout).toBe("main\n");
      expect(harness.processCalls()).toHaveLength(1);
    }),
  harness.layer,
);
```

- A process, request, prompt or fact that you did not script stops the test, so a test cannot reach the real machine by accident.
- `fileSystem: "node"` uses real files and `clock: "live"` uses real time. Otherwise time only moves when the test moves it.
- To test a `cli.ts`, run `runCli` on the harness, as [`commands/generate/cli.test.ts`](./commands/generate/cli.test.ts) does.

Run the tests of the family you changed together with the architecture rules, and then everything:

```bash
npx vitest run --config scripts/vitest.config.ts --coverage.enabled=false scripts/commands/doctor scripts/architecture.test.ts
npx vitest run --config scripts/vitest.config.ts --coverage.enabled=false
npx tsc --project scripts/tsconfig.json --noEmit
npx eslint scripts
```

`npm run test` does not include this suite. CI runs it without coverage and does not type-check `scripts/`, so run both locally.

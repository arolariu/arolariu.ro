# GitHub Actions scripts

This folder is a separate npm package with its own lockfile. It holds the code that workflows run for planning, checks, and reports. Node.js
runs the TypeScript directly, without a build step. The [entry-point table](../INFO.md#script-entry-points) shows which workflow calls what.

## Boundaries

```text
src -> lib -> helpers -> helpers/sdk -> @actions/*
```

Code imports only from the layers to its right:

- `src/` reads inputs, calls `lib/`, and sets the exit status.
- `lib/` makes the decisions: planning, evidence, reports, and publishing.
- `helpers/` wraps external tools and decodes their raw reports. See the [helper guide](helpers/README.md).
- `helpers/sdk/` is the only folder that imports `@actions/*` packages, even for types.

`scripts/ci-scripts-architecture.test.ts` checks the `@actions/*` rule. It also requires every public entry point of those packages to have
a file in `helpers/sdk/` and an entry in [`public-entrypoints.json`](helpers/sdk/fixtures/public-entrypoints.json).

| To change                                   | Look in                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| Repository, run, and clock details          | `lib/context.ts`                                                                |
| Which checks a change needs                 | `lib/planning/`                                                                 |
| The hygiene checks, their results, the gate | `lib/hygiene/`                                                                  |
| How test reports become suites and findings | `lib/testing/`                                                                  |
| How reports are published                   | `lib/reporting/`                                                                |
| The issue for a failed E2E run              | `lib/live-tests/`                                                               |
| The website test comment                    | `lib/unit-tests/`                                                               |
| Comment markers and report limits           | `lib/workflow-constants.ts`                                                     |
| How raw test and lint reports are read      | `helpers/newman/`, `helpers/playwright/`, `helpers/vitest/`, `helpers/reports/` |

Importing `runLiveTestAction.ts` or `runUnitTestAction.ts` does nothing. A workflow step calls the default export:

```js
const {default: run} = await import("./src/runLiveTestAction.ts");
await run();
```

## Hygiene: one plan, six named jobs

[`official-hygiene-check-v2`](../workflows/official-hygiene-check-v2.yml) has three stages:

1. `detect` writes the plan, `artifacts/hygiene/plan.json`.
2. Six `providers` jobs read it: `format`, `lint`, `test-typescript`, `test-dotnet`, `test-python`, and `stats`. A job without work records
   a planned skip and the reason.
3. `gate` checks that all six records are valid, publishes the report, and sets the result.

### What the plan selects

- `format` and `lint` cover the changed files that still exist.
- Tests cover the projects that own a changed file and every project that depends on them. A renamed file counts for its old and its new
  owner. A deleted file still selects tests.
- The website uses the published `@arolariu/components` package. A change in `packages/components` therefore runs the `components` and
  `tooling` suites, not the website's.
- A change in `.github/scripts` runs the `scripts` and `tooling` suites.
- `stats` compares the size of Git-tracked files with `main`. It does not measure bundles or downloads.
- Everything runs when the plan cannot be narrowed: a shared input in `nx.json` changed, the diff or project graph is unreadable, or no
  project owns a changed file. Documentation files do not count for the last case.

A manual run with `scope: full` also runs everything.

### How the gate decides

- Each record names its check, commit, run, attempt, and plan. A missing, duplicate, malformed, or mismatched record is an error.
- After a rerun, the gate can use the newest matching record from an earlier attempt of the same run.
- If the download of the records fails, the gate ignores everything it received and reports `outcome-download-failed`.
- A command that exits with an error never passes, even if its report looks clean.
- A check without a valid record is published as failed.
- The gate must write `hygiene-report.json`. The pull request comment, run summary, and `hygiene/<provider>` checks are optional, and a
  failure in one does not stop the others.

## E2E and website reports

- A failed, cancelled, or skipped E2E job is never reported as a success, even if its assertions passed.
- The E2E reporter keeps one open issue per UTC day. It fills in the [issue template](../templates/e2e-test-template.md), or posts a shorter
  text when the full one is too long for GitHub. It removes sensitive values before it shortens anything.
- The website reporter adds a new comment for each run. It describes a missing report as missing, not as a pass.

## Verification

From the repository root:

```bash
npm --prefix .github/scripts test
npm --prefix .github/scripts run typecheck
npm --prefix .github/scripts run test:coverage
npx --no-install vitest run --config scripts/vitest.config.ts --coverage.enabled=false scripts/ci-scripts-architecture.test.ts scripts/release-workflows.test.ts scripts/inspection/workspace-facts.worker.test.ts
```

`npm run setup` installs this package's dependencies. The last command runs the root tests that check this package and the workflow files.
Coverage uses the provider from the root install. The root lint configuration does not cover this package.

Tests use temporary files, local Git repositories, and fake clients. They never write to GitHub or start a workflow.

# `.github` directory guide

This folder holds the repository's GitHub configuration. This file is not called `README.md`, because GitHub would then show it on the front
page instead of the repository README.

## Folder map

| Path                                                   | Contents                                                                                                          |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| [`workflows/`](workflows/)                             | GitHub Actions workflows. The [workflow guide](docs/WORKFLOW_GUIDE.md) lists them and explains how to run them    |
| [`actions/`](actions/)                                 | [`setup-workspace`](actions/setup-workspace/readme.md), which prepares a runner, and the internal action it calls |
| [`scripts/`](scripts/)                                 | The code that workflows run. See its [README](scripts/README.md)                                                  |
| [`templates/`](templates/)                             | The issue text for a failed E2E run. The reporter fills in its placeholders when the workflow runs                |
| [`ISSUE_TEMPLATE/`](ISSUE_TEMPLATE/)                   | Issue forms and the template chooser                                                                              |
| [`PULL_REQUEST_TEMPLATE.md`](PULL_REQUEST_TEMPLATE.md) | Default pull request description                                                                                  |
| [`CODEOWNERS`](CODEOWNERS)                             | Reviewers that GitHub requests automatically                                                                      |
| [`dependabot.yml`](dependabot.yml)                     | Dependency updates, all opened against `preview`                                                                  |
| [`codeql/`](codeql/)                                   | A CodeQL configuration for advanced setup. The default setup in use does not read it                              |
| [`docs/`](docs/)                                       | The workflow guide and the [AI customization guide](docs/ai-customization-guide.md)                               |

`copilot-instructions.md`, `mcp.json`, and the `agents/`, `instructions/`, `skills/`, `prompts/`, `extensions/`, `memory/`, and
`agent-governance/` folders configure AI assistants. The [AI customization guide](docs/ai-customization-guide.md) explains them.

## Script entry points

Workflows call [`scripts/`](scripts/) at these points. When you add or rename one, update this table.

| Entry point                                                                                | Called by                          | What it does                                              |
| ------------------------------------------------------------------------------------------ | ---------------------------------- | --------------------------------------------------------- |
| [`src/hygiene/pipeline/preparePlan.ts`](scripts/src/hygiene/pipeline/preparePlan.ts)       | Hygiene, `detect` job              | Decides which checks a change needs and writes the plan   |
| [`src/hygiene/pipeline/runProvider.ts`](scripts/src/hygiene/pipeline/runProvider.ts)       | Hygiene, `providers` jobs          | Runs one check and records its result                     |
| [`src/hygiene/pipeline/runProjections.ts`](scripts/src/hygiene/pipeline/runProjections.ts) | Hygiene, `gate` job                | Publishes the report and decides whether the run passes   |
| [`src/runUnitTestAction.ts`](scripts/src/runUnitTestAction.ts)                             | Website build, `test` job          | Posts the test results on the pull request                |
| [`src/runLiveTestAction.ts`](scripts/src/runLiveTestAction.ts)                             | E2E, `raise-issue-on-failure` job  | Opens an issue for a failed run                           |
| [`resolve-deploy-revision.sh`](scripts/resolve-deploy-revision.sh)                         | API, EXP, CV, and status workflows | Validates `commit_sha` and checks out the selected commit |

## Security notes

- Every workflow declares its `permissions:`.
- Azure App Service deployments and npm publishing authenticate with OIDC instead of a stored password or token. Static Web Apps uploads use
  one deployment token per site.
- External actions are pinned to full commit SHAs, as the [workflow rules](instructions/workflows.instructions.md#rules) require. Dependabot
  updates the pins in `workflows/` but not those in [`actions/`](actions/), so update those by hand.
- Code scanning uses CodeQL's default setup. It is configured in the repository settings, not by a file in this folder. The settings also
  own the list of scanned languages.

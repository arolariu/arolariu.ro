# GitHub Actions workflow guide

This guide lists every workflow and explains how to run one by hand. The [workflow files](../workflows/) own the exact inputs, conditions,
and artifact retention. [RFC 0001](../../docs/rfc/0001-github-actions-workflows.md) explains why they work this way. Before you change one,
read the [workflow rules](../instructions/workflows.instructions.md).

## Workflows

Every workflow can also be started manually.

| Workflow                                                                                                      | Starts on                                                        | What it does                                                                |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [`official-website-build`](../workflows/official-website-build.yml)                                           | Push to `preview` under `sites/arolariu.ro/`                     | Tests the website, then builds its image and pushes it to the registry      |
| [`official-website-release`](../workflows/official-website-release.yml)                                       | A successful `official-website-build` run on `preview`           | Deploys the website image; automatic runs release to development only       |
| [`official-api-trigger`](../workflows/official-api-trigger.yml)                                               | Push to `main` under `sites/api.arolariu.ro/`                    | Tests, builds, and deploys the API                                          |
| [`official-exp-trigger`](../workflows/official-exp-trigger.yml)                                               | Push to `main` under `sites/exp.arolariu.ro/`                    | Lints, scans, tests, builds, and deploys the configuration service (EXP)    |
| [`official-cv-trigger`](../workflows/official-cv-trigger.yml)                                                 | Push to `main` under `sites/cv.arolariu.ro/`                     | Tests, builds, and deploys the CV site                                      |
| [`official-status-trigger`](../workflows/official-status-trigger.yml)                                         | Push to `main` under `sites/status.arolariu.ro/`                 | Tests, builds, and deploys the status site                                  |
| [`official-docs-trigger`](../workflows/official-docs-trigger.yml)                                             | Push to `main`, unless only files directly in `.github/` changed | Builds and deploys the documentation site                                   |
| [`official-components-publish`](../workflows/official-components-publish.yml)                                 | Push of a `components-v*` tag                                    | Tests `@arolariu/components` and publishes it to npm                        |
| [`official-hygiene-check-v2`](../workflows/official-hygiene-check-v2.yml), shown as "Code Hygiene Check (v3)" | Pull request opened, updated, or reopened                        | Checks formatting, linting, tests, and folder size for the changed projects |
| [`official-e2e-action`](../workflows/official-e2e-action.yml)                                                 | Daily at 06:17 UTC                                               | Tests the live website, API, and CV; a failure opens one issue per UTC day  |
| [`official-status-probe`](../workflows/official-status-probe.yml)                                             | Minutes 9 and 39 of every hour                                   | Probes the live services and commits the results to `status-data`           |
| [`copilot-setup-steps`](../workflows/copilot-setup-steps.yml), shown as "Copilot Setup Steps"                 | Push that changes the workflow file                              | Prepares the environment of the Copilot coding agent                        |

Scheduled times are requests. GitHub can start a scheduled run late or skip it.

## Start a workflow manually

Open the **Actions** tab, select the workflow, and choose **Run workflow**. A manual run is not a dry run: deployment workflows change live
sites, the status probe commits data, and a failed E2E run can open an issue. The comment at the top of each workflow file names its side
effects.

### Release the website to production

1. Run `official-website-build` with `environment: production`, `infrastructure: azure`, and `container_name: frontend/arolariu`.
2. When it succeeds, run `official-website-release` from the same branch and commit with `environment: production` and
   `container_name: frontend/arolariu`.

Set both release inputs every time. `container_name` selects the live site, and `environment` selects the image tag: the commit SHA for
production, `latest` for development. If only one of them says production, the release uses the wrong image or the wrong site.

The website has no LOCAL mode. `infrastructure: local` changes one build argument, and the image still goes to the registry. To test the
website without publishing an image, run `npm run test:website` locally. `skip_tests` skips the tests but still builds the image.

### Deploy the API, EXP, CV, or status site

Run the matching workflow from `main`. The optional `commit_sha` input selects what to build:

- It takes the full SHA of a commit in `main`'s history. Leave it blank to build the commit that the run starts from.
- Tests and builds use that commit, including its own actions and scripts. A commit that is too old for the workflow's setup inputs is
  rejected.
- Rebuilding an old commit is not an exact rollback, because base images and other build inputs may have changed.

For the API and EXP, `environment` selects only the GitHub environment that provides secrets and protection rules. Both values deploy to the
same live app. CV and status do not use `environment`.

CV and status keep at most one running and one waiting Azure run. A new manual run replaces the waiting one, even if its `commit_sha` later
turns out to be invalid. Check the queue before you start one.

### Build without deploying

Run the API, EXP, CV, or status workflow from `main` with `infrastructure: local`. The run tests and builds the selected commit without
Azure credentials, then uploads an archive with its checksum. Download the artifact, unzip it into an empty folder, and verify it.

API image (replace `api` with `exp` for EXP):

```bash
sha256sum --check arolariu-api-local.tar.gz.sha256
docker load -i arolariu-api-local.tar.gz
```

The image is tagged `arolariu-api-local:<commit SHA>`. Loading does not start it. The [local environment guide](../../infra/Local/readme.md)
covers the configuration and services it needs.

CV site (replace `cv` with `status` for the status site):

```bash
sha256sum --check cv-site.tar.gz.sha256
tar -xzf cv-site.tar.gz
```

`static/` is the site. `server/` is its Azure Function, which serving the static files does not start. The status archive has no `server/`
when the site has no API.

### Publish the component library

Follow [Releasing](../../packages/components/CONTRIBUTING.md#releasing). A dry run and a real publish both use the tarball that the
`validate` job tested. If that artifact has expired, rerun all jobs instead of only the failed one.

### Run the live tests

Run `official-e2e-action`. `targets` selects one site or `all`, and `strict_mode` stops each target at its first failure. From a checkout,
use `npm run test:e2e:frontend`, `npm run test:e2e:backend`, or `npm run test:e2e:cv`. These tests call the live services.

## When a run fails

Read the failed job's log and the run summary first. Then download the run's artifacts:

| Workflow      | Artifact                                                                 | Contents                                         |
| ------------- | ------------------------------------------------------------------------ | ------------------------------------------------ |
| Website build | `test-report-<environment>-<run id>`                                     | Test reports and coverage                        |
| API           | `test-results-<run id>`                                                  | .NET test results                                |
| API, LOCAL    | `api-local-test-results-<attempt>`, `api-local-image-<commit>-<attempt>` | .NET test results; image archive and checksum    |
| EXP, LOCAL    | `exp-local-image-<commit>-<attempt>`                                     | Image archive and checksum                       |
| CV and status | `<cv or status>-<local or azure>-site-<commit>-<attempt>`                | Site archive and checksum                        |
| Components    | `components-package-<attempt>`                                           | Tested npm tarball                               |
| Hygiene       | `hygiene-plan`, `outcome-<provider>`, `hygiene-report`                   | Planned work, each check's result, the decision  |
| E2E           | `e2e-reports-<target>`                                                   | Newman reports, run log, status and health files |

The other workflows upload no artifacts.

| Message or symptom                                                     | What to do                                                                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `Manual deployments must be dispatched from main.`                     | Start the run from `main`. Use `commit_sha` to pick an older commit.                                                                  |
| `commit_sha must be a full 40-character hexadecimal commit SHA.`       | Enter the full SHA. Branches, tags, and short SHAs are not accepted.                                                                  |
| `The selected commit could not be verified in origin/main history.`    | Choose a commit that is already merged into `main`.                                                                                   |
| `The selected commit does not support the workflow's setup input '…'.` | The commit is older than the current setup action. Choose a newer one.                                                                |
| `setup-workspace received invalid inputs or missing setup files`       | The lines above the message name each problem. See the [input checks](../actions/setup-workspace/readme.md#input-checks).             |
| `The Azure build did not produce an artifact ID; rerun the build job.` | Rerun `build-azure`. The deployment job runs again after it.                                                                          |
| `Version … is already published on npm!`                               | Raise the version in `packages/components/package.json`.                                                                              |
| `Backend health check failed with HTTP …`                              | `https://api.arolariu.ro/health` did not return 200. Check the API, then rerun.                                                       |
| `rebase conflict on status-data — aborting.`                           | Another commit changed `status-data`. Inspect the branch, then rerun the probe.                                                       |
| `Tests were skipped for this build`                                    | Someone started the website build with `skip_tests`. The warnings below it name the person.                                           |
| `licenses.json` or message files are missing                           | Run `npm run generate -- artifacts i18n`. Without names, `npm run generate` generates nothing.                                        |
| The hygiene gate fails, but no check failed                            | A result is missing or invalid. Read `hygiene-report` and the [evidence rules](../scripts/README.md#hygiene-one-plan-six-named-jobs). |

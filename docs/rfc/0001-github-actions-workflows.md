# RFC 0001: GitHub Actions Workflows - DevOps Architecture

- **Status**: Implemented
- **Date**: 2025-10-22
- **Last Updated**: 2026-12-30
- **Authors**: arolariu
- **Related Components**: `.github/workflows/`, `.github/actions/setup-workspace`, `.github/actions/setup-runtime`, `.github/scripts/`

## Summary

GitHub Actions builds, tests, and deploys every project in this repository. Most workflows follow one of three patterns: build then release,
trigger, or validation. They prepare their runners with one composite action that installs only what a job asks for. The API, EXP, CV, and
status workflows build one validated commit, and their deployment jobs ship what an earlier job built.

This RFC records why the workflows have this shape. The
[workflow guide](https://github.com/arolariu/arolariu.ro/blob/main/.github/docs/WORKFLOW_GUIDE.md) explains how to run them, and the
workflow files own the details.

## Context

The repository holds a Next.js website, a .NET API, a Python configuration service (EXP), two SvelteKit sites, a documentation site, and a
published npm package. They share a toolchain but not a risk level. A website release needs a separate release step, and the smaller sites
do not.

Earlier versions of CI had these problems:

- Workflows repeated the same setup steps.
- The shared setup action installed Node.js and all npm packages unless a job turned them off.
- A manual API deployment built whatever branch was selected.
- The component library was tested once and then built again for publishing, so the published files were not the tested ones.

## Decision

### Three workflow patterns

| Pattern           | Shape                                                    | Used for                                                               |
| ----------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Build and release | One workflow tests and builds; a second one deploys      | Website                                                                |
| Trigger           | One workflow goes from source to deployment              | API, EXP, CV, status, documentation, component library                 |
| Validation        | Select the work, run it in parallel, then report results | Hygiene checks on pull requests; scheduled E2E tests of the live sites |

The website is split because its releases carry the most risk. A successful `preview` build releases to the development site automatically.
Production always needs a second, manual run.

The trigger pattern gives up that boundary for a shorter path from commit to deployment.

An `environment:` key scopes secrets and records the deployment. It requires approval only when the GitHub environment has protection rules,
and those live in the repository settings, not in the workflow.

The status probe and the Copilot setup workflow fit no pattern. The probe commits data to its own branch, so its runs queue instead of
cancelling each other.

### Opt-in workspace setup

Workflows call [`setup-workspace`](https://github.com/arolariu/arolariu.ro/blob/main/.github/actions/setup-workspace/readme.md) after
checkout. It wraps the internal `setup-runtime` action, which workflows never call directly.

Every toolchain, install, and generator is off by default. A job names what it needs, and the action rejects a contradictory request before
it installs anything. Hosted runners already include their own Node.js, .NET, and Python, so without that check a missing input would
silently select the wrong version.

Caching is on by default for whatever the job enables.

### Exact cache keys

The npm tree and Playwright browser caches restore only on an exact key match. They have no fallback keys. The download caches for npm,
NuGet, and pip belong to the upstream setup actions.

The npm tree's key covers the lockfile, every workspace manifest, the root `.npmrc`, the runner image, and the installed Node.js and npm
versions. A manifest change therefore forces `npm ci`, which checks the manifest against the lockfile. The runtime versions matter because
the tree can contain native addons.

A key selects an archive. It does not prove what is inside. The setup action checks that a restored tree is complete, not that its files are
unchanged. Two rules follow:

- Never cache credentials or generated environment files.
- Treat cache scope and workflow trust as separate controls.

The [caching model](https://github.com/arolariu/arolariu.ro/blob/main/.github/actions/setup-workspace/readme.md#caching-model) lists each
cache and its key.

### Pinned revisions and LOCAL mode

The API, EXP, CV, and status workflows start with a `revision` job that selects one commit. A push uses the pushed commit. A manual run must
start from `main` and can name an older commit from `main`'s history. The commit is validated before any of its code runs. Every later job
that needs source checks out that commit, including its actions and scripts.

Each of these workflows has two modes:

- **Azure**, the default, tests, builds, and deploys. CV and status deploy the archive from their build job after checking its SHA-256
  digest. The API and EXP deploy the image tag that their build job pushed, and every manual run gets its own tag.
- **LOCAL** tests and builds without Azure credentials, then uploads an archive with its checksum. It never deploys.

CV and status queue whole Azure runs, not only the deployment job. Otherwise an older run could finish its tests late and replace a newer
deployment.

### One tested components tarball

`official-components-publish` builds, packs, and tests the library once. The publish job downloads that tarball by artifact ID, checks its
digest, and publishes it without rebuilding. A dry run follows the same path and stops before the upload to npm.

### Hygiene plan and gate

Pull requests run `official-hygiene-check-v2`. One `detect` job plans the work from the changed files and the Nx project graph. Six named
provider jobs then run in parallel. A provider without work records a planned skip, so the gate can tell a skipped check from a missing one.

The `gate` job relies on verified evidence, not on job status. It fails when a record is missing, duplicated, or does not match the commit,
run, and plan. If the evidence download fails, the gate ignores any files it left behind. The
[scripts guide](https://github.com/arolariu/arolariu.ro/blob/main/.github/scripts/README.md#hygiene-one-plan-six-named-jobs) owns the rules.

### Action pins and credentials

External actions are pinned to full commit SHAs, with the release named in a comment. Azure App Service deployments and npm publishing
authenticate with OIDC. Static Web Apps uploads use one deployment token per site.

## Consequences

- A job with a missing setup input fails early with a clear message. In return, job definitions are longer.
- A change to `setup-workspace` affects almost every workflow, so review its callers first.
- Every lockfile, manifest, or runtime change costs one full install.
- A production website release takes two manual runs from the same commit.
- A commit that predates the current setup inputs cannot be deployed manually. Rebuilding an old commit is not an exact rollback either,
  because base images and other build inputs may have changed.
- A newer CV or status run replaces one that is still waiting in the queue.
- Contract tests under `scripts/` read the workflow files as text, so renaming a job or step can require a test change.

## Alternatives considered

| Alternative                                                | Why it was not chosen                                                                           |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Fallback cache keys (`restore-keys`)                       | They can restore packages for a different lockfile or native addons for a different runtime     |
| Keying the npm tree on the requested Node.js version range | One range can resolve to several versions, and native addons depend on the exact one            |
| Caching the `.github/scripts` packages with the root tree  | They have their own lockfile, so the cache contents would depend on which job saved the entry   |
| One workflow for building and releasing the website        | It removes the boundary between a build and a production release                                |
| A separate release workflow for the API                    | It adds a step to a deployment that carries less risk than the website's                        |
| One sequential quality job                                 | Results arrive later, and the job would have to install every toolchain even for a small change |

## References

- [Workflow guide](https://github.com/arolariu/arolariu.ro/blob/main/.github/docs/WORKFLOW_GUIDE.md): the workflow list and how to run them
- [Setup action](https://github.com/arolariu/arolariu.ro/blob/main/.github/actions/setup-workspace/readme.md): inputs, outputs, and caches
- [CI scripts](https://github.com/arolariu/arolariu.ro/blob/main/.github/scripts/README.md): planning, evidence, and reports
- [Workflow rules](https://github.com/arolariu/arolariu.ro/blob/main/.github/instructions/workflows.instructions.md): constraints for edits
- [RFC 0002](./0002-lean-monorepo-tooling-architecture.md): the root tooling that workflows call
- [GitHub Actions caching](https://docs.github.com/en/actions/using-workflows/caching-dependencies-to-speed-up-workflows)

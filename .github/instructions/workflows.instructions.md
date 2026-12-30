---
name: GitHub Actions
description: Repository workflow permissions, OIDC, caching, triggers, concurrency, and reusable-action rules.
applyTo: ".github/workflows/*.yml,.github/workflows/*.yaml,.github/actions/**/*.yml,.github/actions/**/*.yaml"
---

# GitHub Actions

## Scope

Owns the conventions for workflows and composite actions.

## Required Inputs

- Root `AGENTS.md`
- `docs/rfc/0001-github-actions-workflows.md`
- The complete workflow and the composite actions it calls
- A sibling workflow for the same kind of build or deployment

## Rules

- Grant the narrowest workflow and job permissions.
- Prefer OIDC and managed identity over stored cloud credentials.
- Pin external actions to a full upstream commit SHA. Name the release in a comment, or say why an untagged commit is needed.
- Key caches on file hashes, without broad fallback keys.
- Match path filters to the files that the project's build really uses.
- Add concurrency controls to deployments and other work that must not overlap.
- Set up jobs with `setup-workspace`. Only it calls the internal `setup-runtime` action.
- Keep secrets out of logs, outputs, artifacts, and command lines.
- Do not hide a failing build, test, or deploy step with `continue-on-error`.
- Preserve explicit environments and approval boundaries.

## Reference Catalog

Open `references/workflows.md` when these rules do not settle a question about permissions, OIDC, a third-party action, a cache key, a path
filter, concurrency, artifacts, secrets, or environments. The catalog adds repository facts. It does not change these rules or the
escalation below, and it does not authorize any mutation.

## Validation

Edit a workflow only after the user approves the change, and read its full YAML graph first. There is no workflow linter. On a pull request,
a changed workflow or `action.yml` runs every hygiene check: Prettier checks the YAML, and the `tooling` suite runs the contract tests in
`scripts/release-workflows.test.ts` and `scripts/ci-scripts-architecture.test.ts`. Anything else can only be proven by running the workflow,
which needs the same approval.

## Escalation

Ask before any workflow mutation, permission expansion, secret use, production deployment behavior, trigger change, or new third-party
action.

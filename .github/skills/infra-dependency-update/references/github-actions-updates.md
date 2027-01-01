# GitHub Actions Dependency Updates

Use this reference only after live workflow or composite-action inspection shows that the dependency is a `uses:` declaration or an
action-owned runtime contract. Editing a workflow remains approval-gated even when only a version ref changes.

## Identify the ownership cohort

1. Record every external `owner/repository@ref` caller under `.github/workflows/` and `.github/actions/`; exclude local `./` actions from
   version research.
2. Group callers by workflow family, composite owner, artifact exchange, authentication path, and runner. Do not normalize an unrelated
   version difference merely because the same action appears elsewhere.
3. Record the exact current and proposed ref. Follow the workflow instructions for pinning and provenance; do not assume two callers can
   share a pin without comparing their required inputs and outputs.
4. Check the composite actions yourself. Dependabot's `github-actions` entry covers `.github/workflows/`, not the external actions that
   `.github/actions/setup-runtime` and `setup-workspace` use.

## Research the target

- Use the action's repository release/tag and `action.yml` as primary sources.
- Read every crossed release for changed inputs, outputs, defaults, bundled Node runtime, runner requirements, permissions, token handling,
  caching, artifact format, and deprecations.
- Check coupled producers and consumers together, especially upload/download-artifact and reusable/composite action interfaces.
- For setup actions, verify the repository's engine/runtime declarations, cache owner, and dependency-path inputs remain compatible.
- For Azure login/deploy actions, preserve the current OIDC, environment, secret, RBAC, and workflow-permission contract. A version bump
  does not authorize an authentication or permission redesign.

## Apply and verify

After explicit approval, update only the intended `uses:` refs and the source-proven compatibility adaptations required by that target.
Preserve local action paths, expressions, conditions, permissions, concurrency, environments, and artifact names unless the release contract
requires an approved change.

No workflow linter is configured in this repository. A changed workflow or action file makes the pull-request hygiene check run its full
scope: Prettier formatting plus every unit suite, where `scripts/release-workflows.test.ts` and `scripts/ci-scripts-architecture.test.ts`
assert selected workflow contracts. Neither proves that the workflow runs. Validate the complete affected YAML graph, including composite
and reusable callers, by running the affected workflows. Inspect the diff for unrelated version normalization and retain the prior refs plus
any coupled input/output changes as the rollback unit.

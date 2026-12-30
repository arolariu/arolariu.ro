# GitHub Actions Dependency Updates

Open this after inspection shows that the dependency is a `uses:` declaration or the runtime an action needs. Editing a workflow needs
approval even when only a version changes.

## Group the Callers

1. Record every external `owner/repository@ref` under `.github/workflows/` and `.github/actions/`. Leave out local `./` actions.
2. Group them by workflow family, composite owner, artifact exchange, authentication, and runner. The same action elsewhere is not a reason
   to align its version.
3. Follow the workflow instructions for pinning. Do not assume that two callers can share a pin before you compare their inputs and outputs.

## Research

- Use the action's releases and `action.yml`.
- For every crossed release, check inputs, outputs, defaults, the bundled Node runtime, runner requirements, permissions, token handling,
  caching, and artifact format.
- Check producers and consumers together, especially artifact upload and download and composite interfaces.
- For a setup action, check the engine floors, the cache owner, and its dependency paths.
- For an Azure login or deploy action, keep the OIDC, environment, secret, role, and permission contract. A version change does not approve
  a redesign.

## Apply and Verify

Change only the approved `uses:` references and what the new version requires. Keep expressions, conditions, permissions, concurrency,
environments, and artifact names.

No workflow linter is configured. A changed workflow or action makes the pull-request hygiene check run its full scope: formatting and every
unit suite, including `scripts/release-workflows.test.ts` and `scripts/ci-scripts-architecture.test.ts`, which assert parts of the workflow
contracts. None of these proves that a workflow runs. Validate the affected graph by running it, with approval. To roll back, restore the
prior references together with any input or output change.

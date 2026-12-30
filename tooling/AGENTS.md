# Tooling local guide

The [root AGENTS.md](../AGENTS.md) owns repository-wide rules. The [tooling README](README.md) owns layout, build policy, tests and
debugging. The [local environment runbook](../infra/Local/readme.md) owns startup, reset and certificate effects. This file lists only the
boundaries to keep when you change code here.

## Ownership

- `LocalApplication` owns composition: cross-resource references, endpoint expressions and startup waits. Resource slices configure only
  their own resources.
- `LocalDevelopment.Data` owns scenario and store operations. It never authorizes a reset; AppHost does.
- `LocalDevelopment.Common` owns the provider-neutral retry contract and has no package or project dependencies. SDK-specific policies
  belong in Data.
- `LocalDevelopment.Bootstrap` owns the seed fixtures, cancellation and SDK client lifetime. `LocalDevelopment.Identity` owns personas and
  tokens.
- AppHost and Bootstrap may reference Data. AppHost and Data use Common. Identity stays independent, and neither helper executable
  references AppHost or the other.
- Do not copy the API's Standard layers into these projects, and do not add a generic resource or repository framework.

## Contracts to preserve

- Composition only registers resources and callbacks. `Program.cs` writes the exp overlay first; the website certificate is issued when the
  website starts.
- Keep resource names, secret identifiers, target guards, scenario order and content, and token contracts when you move code.
- Tests must not replace a synthetic boundary with a real reset, and must never use developer or selfhost volumes.
- A platform skip is not proof. Run file-permission and signal tests on the platform that owns them.

## Build and tests

- `Directory.Build.props` and `Directory.Packages.props` in this directory own build policy and package versions. Do not import the API's.
- The Aspire SDK version stays in `AppHost.csproj`.
- Name every test project `*.Tests`: the build policy selects test settings by that name. A test project references only its production
  project.
- Link the seed JSON files from Bootstrap. Do not copy them, and do not add a project reference to parse them.
- Check a policy change against the effective MSBuild properties and the real diagnostics.

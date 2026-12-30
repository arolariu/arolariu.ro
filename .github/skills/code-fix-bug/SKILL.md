---
name: code-fix-bug
description:
  Reproduce, diagnose, and fix a repository defect across TypeScript/React/Svelte/Node, .NET, or Python/FastAPI with the smallest correction
  and fail-without/pass-with regression proof.
---

# Code Fix Bug

## When to Use

- A concrete behavior fails, regressed, flakes, or differs from an established expectation.
- A test, build, endpoint, page, worker, store, transport, or extension has a reproducible unexpected outcome.
- A narrowly scoped production correction and regression proof are required.

## When Not to Use

- Use the feature workflow when the requested behavior does not exist yet.
- Use `code-unit-test` when production behavior is correct and only coverage or test quality changes.
- Use `code-refactor` only after a defect is isolated when structural improvement is independently requested; opportunistic refactoring is
  prohibited here.
- Use `infra-dependency-update` for dependency/framework migrations. Do not use this workflow for unresolved product choices or speculative
  cleanup.

## Required Inputs

- Observed and expected behavior, including the authority for the expectation.
- The smallest known reproduction, affected surface, inputs, environment, and first failing output or symptom.
- Affected source, public entry point, current tests/builders, and recent history for those files.
- Root/local guidance, matching path instructions, and relevant accepted RFC when architectural intent is involved.
- Current worktree status so pre-existing user changes remain distinguishable.

## Decision Points

Before editing production code, decide:

1. Whether the report is already deterministic; otherwise select the next evidence rung rather than guessing.
2. Which concrete failure signature and boundary the first symptom identifies.
3. Whether expected behavior is established by live contract/tests, accepted RFC, or explicit user requirement.
4. Which root-cause branch owns the defect: input/transport, state/lifecycle, boundary contract, layer/dependency, persistence/ownership,
   external dependency, environment/configuration, or intended-behavior mismatch. A diagnosis is ready when it explains every observation
   and a minimal input reaches the suspected branch.
5. What the smallest regression boundary is and how fail-without/pass-with will be demonstrated safely.
6. Whether that boundary keeps repository modules real, as the
   [mock-boundary catalog](../code-unit-test/references/mock-boundary-catalog.md) requires; move outward or report structural pressure when
   no compliant seam exists.
7. Whether the correction needs a rollback plan. A multi-file fix, or one that changes coordination, lifecycle, or registration, does: list
   the owned files, the trigger for backing out, and a reverse edit for each file.
8. Whether the discovered change crosses a dependency, security, schema, infrastructure, destructive, or public-behavior boundary.

## Core Procedure

1. Read the report, entry point, affected path, tests/builders, applicable guidance, and recent history. Preserve unrelated worktree
   changes.
2. Reproduce at the highest rung that can represent the defect:
   1. an existing failing test;
   2. a new minimal test;
   3. a deterministic command or request;
   4. a controlled local runtime;
   5. sanitized external evidence, reported as not reproduced locally.

   Record expected versus actual behavior, exact input, and the first causal failure rather than only downstream noise.

3. Load only the matching stack reference for TypeScript/React/Svelte/Node, .NET, or Python/FastAPI, then trace from the public entry point
   through real calls and state transitions to the first violated invariant. Complete the root-cause decision before editing.
4. Write or retain the smallest regression test with repository behavior executing through real repository modules. Run it without the fix
   and confirm the assertion fails for the identified cause. If no compliant unit seam exists, reproduce at the next integration/E2E rung or
   report the structural pressure.
5. Apply the smallest production correction at the owning boundary. Do not rename, reorganize, modernize, or refactor adjacent code
   opportunistically.
6. Run the regression with the fix and confirm it passes without weakened, skipped, broadened, or deleted assertions.
7. Prove both directions: fail-without and pass-with. Prefer the pre-fix run; if proof is reconstructed, temporarily remove only the owned
   fix and restore it without resetting or overwriting user changes.
8. Run the narrow related suite/build that covers callers, contracts, and the affected boundary. Compare a related failure with the baseline
   before calling it a regression. Inspect the scoped diff and carry out the rollback plan if its trigger occurred.

## Resource Triggers

Load only the resource named by the current evidence or decision:

| Named trigger                                                                                  | Resource                                                   |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| The failing boundary is TypeScript, React, Svelte, a worker, or Node tooling                   | [TypeScript debugging](references/typescript-debugging.md) |
| The failing boundary is .NET, an API service, worker, Broker, endpoint, DI, or exception chain | [.NET debugging](references/dotnet-debugging.md)           |
| The failing boundary is Python, FastAPI, config, authz, telemetry, or pytest                   | [Python debugging](references/python-debugging.md)         |

## Verification

- The original observed behavior is reproduced locally, or local reproduction is explicitly marked impossible with bounded external
  evidence.
- The root cause names the first violated invariant and owning source boundary, not merely the visible symptom.
- The regression test fails without the fix for that cause and passes with the fix. A failure during setup, import, or build is not
  fail-without evidence.
- Existing assertions remain at least as strict; no skip, retry, delay, broad exception assertion, repository alias to a substitute,
  repository fake implementation, or module mock hides the defect.
- The smallest related suite/build passes and covers the affected caller or contract.
- The production diff is the smallest complete correction and contains no opportunistic refactor or unrelated cleanup.
- Any defined rollback trigger and restoration steps were evaluated.

## Stop and Ask

- The behavior is intentional, ambiguous, or externally relied upon.
- The fix changes a public contract or requires a materially different product or UX choice.
- Authentication/authorization/security, schema/data, infrastructure, deployment, dependency, destructive, or material cost change.
- Local reproduction remains impossible and external evidence is insufficient to identify one root cause.
- The only fix requires broad structural change; route that separately to `code-refactor` after defect isolation.

## Completion Contract

Report the deterministic reproduction, root cause, smallest fix, regression test, fail-without/pass-with evidence, related validation, and
only material residual risk, rollback status, or incomplete validation.

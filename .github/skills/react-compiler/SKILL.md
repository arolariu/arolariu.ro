---
name: react-compiler
description:
  Audit or explicitly approved adopt/remediate React Compiler for the arolariu.ro website. Use for baseline diagnostics, incompatible React
  patterns, staged lint/transform rollout, validation, and rollback without confusing the lint plugin with the compiler transform.
---

# React Compiler

## Current Baseline

Load [the live compiler baseline](examples/live-baseline.md) and verify every claim against current configuration. Three states are
separate, and none implies another:

| State                | Evidence                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| Dependency available | The manifest and lock contain the package                                                           |
| Diagnostics active   | The ESLint configuration registers the rules (the react-hooks presets count), and lint reports them |
| Transform active     | The Next.js configuration enables the documented option, and the build confirms that it ran         |

## When to Use

- Audit website readiness or investigate a compiler diagnostic.
- Plan an approved staged React Compiler rollout.
- Remediate incompatible React patterns while preserving behavior.
- Validate or roll back an approved lint/transform adoption.

## Approval Gate

Read-only research and source audit may proceed. Adding/changing dependencies, ESLint/compiler configuration, or
`sites/arolariu.ro/next.config.ts` requires explicit approval. Verify current official React and Next.js documentation before proposing
exact configuration.

## Procedure

1. Capture the live dependency, ESLint, Next, build, test, and package-boundary baseline, with the approved scope and exclusions, and any
   generated, story, or test treatment. State separately whether lint diagnostics and transforms run.
2. Consult current official [React Compiler documentation](https://react.dev/learn/react-compiler) and
   [Next.js `reactCompiler` documentation](https://nextjs.org/docs/app/api-reference/config/next-config-js/reactCompiler). Do not rely on
   remembered option names or infer support from a version.
3. Without mutation approval, inspect likely target code for existing Rules of React violations and produce a file-specific
   diagnostic/rollout plan only.
4. With explicit approval, establish diagnostics before transform rollout using the exact plugin/config recommended by current docs. Record
   baseline findings rather than bulk-suppressing them.
5. Give every diagnostic one disposition:
   - a behavior bug, to fix regardless of the compiler;
   - a compatibility change that preserves behavior;
   - an external or generated boundary, to exclude at the narrowest scope;
   - a verified false positive, documented narrowly;
   - a behavior or API change that needs separate approval.
6. Remediate the smallest behavior-preserving source area. Do not add blanket memoization, use an undocumented opt-out, or alter
   server/client ownership merely to silence diagnostics.
7. Enable transformation only through the current documented Next.js path and only for the approved stage. Do not place React Compiler
   settings inside the existing SWC `compiler` object.
8. Validate targeted lint/diagnostics, TypeScript, Vitest, website build, and relevant interaction/performance behavior, including Hooks
   with lifecycle or race tests and hydration. Confirm compiled output through a documented diagnostic/tool, not assumption.
9. Roll out in stages that can be checked and reverted alone: baseline, diagnostics on a narrow scope, remediation with the transform still
   off, the transform for the approved scope, then measured expansion. Expand only when the previous stage is clean.
10. Roll back the transform, the diagnostic rules, and the scope separately. Keep correct source fixes. Then prove that the pre-rollout
    tests and build pass, and that no cache looks like active compilation.

## Resource Triggers

| Trigger                                                                                               | Resource                                            |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Before interpreting the baseline, and whenever exact live configuration or source pointers are needed | [Live compiler baseline](examples/live-baseline.md) |

## Verification

- Reports distinguish installed dependency, registered lint diagnostics, and active transform.
- Every exact option comes from current official docs and live configuration.
- Remediations preserve user behavior and Server/Client boundaries.
- Each finding has a file, an impact, and a disposition.
- Each rollout stage has diagnostics, tests/build evidence, and an independent rollback.

## Stop and Ask

- Any dependency or configuration mutation lacks explicit approval.
- `next.config.ts` would change.
- A diagnostic requires behavior, auth, public API, or shared-library changes.
- Official docs and the installed toolchain disagree on supported setup.

## Completion Contract

Report baseline lint/transform state, audited or approved scope, diagnostic classification/remediations, exact validation, rollout stage and
rollback, and only material residual risk or incomplete validation.

# Live React Compiler Baseline

Inspect these files before every audit, because the configuration can change without this file.

## Dependency

The root `package.json` declares `eslint-plugin-react-compiler`. That proves availability only.

## ESLint

`eslint.config.ts` does not import or register `eslint-plugin-react-compiler`, so that package produces no diagnostics. Compiler diagnostics
still run through `eslint-plugin-react-hooks`:

- The `[@arolariu/website]` block uses its `recommended` and `recommended-latest` presets. They include compiler rules such as `purity`,
  `refs`, `immutability`, `preserve-manual-memoization`, and `error-boundaries`. The matching `react-x` rules are off as duplicates.
- The `[@arolariu/packages]` block uses only `recommended`, and turns off `refs`, `purity`, `immutability`, and
  `preserve-manual-memoization`.

## Next.js Transform

`sites/arolariu.ro/next.config.ts` has no top-level `reactCompiler` option. Its `compiler` object holds the SWC settings `removeConsole` and
`reactRemoveProperties`. That is not React Compiler.

## Source Probes

Start a readiness sample with `sites/arolariu.ro/src/hooks/usePagination.tsx`, the Hooks in
`sites/arolariu.ro/src/app/domains/invoices/upload-scans/_hooks/`, and one island with a lot of interaction. Together they cover derived
values, refs, effects, stable callbacks, and cleanup. A sample does not prove that the whole website is compatible.

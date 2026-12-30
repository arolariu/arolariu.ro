# npm Migrations

Open this after live inspection shows that an npm manifest owns the dependency.

## Lock Domains

A lock domain is the `package.json` that npm runs from, its `package-lock.json`, and the workspaces that manifest declares. This repository
has three:

- **Root.** [`package.json`](../../../../package.json) owns the workspaces, [`package-lock.json`](../../../../package-lock.json), the
  `overrides`, [`.npmrc`](../../../../.npmrc), and the Nx inputs.
- **Workflow scripts.** [`.github/scripts/package.json`](../../../../.github/scripts/package.json) has its own lock and is not a workspace.
- **CV managed Function.** [`sites/cv.arolariu.ro/api/package.json`](../../../../sites/cv.arolariu.ro/api/package.json) has its own lock and
  `.npmrc`. The `sites/*` pattern does not include it.

Rules for the root domain:

- Exact versions live in the root `devDependencies`. Workspaces declare `"*"`. Edit a workspace manifest only to add or remove a use, or to
  change a peer range.
- `packages/components` is the exception for peers: its `peerDependencies` carry real ranges.
- The website pins a published `@arolariu/components` registry tarball instead of the workspace link. A change to the shared package reaches
  the website only after it is published and that URL changes.
- Keep the `typescript` override equal to the root version. The `css-loader` override for the Docusaurus bundler satisfies an optional
  Rspack peer; remove it only after a native resolution proves that it is no longer needed. Check every override again when its target,
  parent, or peer changes.

Inspect only the domain that owns the target. A nested manifest without a lock is not a separate domain, and a second lock does not mean
both must change.

## Before Approval

1. Find static, dynamic, and type-only imports, configuration, plugins, stories, generated output, and adapters.
2. Read engines, peers, optional and native packages, deprecations, and exports for the exact target.
3. Compare the proposed graph and advisories.

`npm view <package>@<version>` and `npm explain <package>` are allowed. Anything that installs, fixes, generates, or rewrites a lock is not.
If the current tree cannot answer `npm explain`, record that limit instead of installing.

Research coupled packages together, but change only the approved ones:

| Cohort                                                       | Watch for                                                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Next.js, React, TypeScript, compiler, lint, and test tooling | Hydration, server and client APIs, metadata, routing, types, and tools that use the compiler's JavaScript API |
| Nx and its plugins                                           | Migration generators that change source and configuration                                                     |
| Svelte, SvelteKit, adapters, and checkers                    | Reactivity syntax, prerendering, and test transforms, in each standalone site                                 |
| The component library and the website                        | Narrower peers, or a library that depends on website code                                                     |
| Azure, telemetry, and browser packages                       | Module format, bundling, credentials, instrumentation, and native packages                                    |

## After Approval

1. Run the native npm command from each approved owner. Never edit a lock by hand or run one owner from another domain.
2. Review the manifest and lock before source. Reject unexplained packages, registry drift, duplicate majors, and peer warnings.
3. Prove the graph early: check the `problems` in the dependency tree, run a clean `npm ci`, and inspect the result. A zero exit code is not
   enough, because an optional peer can be invalid or missing.
4. Run each affected owner's type check and packaging smoke test before the broad suites.
5. Run the full formatting and lint scope once after a formatter or preset change, including unchanged files. Every independent ESLint block
   inherits new preset rules. Use the existing runner's batching and memory settings.

If stale locked peers block a compatible set, update the cohort natively before you consider deleting the lock.

## Layout and Resolution Traps

- Changing `install-strategy` does not move packages that are already in the lock. Generate an approved layout change natively, then check
  every edge, peer, and version.
- When a clean install drops a compatible optional peer, compare the placement with upstream npm issues. Do not repeat the same install or
  edit generated flags.
- After a layout change, look for unresolved bare imports, including type-only imports, `createRequire`, and `.resolve()` calls in
  end-to-end fixtures. Declare what a package really uses instead of relying on hoisting.
- Check packed declarations. An inferred public type can point into a dependency's private package.
- CI and container stages may omit `.npmrc` or copy only some workspaces. Probe their real inputs; a dry run proves only that the lock is
  consistent.
- `"*"` neither opts into prereleases nor means "use the root version", but npm can reuse a locked root prerelease. Check with `npm ls`
  before adding a pin.
- Do not change `node_modules` while tests or builds use it.

## Rollback

Restore the prior declarations with the native command in each affected domain, and let npm regenerate only that lock. The committed locks
make the exact graph restorable.

## Stop When

- Ownership is unclear, or the command would rewrite a lock outside the approved domain.
- Peers or engines exclude the current runtime or another approved cohort.
- A generated migration touches other applications, workflows, or infrastructure.
- Success needs `--force`, `--legacy-peer-deps`, a blind override, skipped tests, or an unreviewed lock.

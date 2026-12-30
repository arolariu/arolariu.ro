# Setup workspace action

Prepares a runner for a workflow job: toolchains, dependencies, browsers, generated files, and the component library. Everything is off
until you enable it. Caching is on by default for whatever you enable.

This is the only setup action that workflows call. Check out the repository first.

## Usage

This example prepares a website test job:

```yaml
- uses: ./.github/actions/setup-workspace
  with:
    node-install: "true"
    node-deps-install: "true"
    playwright-install: "true"
    workspace-generate: "true"
    workspace-generate-args: "artifacts gql i18n"
```

Other common jobs:

| The job needs            | Enable                                                                           |
| ------------------------ | -------------------------------------------------------------------------------- |
| Node.js only             | `node-install`                                                                   |
| Root npm packages        | `node-install`, `node-deps-install`                                              |
| CI scripts only          | `node-install`, `node-scripts-install`                                           |
| .NET tests               | `dotnet-install`, `install-dotnet-deps`                                          |
| .NET SDK without restore | `dotnet-install`, with `cache: "false"` because there is no NuGet folder to save |
| Python checks            | `python-install`, `python-deps-install`                                          |

## Inputs

Flags accept only `"true"` or `"false"`. Paths are relative to the repository root unless they are absolute.

| Input                                              | Default                                      | Effect                                                                                                         |
| -------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `cache`                                            | `true`                                       | Uses caches for the enabled steps. `"false"` still installs everything                                         |
| `node-install`, `dotnet-install`, `python-install` | `false`                                      | Install the toolchain                                                                                          |
| `node-version`, `dotnet-version`, `python-version` | See [`action.yml`](action.yml)               | Toolchain version                                                                                              |
| `node-registry-url`                                | Empty                                        | npm registry for a publishing job                                                                              |
| `node-deps-install`                                | `false`                                      | Runs `npm ci` at the root unless a complete cached tree was restored, then `svelte-kit sync` for CV and status |
| `node-scripts-install`                             | `false`                                      | Runs `npm ci` in `.github/scripts`                                                                             |
| `install-dotnet-deps`                              | `false`                                      | Runs `dotnet restore` on `dotnet-deps-path`                                                                    |
| `dotnet-deps-path`                                 | `arolariu.slnx`                              | Solution or project to restore                                                                                 |
| `python-deps-install`                              | `false`                                      | Upgrades pip, then installs `python-requirements-path`                                                         |
| `python-requirements-path`                         | `sites/exp.arolariu.ro/requirements-dev.txt` | Requirements file                                                                                              |
| `playwright-install`                               | `false`                                      | Installs the browsers and their OS libraries                                                                   |
| `playwright-browsers`                              | `chromium`                                   | Browsers to install                                                                                            |
| `workspace-generate`                               | `false`                                      | Runs `npm run generate` with `workspace-generate-args`                                                         |
| `workspace-generate-args`                          | `env artifacts gql i18n`                     | Generators to run                                                                                              |
| `components-build`                                 | `false`                                      | Runs `npm run build:components`                                                                                |

Always name the generators in CI. The default list includes `env`, which reads `.env` and prompts for missing values outside Azure. The
`artifacts` generator writes the website's `licenses.json`. The
[category catalogs](../../../sites/api.arolariu.ro/README.md#category-catalogs) are tracked files that CI checks separately, so this action
does not generate them.

### Input checks

The action checks its inputs before it installs anything, and it reports every problem at once. Some inputs need another one:

| Input                                                          | Also needs          |
| -------------------------------------------------------------- | ------------------- |
| `node-deps-install`, `node-scripts-install`                    | `node-install`      |
| `playwright-install`, `workspace-generate`, `components-build` | `node-deps-install` |
| `install-dotnet-deps`                                          | `dotnet-install`    |
| `python-deps-install`                                          | `python-install`    |

Hosted runners come with their own Node.js, .NET, and Python. Without these checks, a forgotten flag would silently use the wrong version.

`node-deps-install` also fails if `.svelte-kit/tsconfig.json` is missing for CV or status after the sync. The sync runs every time, because
the `.svelte-kit` folders are not cached.

## Outputs

`npm-download-cache-hit`, `nuget-packages-cache-hit`, `pip-download-cache-hit`, `node-modules-cache-hit`, and
`playwright-browsers-cache-hit` report cache hits, not install success. An output can be empty when its cache is skipped.

## Caching model

| Cache                | Owner           | What the key depends on                                                                                                   |
| -------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| npm downloads        | `setup-runtime` | `package-lock.json` and `.github/scripts/package-lock.json`                                                               |
| NuGet packages       | `setup-runtime` | `**/packages.lock.json`                                                                                                   |
| pip downloads        | `setup-runtime` | `sites/exp.arolariu.ro/requirements*.txt`                                                                                 |
| `node_modules` trees | This action     | Runner OS, image, and architecture; installed Node.js and npm versions; root lockfile; workspace manifests; root `.npmrc` |
| Playwright browsers  | This action     | Runner OS, image, and architecture; requested browsers; root lockfile                                                     |

- The two caches of this action restore only on an exact key match.
  [RFC 0001](../../../docs/rfc/0001-github-actions-workflows.md#exact-cache-keys) explains why. GitHub also limits which branches and tags
  can read an entry.
- A restored `node_modules` tree replaces `npm ci` only when every package in npm's hidden lockfile is present. Otherwise the action
  reinstalls, and the summary shows `HIT (reinstalled)`. This checks that the tree is complete, not that its files are unchanged.
- A browser cache hit still installs the OS libraries.
- `.github/scripts/node_modules` is left out because it has its own lockfile. Including it would make the cache contents depend on which job
  saved them.

### Internal runtime action

[`setup-runtime`](../setup-runtime/action.yml) installs the toolchains and configures the download caches. It does nothing else. Only
`setup-workspace` calls it; that is a convention, not something GitHub enforces.

Its npm cache uses both lockfiles for a reason. With the root lockfile alone, a change to the `.github/scripts` packages would leave the key
unchanged, and every run would download those packages again.

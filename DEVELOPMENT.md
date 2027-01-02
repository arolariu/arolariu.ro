# Development Guide

> Everything you need to start contributing to arolariu.ro — from zero to running code.

## Prerequisites

| Tool                 | Version                           | Required                           | Install                                                                                                                                                        |
| -------------------- | --------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Git**              | Any                               | ✅ Yes                             | [git-scm.com](https://git-scm.com/) — bootstrap prerequisite; must be on `PATH`. `npm run setup` only probes for its presence — no minimum version is enforced |
| **Node.js**          | 24.15.0+ (24.x) or ≥ 26           | ✅ Yes                             | [nodejs.org](https://nodejs.org/) — bootstrap prerequisite; `npm run setup` never installs or upgrades it                                                      |
| **npm**              | ≥ 11                              | ✅ Yes                             | Bundled with Node.js — bootstrap prerequisite                                                                                                                  |
| **.NET SDK**         | 10.0                              | ✅ Yes                             | Prepared by `npm run setup` (SDK install requires your consent)                                                                                                |
| **Python**           | 3.12                              | ✅ Yes                             | Prepared by `npm run setup` for the `exp` service — a declined or unavailable install fails this required phase and `npm run setup` exits `1`                  |
| **Container engine** | Rancher Desktop or Podman Desktop | ✅ Yes (for Aspire/selfhost infra) | Selected and, with consent, installed by `npm run setup`; Docker Desktop is not supported                                                                      |

> **First time?** Clone the repository, run `npm ci` to install the root dependencies, then run `npm run setup` — it validates the root npm
> tree (it never installs it), restores `.github/scripts` dependencies, generates checkout artifacts, prepares the .NET SDK/AppHost
> secrets/HTTPS certificate, an isolated Python virtual environment, ensures Playwright's locked Chromium browser is installed, and
> selects/persists a Rancher Desktop or Podman Desktop container engine. It never installs or upgrades Node.js or npm, and it does not
> build, type-check, test, or start any service. `python` and `infrastructure` are both required phases — a declined or unavailable Python
> install, or no supported container engine, fails the run with exit code `1`. Add `npm run setup -- --verbose` for diagnostic detail,
> `npm run setup -- --dry-run` to preview every planned mutation, `npm run setup -- --yes` to approve system-scoped installs without
> prompting, and `npm run setup -- --engine rancher|podman` to select the container engine explicitly.

---

## Choosing Your Development Medium

There are three ways to develop locally. Choose based on your needs:

|                         | Aspire (default)                                                                                               | Selfhost (Compose)                                                      | Service-focused DevContainers                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Best for**            | Day-to-day coding with fast iteration                                                                          | CI parity, deploy-mock-of-prod, container auditing                      | Focused service work with isolated tooling                             |
| **Hot reload**          | ✅ JS and Python apps; .NET needs a resource restart or IDE-debugger Hot Reload                                | ❌ Production builds, no reload                                         | Selected service's manually started development server                 |
| **Infrastructure**      | ✅ SQL Server, Cosmos vNext emulator, Azurite, Redis, App Configuration emulator via Aspire-managed containers | ✅ Full containerized stack                                             | None: no engine socket or nested daemon                                |
| **Setup time**          | ~2 min (`npm run setup`)                                                                                       | ~5 min (container build + init)                                         | First creation restores selected dependencies; warm reopening does not |
| **Prerequisites**       | Git, Node, npm (`npm run setup` prepares .NET, Python, and the engine)                                         | Rancher Desktop or Podman Desktop (`npm run setup` prepares the engine) | Rancher or Podman plus VS Code Dev Containers                          |
| **VS Code integration** | Open the repo folder (or `arolariu.code-workspace`), press F5                                                  | Open folder (services run in containers)                                | Automatic — extensions + tools pre-installed                           |
| **OS support**          | Windows, macOS, Linux                                                                                          | Windows, macOS, Linux                                                   | A supported Rancher/Podman host running Linux containers               |
| **When to use**         | Writing code, debugging, unit tests                                                                            | Container auditing, CI parity, E2E against prod-shape                   | Work limited to one selected flavor                                    |

### Recommended workflow

Use **Aspire mode** (`npm run dev`). Aspire 13.x's AppHost (`tooling/src/AppHost/Program.cs`) runs each app natively (dotnet / Next.js /
SvelteKit / Docusaurus / uvicorn) while spawning infrastructure (SQL Server, Cosmos vNext emulator, Azurite, Redis, App Configuration
emulator) as Aspire-managed containers. JavaScript and Python apps hot-reload; .NET changes need a resource restart or IDE-debugger Hot
Reload. The Aspire dashboard at `https://localhost:17080` surfaces live OTel traces, metrics, and logs.

See **[AGENTS.md → Local Development Modes](AGENTS.md#local-development-modes)** for the canonical mode reference.

---

## Quick Start

### 🏆 Recommended: Aspire Mode (apps native + infra in Aspire-managed containers)

This is the primary development workflow — Aspire orchestrates real infrastructure containers while your apps run natively (JavaScript and
Python apps hot-reload; .NET changes need a resource restart or IDE-debugger Hot Reload).

```bash
# 1. Clone
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro

# 2. Install root dependencies, run onboarding, then confirm workspace health
npm ci               # installs the root npm tree (setup validates it but never installs it)
npm run setup        # validates root deps; restores .github/scripts; prepares .NET, Python, generated artifacts, and the container engine
npm run doctor       # diagnoses workspace health

# 3. Start everything (Aspire AppHost orchestrates apps + infra)
npm run dev          # ← This is what you'll use every day (alias: npm run dev:aspire)
```

**What `npm run dev` does:**

1. ✅ Runs `dotnet run --project tooling/src/AppHost` — the Aspire AppHost
2. 🐳 Spawns Aspire-managed containers: SQL Server, Cosmos vNext emulator, Redis, Azurite, and the Azure App Configuration emulator
3. ⏳ Waits for infra health, initializes schemas
4. 🚀 Starts each app natively — npm dev scripts and uvicorn hot-reload; .NET projects run without `dotnet watch`, so .NET changes need a
   resource restart or IDE-debugger Hot Reload
5. 📊 Exposes the Aspire dashboard at `https://localhost:17080` with live OTel traces / metrics / logs

Local data persists across restarts. First use initializes the four-persona scenario (Alice, Bob, Charlie, Dmitryi); the dashboard's
confirmed **Reset local data** action is the destructive path. Review the
[owned-store scope and recovery behavior](infra/Local/readme.md#persistent-data-and-explicit-reset) before using it.

Local configuration lives only in the App Configuration emulator, served by exp. Before the first run, create the gitignored seed file once,
only if it does not exist yet (this .NET call fails instead of replacing an existing file, and unlike a separate `Test-Path` check it cannot
race a process that creates the file in between):
`[System.IO.File]::Copy("$PWD/sites/exp.arolariu.ro/config.local.example.json", "$PWD/sites/exp.arolariu.ro/config.local.json", $false)`,
fill in your values, and run `npm run setup`, which reports a missing or incomplete file; afterwards edit values through the exp admin UI at
`https://127.0.0.1:5002/admin`.

> **Pressing F5 in VS Code / Visual Studio 2026** runs the same AppHost — the only difference is the IDE attaches a debugger.

**Single-service standalone (no AppHost coordination — fallback only):**

```bash
npm run dev:website     # Next.js only — no infra, no AppHost (needs EXP_PROXY_URL; see "How Config Works")
npm run dev:api         # .NET API only — needs infra running separately
npm run dev:cv          # SvelteKit only
npm run dev:config-store  # App Configuration emulator for exp — start before dev:exp
npm run dev:exp         # Python uvicorn only
npm run dev:docs        # Docusaurus only
npm run dev:status      # Status page only
```

Use these when narrowly iterating on a single service and you don't need cross-service coordination.

**After startup, your services are at:**

| Service | URL                    | Mode                                                   |
| ------- | ---------------------- | ------------------------------------------------------ |
| Website | https://localhost:3000 | ✅ Native, Turbopack hot reload                        |
| API     | https://localhost:5000 | ✅ Native; resource restart or IDE-debugger Hot Reload |
| exp     | https://127.0.0.1:5002 | ✅ Native, uvicorn --reload                            |
| CV      | http://localhost:4173  | ✅ Native, Vite HMR                                    |
| docs    | http://localhost:3100  | ✅ Native, Docusaurus dev                              |
| status  | http://localhost:3002  | ✅ Native, SvelteKit (AddViteApp)                      |

**Infrastructure dashboards:**

| Service           | URL                                                                           |
| ----------------- | ----------------------------------------------------------------------------- |
| Aspire Dashboard  | https://localhost:17080                                                       |
| CosmosDB Explorer | Aspire dashboard → `cosmos` resource → Data Explorer link (dynamic host port) |
| SQL Server        | localhost:8082 (credentials surfaced via Aspire dashboard)                    |
| Redis             | localhost:6379                                                                |
| App Configuration | http://localhost:8483 (emulator; loopback only)                               |
| Azurite Blobs     | http://localhost:10000                                                        |

**Stopping:**

- `Ctrl+C` in the AppHost terminal — Aspire tears down both native apps and managed containers.
- If anything is stranded, list and stop the leftover container(s) with the command for your selected engine
  (`.arolariu/tooling.local.json`): `docker ps` / `docker stop` for Rancher Desktop, or `podman ps` / `podman stop` for Podman Desktop.

#### Validating everything works

After starting, run these checks:

```bash
# Check service health
curl -k https://127.0.0.1:5002/api/health    # exp: should return {"status":"Healthy"}
curl -k https://localhost:5000/health         # API: should return {"status":"Healthy"}
curl -k https://localhost:3000               # Website: should return HTML

# Check container status (Aspire-managed) — use the command for your selected engine
docker ps --format "table {{.Names}}\t{{.Status}}"   # Rancher Desktop
podman ps --format "table {{.Names}}\t{{.Status}}"   # Podman Desktop

# Check workspace health
npm run doctor
```

#### Troubleshooting Aspire mode

| Problem                                   | Cause                                                                                                       | Fix                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container runtime is not running          | The selected engine (Rancher Desktop or Podman Desktop — see `.arolariu/tooling.local.json`) is not started | Start that engine and wait for it to initialize. Docker Desktop is not a supported fallback                                                              |
| AppHost fails on startup                  | Stale containers from prior session                                                                         | List and stop lingering `aspire-*` containers with `docker ps`/`docker stop` (Rancher Desktop) or `podman ps`/`podman stop` (Podman Desktop), then retry |
| API crashes on startup                    | Infra container not yet healthy                                                                             | The AppHost has `WaitFor` dependencies — wait ~30s on first run while SQL/Cosmos initialize                                                              |
| Website shows blank page                  | Turbopack compiling                                                                                         | Wait 10-15s for initial compilation, then refresh                                                                                                        |
| Port already in use                       | Previous dev session didn't clean up                                                                        | `npm run doctor` checks ports. Kill stale processes or restart the selected container engine                                                             |
| CosmosDB Explorer not loading             | Emulator still initializing                                                                                 | Wait 60s after AppHost start, Cosmos vNext takes time to start                                                                                           |
| SQL schema errors                         | Schema already exists                                                                                       | Safe to ignore "already exists" messages                                                                                                                 |
| Want the legacy fully-containerized stack | Auditing, CI parity, deploy-mock-of-prod                                                                    | Use `npm run dev:selfhost` (see Alternative below)                                                                                                       |

---

### Alternative: Standalone Website (single service, no AppHost coordination)

`npm run setup` still requires a supported container engine (Rancher Desktop or Podman Desktop) and Python — `infrastructure` and `python`
are both required phases that fail the run (exit code `1`) if unavailable or declined. Once `npm run setup` completes, this command starts
only the website process; it does not start the AppHost or any infrastructure container, so it suits frontend-only work where you don't need
a live database:

```bash
npm run setup
npm run dev:config-store  # App Configuration emulator (separate terminal)
npm run dev:exp           # exp service on http://localhost:5002 (separate terminal)
EXP_PROXY_URL=http://localhost:5002 npm run dev:website   # Just the website with hot reload — no AppHost, no infrastructure containers
```

The website's public build values come from exp, so exp must be reachable at `EXP_PROXY_URL` before `dev:website`, `build:website`, or
Storybook starts (`$env:EXP_PROXY_URL = "http://localhost:5002"` in PowerShell). Aspire sets it for you.

**Hot reload behavior per service:**

| Service    | Technology         | What reloads instantly                    | What requires restart                          |
| ---------- | ------------------ | ----------------------------------------- | ---------------------------------------------- |
| Website    | Next.js Turbopack  | Components, pages, styles, server actions | `next.config.ts`, middleware, env vars         |
| API        | `dotnet watch`     | Endpoints, services, DTOs                 | Startup config, DI registration, NuGet changes |
| exp        | `uvicorn --reload` | All Python files                          | `requirements.txt` changes                     |
| Components | `rslib --watch`    | Component source files                    | `rslib.config.ts` changes                      |
| CV         | Vite HMR           | Svelte components, styles                 | `svelte.config.js`, `vite.config.ts`           |

> **Note:** Without a running container engine, the API will build and start but crash because it can't reach CosmosDB/SQL. This is fine for
> frontend-only work.

---

### Alternative: Selfhost Mode (full containerized stack)

For integration testing, CI parity, or auditing container behavior — everything (apps + infra) runs in containers via the engine
`npm run setup` selected (Rancher Desktop or Podman Desktop; Docker Desktop is not supported). Export `MSSQL_SA_PASSWORD` in your
shell/session before starting — selfhost's SQL bootstrap requires it, and it is never stored in `.env` or `.arolariu/tooling.local.json`.
`npm run setup`'s infrastructure phase strips it from the container-engine, port-inspection, and certificate subprocesses it runs, but every
other setup subprocess inherits your shell environment — export it only in the session used to run `npm run dev:selfhost`.

```bash
npm run dev:selfhost       # Brings up the full Compose stack (docker compose on Rancher Desktop, podman compose on Podman Desktop)
npm run dev:selfhost:stop  # Tears it down
```

> **Note:** Container builds here run production builds — no hot reload. For active coding, use Aspire mode above.

See [infra/Local/readme.md](infra/Local/readme.md) for full Compose details.

---

### Alternative: Service-focused DevContainers

Open the checkout in VS Code, run **Dev Containers: Reopen in Container**, and select one definition:

| Flavor              | Definition                                                                                       | Prepared scope                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| EXP                 | [.devcontainer/exp/devcontainer.json](.devcontainer/exp/devcontainer.json)                       | EXP's Python environment, runtime dependencies, pytest and Ruff |
| API                 | [.devcontainer/api/devcontainer.json](.devcontainer/api/devcontainer.json)                       | API SDK, owning project restores and C# tooling                 |
| CV, docs and status | [.devcontainer/cv-docs-status/devcontainer.json](.devcontainer/cv-docs-status/devcontainer.json) | Those three Node workspaces; docs-site-only preview             |
| Main website        | [.devcontainer/website/devcontainer.json](.devcontainer/website/devcontainer.json)               | Website dependencies, attribution input and Next.js types       |
| Components          | [.devcontainer/components/devcontainer.json](.devcontainer/components/devcontainer.json)         | Library dependencies, unit tests and Storybook tooling          |

Use Rancher Desktop or Podman Desktop, never Docker Desktop. For Podman, select its CLI through the host's Dev Containers extension setting
`dev.containers.dockerPath`. Engine installation and startup remain host responsibilities.

The upstream Dev Containers CLI adds `--security-opt label=disable` for Linux Podman. SELinux-enforcing Linux Podman hosts are therefore
outside this strict-isolation support policy; use Rancher Desktop there instead. Do not disable SELinux or relax a container profile to make
it start. With either engine, verify that `vscode` can write the checkout and owned volumes; resolve host UID mapping deliberately rather
than switching the container to root or privileged mode.

Use a regular clone for Windows checkouts opened in Linux containers. Absolute host Git-directory pointers from linked worktrees are outside
the source bind mount; preparation rejects inaccessible Git metadata before restoring dependencies. It does not rewrite Git pointers or
mount additional host Git directories.

Every flavor commits a feature lockfile. Regenerate and review that flavor's lockfile when intentionally updating its Dev Container
Features; do not silently resolve newer features for only some flavors.

Editor connection waits for successful creation-time preparation of dependencies and essential generated state, but starts no server. There
is no full-stack bootstrap, host-engine socket, nested daemon, Azure CLI setup, workload installation, host certificate trust change, or
automatic browser download. Use the existing host Aspire workflow separately when full-stack coordination is needed; do not run
`npm run setup`, `npm run dev`, or root-wide generators inside a flavor.

Run commands in the selected working folder:

- **EXP:** `python -m ruff check .`, `python -m pytest -q`; its existing standalone uvicorn command uses port 5002.
- **API:** `dotnet build src/Core/arolariu.Backend.Core.csproj`; run each owning test project explicitly. Starting the API still requires
  developer-owned external configuration/dependencies.
- **Website:** `npm run typecheck`, `npm run test:unit`, `npm run dev`. Integration configuration and any certificate trust decision remain
  explicit; creation does not synthesize credentials. The devcontainer uses `node scripts/cli.ts generate --website-licenses-only` from the
  repository root for attribution. This uses the central tooling runtime, outside website source and production TypeScript compilation; the
  production image does not need the root tooling tree.
- **Components:** `npm run test:unit`, `npm run build`, `npm run storybook`.
- **CV/docs/status:** use workspace commands such as `npm run dev --workspace @arolariu/cv`, `npm run start --workspace @arolariu/docs`, and
  `npm run dev --workspace @arolariu/status`. The root docs aliases perform full reference extraction and are intentionally not this
  flavor's entrypoints. See the [docs-site workflow](sites/docs.arolariu.ro/README.md#site-only-development).

Dependency/cache volumes belong to a flavor and checkout. Node flavors mask every workspace `node_modules` directory because even
workspace-filtered `npm ci` cleans all those locations; only the selected applications are installed. Preparation expands the live root
workspace patterns and refuses installation if any workspace lacks a protective mount. Checkout symlinks are resolved to physical paths
before comparing dependency mount destinations. When adding an npm workspace, update both the volume declarations and hook mount lists in
every Node flavor; the contract tests also check these against the live workspace inventory.

Warm reopening runs no installation or generation. After changing dependency inputs, explicitly rerun that flavor's hook, for example:

```bash
bash /workspaces/arolariu.ro/.devcontainer/exp/postCreate.sh
```

Required failures propagate. A failed initial creation needs an explicit preparation rerun after fixing the reported cause; a subsequent CLI
connection alone does not prove dependencies are ready. Resolve package-feed/proxy/TLS failures through the approved host/network
configuration, not by disabling certificate checks.

Browser tests are opt-in: provision only the required browser/system dependencies after approval, or use an existing compatible browser. Use
the flavor-owned writable parent cache for browser/tool downloads; Node flavors preserve their separate npm cache volume. Use one active
flavor per checkout, and do not build multiple flavor images in that checkout concurrently. The source checkout remains an intentional
writable bind mount; these environments are not a sandbox for untrusted code. Do not share the same project's build outputs between
simultaneous host and container builds.

---

## VS Code Workspace

Open the repository folder in VS Code — or the root [`arolariu.code-workspace`](arolariu.code-workspace), a single-root workspace that pins
`arolariu.slnx` as the default .NET solution. There are no role-specific workspace files: every launch configuration, task, and recommended
extension lives in `.vscode/` and is described in [.vscode/README.md](.vscode/README.md).

---

## Service Map

| Service                  | Port | Dev Command              | Hot Reload          | Health Check                      |
| ------------------------ | ---- | ------------------------ | ------------------- | --------------------------------- |
| **Website** (Next.js)    | 3000 | `npm run dev:website`    | ✅ Turbopack HMR    | https://localhost:3000/api/health |
| **API** (.NET)           | 5000 | `npm run dev:api`        | ✅ dotnet watch     | http://localhost:5000/health      |
| **exp** (Python FastAPI) | 5002 | `npm run dev:exp`        | ✅ uvicorn --reload | http://localhost:5002/api/health  |
| **Components** (rslib)   | —    | `npm run dev:components` | ✅ rslib watch      | _watch mode, no server_           |
| **CV Site** (SvelteKit)  | 5173 | `npm run dev:cv`         | ✅ Vite HMR         | http://localhost:5173             |
| **Docs** (Docusaurus)    | 3100 | `npm run dev:docs`       | ✅ Docusaurus dev   | http://localhost:3100             |
| **Status** (SvelteKit)   | 5174 | `npm run dev:status`     | ✅ Vite HMR         | http://localhost:5174             |

> **Storybook** for interactive component development is available via the website workspace: `cd sites/arolariu.ro && npm run storybook`
> (port 6006).

### Selfhost Compose Services

| Service           | URL                         | HTTPS URL                 |
| ----------------- | --------------------------- | ------------------------- |
| Website           | http://localhost:3000       | https://website.localhost |
| API               | http://localhost:5000       | https://api.localhost     |
| exp Admin         | http://localhost:5002/admin | —                         |
| CosmosDB Explorer | http://localhost:1234       | —                         |
| Traefik Dashboard | http://localhost:8080       | https://traefik.localhost |
| SQL Server        | localhost:8082              | —                         |
| Redis             | localhost:6379              | —                         |

---

## Common Commands

### Development

```bash
npm run dev              # Aspire mode — full stack (apps native + infra in Aspire-managed containers)
npm run dev:aspire       # Explicit alias for npm run dev
npm run dev:selfhost     # Selfhost mode — fully containerized via the selected engine's Compose provider
npm run dev:website      # Next.js website standalone (no AppHost)
npm run dev:api          # .NET API standalone (no AppHost; needs infra separately)
npm run dev:config-store # Standalone App Configuration emulator that exp reads (start before dev:exp)
npm run dev:config-store:stop # Stop it (the named volume, and so your values, is kept)
npm run dev:exp          # Python exp service standalone (needs dev:config-store)
npm run dev:components   # Component library watch mode
npm run dev:cv           # SvelteKit CV site standalone
npm run dev:docs         # Docusaurus documentation site standalone (port 3100)
npm run dev:status       # SvelteKit status site standalone (port 5174)
```

### Testing

```bash
npm run test             # All tests
npm run test:website     # Website Vitest + Playwright E2E + Storybook tests
npm run test:api         # MSTest suites in arolariu.slnx (API + tooling)
npm run test:exp         # exp tests (pytest)
npm run test:unit        # All unit tests
npm run test:e2e         # Newman/Postman E2E collections (frontend, backend, cv; production unless E2E_TEST_ENVIRONMENT=local|aspire)
```

Under Aspire, `E2E_TEST_ENVIRONMENT=aspire` targets the HTTPS backend (`https://localhost:5000`) and website (`https://localhost:3000`) and
needs a local persona token in `E2E_TEST_AUTH_TOKEN` (`GET http://localhost:5011/personas/<key>/token`). The `cv` collection has no Aspire
profile: run it with `local`.

### Code Quality

```bash
npm run lint             # ESLint + svelte-check + dotnet format/build verification + Ruff
npm run format           # Prettier + dotnet format + Ruff (writes changes)
npm run doctor           # Workspace health diagnostics
npm run status           # Monorepo status dashboard
```

### Build

```bash
npm run build            # Build all projects
npm run build:website    # Build Next.js website
npm run build:api        # Build .NET API
npm run build:components # Build component library
```

### Code Generation

```bash
npm run generate -- artifacts gql i18n  # Prepare Website licenses, GraphQL types, and i18n
npm run generate:i18n    # i18n translation sync
npm run generate:gql     # GraphQL type generation
```

### Invoice domain category catalogs

The API and website ship matching flat JSON catalogs for products, merchants, and receipts. The API embeds its copies from
`sites/api.arolariu.ro/src/Invoices/Resources/Categories/`; Next.js bundles its copies from `sites/arolariu.ro/src/data/categories/`. No
publisher or lookup request is needed.

Each domain has 100 explicit numeric IDs including Other. The API returns `null` for uncategorized records. In update requests, omit
`category` or send `null` to preserve the saved value; send `-1` to clear it.

Never renumber or reuse a released ID. Update both copies byte-for-byte and align the C# and TypeScript definitions and the English,
Romanian and French dictionaries. Run `npm exec --no -- vitest run category-catalog-parity.test.ts --coverage.enabled=false` from the root
with the applicable API and website checks. Product entries marked `isFood` can be used as purchased recipe ingredients.

The initial cutover assumes fresh invoice and merchant stores, empty analysis queues, and controlled empty browser caches. There is no
automatic migration or legacy reader. Release matched API and website artifacts with writes paused. A rollback to the previous contract
needs an empty store; a live reset or release requires separate approval.

Do not merge the initial cutover into `preview` until the release owner has verified a hold on the automatic development website release (or
an approved procedure that switches it together with the matching API and worker). A `preview` push builds and releases the website; it does
not deploy the API. Do not mix the contracts, including during an API-only rollback: the earlier API does not understand category-only
writes. Verify the pair, paused writes, fresh stores, empty queues and browser state before lifting the hold.

### Root tooling scripts

Every root script under `scripts/` — setup, doctor, status, the generators, documentation assembly, exchange rates, E2E, the
container-runtime commands, format, and lint — is a subcommand of the single `scripts/cli.ts` entrypoint (for example
`node scripts/cli.ts generate gql`); the `npm run` aliases in the root `package.json` call it. Practical consequences when you run or extend
them:

- **Help always wins.** `npm run <script> -- --help` (or `node scripts/cli.ts <command> --help`) prints usage and exits `0` without doing
  any work; a command group without a subcommand (`node scripts/cli.ts docs`) prints its help the same way. Flags use the `--name` form
  apart from the built-in `-h` (`--help`) and `-v` (`--version`); verbose output is `--verbose`.
- **Exit codes are uniform.** `0` success, `1` a completed-but-negative result or an operational failure, `2` invalid usage, `130` SIGINT or
  a quit at an interactive prompt, `143` SIGTERM.
- **`--json` writes one document per completed command.** A command run, a usage error, or a failure writes one JSON document to stdout;
  help and error text go to stderr. No document is written for `--help`/`--version`/`--completions`, an interrupted run, or `format`/`lint`
  (their child renders everything). A child with inherited output shares stdout (the AppHost of `dev aspire`, some `setup` installs), and an
  interactive prompt draws on the terminal, so machine-readable `setup` runs need `--yes` or `--dry-run`. `scripts/README.md` lists the
  exact rules. Without `--json`, a failure prints one `⛔` line plus the failing process's bounded `stdout:`/`stderr:` evidence.
- **`--log-level` filters log lines.** `--log-level none|error|warn|info|debug|…` sets the minimum level of the `[arolariu::…]` log lines
  (default `info`; `none` also hides warnings); `--verbose` lowers it to at least `debug`.
- **Ctrl+C is graceful.** A command interrupts its in-flight work, runs its cleanup finalizers, and exits `130` (`143` for SIGTERM) instead
  of reporting the cancelled work as failed. A child that shares your terminal (the Aspire AppHost, `docker compose up`, `format`, `lint`, a
  `sudo` install) receives the same Ctrl+C and gets up to 15 seconds to finish its own shutdown before it is force-killed; press Ctrl+C
  again to stop waiting. Background probes are killed at once.
- **Commands compose in-process.** `npm run status` runs doctor as an in-process Effect program rather than spawning a second Node process,
  so both share one repository inspection session.
- **`npm run format` and `npm run lint` are deliberately different.** `scripts/cli.ts` routes them by spawning
  `scripts/format.ts`/`scripts/lint.ts`, which keep their own Piscina worker pools outside the Effect command platform.

See [scripts/README.md](scripts/README.md) for the authoring contract and
[docs/rfc/0002-lean-monorepo-tooling-architecture.md](docs/rfc/0002-lean-monorepo-tooling-architecture.md) for the accepted architecture
record (revision 3, Effect Command Platform).

---

## Diagnosing with npm run doctor

`npm run setup` and `npm run doctor` own different halves of the environment lifecycle:

| Command          | Ownership                                                                                                                          | Mutates repository/local tooling state?                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`  | Dependency-aware **preparation** — may restore/install/generate/write approved local state under its consent/`--dry-run` contracts | Yes, within the scopes described under [Prerequisites](#prerequisites) and [Quick Start](#quick-start)                                                                                                    |
| `npm run doctor` | Strictly **read-only diagnosis** of the same toolchains setup prepares                                                             | No repository, `.nx`, or `.arolariu` mutation — no install/upgrade, repository write/copy/rename/delete, dependency restore, artifact generation, service start/stop, build, type-check, compile, or test |

Doctor is not a substitute for `npm run test`, `npm run lint`, or `npm run build` — it diagnoses the _environment_ those commands run in,
not the code itself. Run the relevant build/test/lint command separately once doctor's evidence points to a code (rather than environment)
problem. Approved metadata/status probes may still update external package-manager caches or container-engine client/cache state outside the
repository and local-tooling boundary.

### CLI contract

```bash
npm run doctor                  # Human-readable report (score always rendered)
npm run doctor -- --verbose     # Also show evidence for passing checks
npm run doctor -- --quick       # Skip network/slow checks as explicit `skipped` rows
npm run doctor -- --json        # Emit the report as one machine-readable JSON document
npm run doctor -- --help        # Usage — always wins over an unknown flag or any repository/module work
```

`--help` is checked first and always wins; any other unrecognized flag fails with exit `2` before repository or module work begins. Doctor
accepts `--quick` plus the shared `--verbose`, `--json`, and `--help` flags; there are no `--ci` or `--score` flags.

Doctor always runs all six diagnostic modules independently and concurrently, but always renders them in this fixed order: **Workspace →
.NET → React → Svelte → Python → Infrastructure**.

- `--quick` still invokes every module — it emits explicit `skipped` rows for network/slow checks (npm registry, NuGet, and PyPI
  reachability) and omits their expensive follow-up probes.
- The health score and grade are always rendered as part of the default aggregate report.
- Skipped rows stay visible in the report but are excluded from the score's denominator.

Every warning/failure row includes evidence, one or more ordered suggested fixes, and exactly one diagnosis form — a single `rootCause` or
ranked `potentialCauses` (`high`/`medium`/`low`), never both. Suggested fixes are prose/command _text_ only; doctor never executes them
itself.

### Score and grade

The health score is a stable-ID-weighted average: a passing check earns its full weight, a warning earns half, a failing check earns none,
and a `skipped` check contributes to neither the earned total nor the denominator — an entirely skipped run scores `100`. The score is
converted to a letter grade. Score and grade are always rendered as part of the default report.

Doctor exits `0` when the report has no failed checks, and `1` when at least one check fails or when a fatal context/validation failure
prevents any report from being produced at all.

### Online diagnostics

npm registry, NuGet, and PyPI reachability checks run by default with bounded timeouts. An offline environment turns these into explicit
`skipped` rows with evidence rather than a false local failure. `--quick` skips the same remote checks intentionally, independent of
connectivity.

### npm run status integration

`npm run status` remains a six-section aggregator (`workspaces`, `nxEdges`, `git`, `security`, `disk`, `health`). `nxEdges` is derived from
the shared inspection session's workspace facts (backed by an isolated Nx Devkit worker) rather than a direct Nx child process, because Nx's
project-graph construction rewrites its native workspace database and would break the read-only contract. Status emits one deterministically
ordered logical edge per source/target pair; an unreadable or ambiguous graph makes that section unavailable (`null`) instead of an empty
list. Status composes doctor as a typed child command inside its own runtime scope (not a subprocess) and extracts `score`, `grade`, and
`summary` directly from the returned report. Health is the one section status never degrades: a doctor run that _completes_ with failing
checks is ordinary health data, while a failed or cancelled doctor invocation becomes a status command failure or cancellation and renders
no dashboard or JSON document at all — status never fabricates an "unavailable" health section for a broken doctor. `status` supports only
`--json` and `--help`/`-h`, and its JSON output is a single ANSI-free six-key document.

### Ecosystem troubleshooting workflow

Read the evidence and suggested fixes on a warning/failure row first. Doctor never executes any of the commands below — run them yourself
only after reading that evidence.

| Ecosystem          | Safe commands to run after reading doctor's evidence                                                                                                                                                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm / workspace    | `npm run setup` (primary repair); `npm audit --json` / `npm outdated --json` to inspect the same data doctor reads                                                                                                                                                                                                                                                                             |
| .NET               | `dotnet --info`, `dotnet --list-sdks`, `dotnet tool restore`, `dotnet dev-certs https --trust` — `npm run setup` remains the normal preparation path                                                                                                                                                                                                                                           |
| React / Playwright | `npm run setup`; `npx --no-install playwright install --list`; `npx playwright install chromium`; `npm run generate:i18n`; `npm run generate -- artifacts` when the diagnosed row directs it                                                                                                                                                                                                   |
| Svelte             | `npm run setup` to regenerate `.svelte-kit` state; `npm install` only when the row indicates an actual dependency repair is needed                                                                                                                                                                                                                                                             |
| Python             | `npm run setup`; for a manual probe, run `pip check` through the venv's own interpreter — `sites\exp.arolariu.ro\.venv\Scripts\python.exe -m pip check` (Windows) or `sites/exp.arolariu.ro/.venv/bin/python -m pip check` (POSIX)                                                                                                                                                             |
| Rancher / Podman   | `npm run setup -- --engine rancher\|podman` to (re)select the engine explicitly; read-only `docker version`/`docker compose version` (Rancher) or `podman info --format json`/`podman compose version` (Podman); use `npm run dev:selfhost -- --engine <engine>` / `npm run dev:selfhost:stop -- --engine <engine>` only when you deliberately choose to start or stop the containerized stack |

---

## Environment Variables

### How Config Works

Runtime config flows through the **exp** service in every mode. The API and website use `EXP_PROXY_URL` when it is set — Aspire injects the
exp endpoint, selfhost Compose sets `http://exp:8080`, and the standalone API (`npm run dev:api`) uses `http://127.0.0.1:5002` (the address
`npm run dev:exp` binds) — otherwise `https://exp.arolariu.ro` in Azure, or `http://exp` by default. The API fetches each key from
`/api/v1/config?name=<key>`; the website loads `/api/v1/run-time?for=website` at startup and fetches any other key from
`/api/v1/config?name=<key>`. The website fails startup in every mode when exp is unreachable or invalid (one 2-second attempt locally, up to
three 30-second attempts in the cloud); no `.env` value stands in for exp. Feature flags are read through exp's per-key cache, and exp
caches its own reads for the same interval, so a change appears within up to twice the refresh interval (600 seconds by default); a flag exp
has never supplied is off. After startup an exp outage never turns a known secret into an empty one: reads of a key that is neither in the
startup snapshot nor cached fail instead.

For bare-metal local development the website's build values are not read from a file. `npm run dev:website`, `npm run build:website`,
Storybook, and the Playwright web server run through the launcher `node scripts/cli.ts exp run -- <command>`, which reads
`GET /api/v1/build-time?for=website` from `EXP_PROXY_URL` for the label in `SITE_ENV` (`DEVELOPMENT` when it is unset, otherwise
`DEVELOPMENT` or `PRODUCTION`; any other value is rejected; Aspire sets `SITE_ENV=DEVELOPMENT`) and hands `SITE_ENV`, `SITE_NAME`,
`SITE_URL`, and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to the command, together with `COMMIT_SHA` and `TIMESTAMP`.
`node scripts/cli.ts exp env --format json|github-env|build-args` prints the same values for CI and container builds. Next.js refuses to
build or serve unless `SITE_ENV`, `SITE_URL`, `SITE_NAME`, and a publishable `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` are in its process
environment, naming the missing ones, so a plain `npx next dev` fails instead of inlining empty values — unless a leftover
`sites/arolariu.ro/.env` still supplies them, because Next loads that file itself (`npm run doctor` flags it; delete it). `Site:Environment`
in the store must match the requested label.

The repository's own tooling never reads a `.env` file, and `npm run setup` does not create one. Frameworks still do, though: Next.js and
Docker Compose load any `.env` they find, and it would shadow exp. `npm run doctor` therefore fails when it finds a leftover `.env` or
`.env.*` in the repository root, a site, or a local compose stack (`infra/Local` and its immediate subdirectories), or an exp `config.json`
/ `config.docker.json` / `config.aspire.json` file. Move any value you still need into `sites/exp.arolariu.ro/config.local.json`, then
delete those files by hand. exp seeds only the keys its store lacks, so a key the store already holds keeps its stored value: change it on
the `/admin` page of the running exp service as well. `npm run setup` also reports a `config.local.json` whose required keys are missing,
empty, or still the template's `<replace-with-…>` placeholder. Setup marks that Python phase `degraded` and still finishes ("ready with
degraded capabilities"), because the toolchain itself is ready and setup never writes the file; `npm run doctor` fails its
`python.configuration` check for the same file until it is complete. `npm run setup -- --dry-run` reports the same `degraded` verdict beside
its planned actions, but it prepares nothing, so the toolchain it lists is not ready until a real run. Aspire and selfhost overwrite the
endpoint keys (`Endpoints:Database:*`, `Endpoints:Service:Api`, `Endpoints:Storage:Blob`, `Site:Url`), so setup and doctor accept their
template placeholders; standalone `npm run dev:exp` sets no overrides and needs real values for them.

### Required Configuration Keys

Every value below lives in the exp configuration store (seeded locally from `sites/exp.arolariu.ro/config.local.json`; see
`config.local.example.json` for the complete key list). Edit them through the exp admin UI, never through a file the website or API reads.

| Key                         | Service | Description                                                                                                                                                         |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Site:Environment`          | Website | Must match the requested label, `Development` or `Production` (case-insensitive)                                                                                    |
| `Site:Name`                 | Website | Site host name, for example `dev.arolariu.ro`                                                                                                                       |
| `Site:Url`                  | Website | `https://localhost:3000` locally                                                                                                                                    |
| `Auth:Clerk:PublishableKey` | Website | Clerk publishable key from a matching test/live pair; build-time value, inlined into the client bundle                                                              |
| `Auth:Clerk:SecretKey`      | Website | Matching Clerk secret key; run-time value, never part of the build-time document. The website fails startup in every mode when exp cannot supply a valid Clerk pair |
| `FeatureManagement:<flag>`  | Website | Feature flags such as `website.commander.enabled` and `website.web-vitals.enabled`; a flag exp has never supplied is off                                            |

`ASPNETCORE_ENVIRONMENT` (`Development` locally) is the one process-level variable left: the .NET host reads it before it can reach exp, and
Aspire sets it for you.

---

## Debugging

VS Code debug configurations live in [.vscode/launch.json](.vscode/launch.json) and tasks in [.vscode/tasks.json](.vscode/tasks.json);
[.vscode/README.md](.vscode/README.md) summarizes them.

### Quick Start: Debug Any Service

1. Open the repository folder (or `arolariu.code-workspace`) in VS Code
2. Go to **Run & Debug** panel (`Ctrl+Shift+D`)
3. Select a debug configuration from the dropdown
4. Press `F5` to start debugging
5. Set breakpoints by clicking the gutter (left of line numbers)

### Debug Configurations

| Configuration                                       | What it starts                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **🚀 Full stack (Aspire)**                          | Aspire extension runs `tooling/src/AppHost` with AppHost, .NET, Node, and Python debuggers |
| **🚀 [Podman]/[Rancher] Full stack (Aspire)**       | Same, with `ASPIRE_CONTAINER_RUNTIME` set to `podman` or `docker` (Rancher Desktop)        |
| **🚀 Full stack (no debug)** (+ [Podman]/[Rancher]) | The AppHost without debuggers                                                              |
| **🪡 Attach to Next.js (Aspire)**                   | Attaches to a Node.js inspector on port 9229, mapped to `sites/arolariu.ro`                |
| **🌐 Website only (standalone)**                    | `npm run dev` in `sites/arolariu.ro` in a debug terminal                                   |
| **🔧 API only (standalone)**                        | `sites/api.arolariu.ro/src/Core/arolariu.Backend.Core.csproj` under the C# debugger        |
| **🔗 Attach to running .NET process**               | Attaches the C# debugger to a running .NET process you select                              |
| **🧭 Next.js: Debug Client-Side (Edge)**            | Microsoft Edge at `https://localhost:3000` with source maps for `sites/arolariu.ro`        |
| **🐍 Python: exp FastAPI Debug**                    | `uvicorn main:app --reload` on `127.0.0.1:5002` under debugpy, with `INFRA=local`          |

### How Debugging and Reload Interact

**Full stack (Aspire):**

- The AppHost starts its own infrastructure containers and every app resource (.NET projects, the JavaScript apps' npm scripts, and uvicorn
  for exp); no `preLaunchTask` is involved
- The Aspire extension applies the configuration's `debuggers` settings to the AppHost and to .NET, Node.js, and Python resources
- .NET projects run without `dotnet watch`, so C# changes need a resource restart or IDE-debugger Hot Reload

**Website (Next.js):**

- Debugger: the website's `dev` script starts `next dev --inspect`; attach with **🪡 Attach to Next.js (Aspire)** or debug the browser with
  **🧭 Next.js: Debug Client-Side (Edge)**
- Hot reload: Turbopack Fast Refresh runs independently of the debugger

**exp (Python FastAPI):**

- Debugger: **🐍 Python: exp FastAPI Debug** runs uvicorn under debugpy
- Hot reload: `--reload` restarts uvicorn when Python files change

### VS Code Tasks

Run tasks from the Command Palette (`Ctrl+Shift+P` → "Tasks: Run Task"):

- **Aspire: run [Podman]** / **Aspire: run [Rancher]** — `npm run dev:aspire:podman` / `npm run dev:aspire:rancher` (no debugger)
- **Selfhost: up** / **Selfhost: down** — `infra/Local/selfhost-start.sh` / `infra/Local/selfhost-stop.sh` (the selfhost Compose stack)
- **Lint** / **Format** / **Test (unit)** — `npm run lint` / `npm run format` / `npm run test:unit`
- **Generate** — runs `npm run generate` without task arguments, which generates nothing; run `npm run generate -- artifacts gql i18n`
  instead
- **build** / **publish** — `dotnet build` / `dotnet publish` on `arolariu.slnx`
- **watch** — `dotnet watch run --project tooling/src/AppHost/AppHost.csproj`

---

## Architecture Overview

```
arolariu.ro/
├── packages/
│   └── components/          # @arolariu/components — shared UI library
├── sites/
│   ├── arolariu.ro/         # Next.js 16 website (main frontend)
│   ├── api.arolariu.ro/     # .NET 10 API (DDD + The Standard)
│   ├── exp.arolariu.ro/     # Python FastAPI (config & feature flags)
│   ├── cv.arolariu.ro/      # SvelteKit CV site (standalone)
│   ├── status.arolariu.ro/  # SvelteKit service-status site (standalone)
│   └── docs.arolariu.ro/    # Docusaurus documentation site
├── infra/
│   ├── Azure/Bicep/         # Infrastructure as Code
│   ├── Local/               # Selfhost Compose stack
│   └── containers/          # Dockerfiles
├── tooling/                 # .NET Aspire AppHost + local-development projects and tests
├── scripts/                 # Build & utility scripts
├── docs/rfc/                # Architecture Decision Records
└── .vscode/                 # Editor settings, launch configs, tasks
```

### Dependency Flow

```
@arolariu/components (shared UI)
        ↓ imports
sites/arolariu.ro ←── API calls ──→ sites/api.arolariu.ro
        │                                    ↓
        └── config from ──→ sites/exp.arolariu.ro ←── config from ──┘
```

> **Key principle:** The CV site (`sites/cv.arolariu.ro`) is fully standalone with zero cross-dependencies.

---

## Troubleshooting

| Issue                                                | Solution                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup` fails                                | Confirm Git, Node 24.15.0+ (24.x) or 26+, and npm 11+ are installed, then rerun `npm run setup -- --verbose` for per-phase evidence                                                                                                                                                                                                                 |
| Port 3000 in use                                     | Stop other dev servers or change port: `PORT=3001 npm run dev:website`                                                                                                                                                                                                                                                                              |
| .NET API won't start                                 | Under Aspire, check the dashboard's Health/Console-log tabs — the API waits on SQL, Cosmos, Azurite, and exp before going live (allow ~30s on first boot). Running `npm run dev:api` standalone needs a running container engine, `npm run dev:config-store`, and `npm run dev:exp` started separately, since exp supplies the API's runtime config |
| Python not found                                     | Rerun `npm run setup -- --yes` to install Python 3.12 with consent (required by setup's `python` phase), or install it yourself                                                                                                                                                                                                                     |
| Containers won't start                               | Ensure the selected container engine (Rancher Desktop or Podman Desktop — Docker Desktop is not supported) is running and ports 3000/5000/5002 are free                                                                                                                                                                                             |
| Missing generated TypeScript artifacts               | Rerun `npm run setup`, or explicitly run `npm run generate -- artifacts gql i18n`                                                                                                                                                                                                                                                                   |
| Tests failing                                        | `npm run doctor` diagnoses the _environment_ only (dependencies, toolchains, config) — it never runs tests. Rerun the relevant `npm run test*` command after doctor's evidence rules out an environment cause                                                                                                                                       |
| HTTPS certificate errors                             | See [infra/Local/readme.md](infra/Local/readme.md) for mkcert setup                                                                                                                                                                                                                                                                                 |
| `*.localhost` not resolving (Windows, selfhost mode) | Add entries to `C:\Windows\System32\drivers\etc\hosts` — see selfhost setup docs                                                                                                                                                                                                                                                                    |

---

## Further Reading

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — PR workflow, branch naming, commit conventions
- **[scripts/README.md](scripts/README.md)** — Root tooling command-runtime authoring contract, plus setup/doctor/status implementation
  ownership and output policy
- **[docs/rfc/](docs/rfc/)** — Architecture decisions (RFCs 0xxx=repository/tooling, 1xxx=frontend, 2xxx=backend)
- **[infra/Local/readme.md](infra/Local/readme.md)** — Full selfhost Compose setup guide
- **[AGENTS.md](AGENTS.md)** — AI agent guidance for the monorepo
- **[README.md](README.md)** — Project overview and live service links

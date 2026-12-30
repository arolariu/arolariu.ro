# Development guide

How to set up, run and debug this repository. For branches, commits and pull requests, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Prerequisites

Install Git, Node.js and npm yourself. `npm run setup` prepares everything else and asks before it installs anything system-wide.

| Tool                              | Needed for                                                         |
| --------------------------------- | ------------------------------------------------------------------ |
| Git                               | Cloning the repository                                             |
| Node.js and npm                   | Every command in this guide. Setup never installs or upgrades them |
| .NET SDK                          | The API and the Aspire AppHost                                     |
| Python                            | The `exp` configuration service                                    |
| Rancher Desktop or Podman Desktop | The local databases and selfhost. Docker Desktop is not supported  |

Supported versions are in [AGENTS.md](AGENTS.md#versions). The minimum Python version is in
[`pyproject.toml`](sites/exp.arolariu.ro/pyproject.toml).

## First run

```bash
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro
npm ci
npm run setup
cp sites/exp.arolariu.ro/config.template.json sites/exp.arolariu.ro/config.docker.json
```

Edit `config.docker.json`, which Git ignores:

- Replace the Clerk and JWT placeholders.
- Set `Endpoints:Observability:Telemetry` to an empty string. The API reads any other value as an Azure Monitor connection string, and it
  stops at startup when the value is not one.

Then check the result and start everything:

```bash
npm run doctor
npm run dev
```

- `npm ci` installs the root packages. Setup checks them but never installs them.
- `npm run setup` prepares .NET, Python, the container engine, the website's `.env` and the generated files. It never builds, tests or
  starts anything. Preview it with `npm run setup -- --dry-run`. The [scripts guide](scripts/README.md#setup) lists every flag.
- Aspire and selfhost do not start without `config.docker.json`.
- The first website start can install a local certificate authority. Read [what it changes](infra/Local/readme.md#website-certificate)
  before you start.

## Choose a mode

| Mode                               | Use it for                                    | Start it with                           | After a code change                           |
| ---------------------------------- | --------------------------------------------- | --------------------------------------- | --------------------------------------------- |
| [Aspire](#aspire)                  | Daily work across services                    | `npm run dev`                           | JavaScript and Python reload; restart C# apps |
| [Selfhost](#selfhost)              | Container behavior and parity with production | `npm run dev:selfhost`                  | Rebuild the image                             |
| [Standalone](#standalone-services) | One service on its own                        | `npm run dev:website` and similar       | The service reloads                           |
| [Devcontainer](#devcontainers)     | One project with isolated tools               | **Dev Containers: Reopen in Container** | The server you start reloads                  |

Aspire and selfhost use the container engine that setup saved. To use another one, add `-- --engine rancher` or `-- --engine podman`, or set
`AROLARIU_CONTAINER_ENGINE`. The flag wins over the variable, and the variable wins over the saved choice.

### Aspire

`npm run dev` starts the [AppHost](tooling/README.md). It runs the databases in containers and every application as a native process.

| Resource               | Address                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------- |
| Dashboard              | https://localhost:17080                                                               |
| Website                | https://localhost:3000                                                                |
| API                    | https://localhost:5000 (Swagger UI)                                                   |
| exp                    | http://localhost:5002                                                                 |
| CV                     | http://localhost:4173                                                                 |
| Docs                   | http://localhost:3100                                                                 |
| Status                 | http://localhost:3002                                                                 |
| Local identity service | http://localhost:5011                                                                 |
| SQL Server             | `localhost:8082`                                                                      |
| Cosmos emulator        | `localhost:8081`; the dashboard links to its data explorer                            |
| Azurite                | `localhost:10000` (blobs) and `localhost:10001` (queues); table port in the dashboard |
| Redis                  | `localhost:6379`                                                                      |

Data survives restarts. The first start seeds four test personas. **Reset local data** in the dashboard erases that data and seeds it again,
so read [what it deletes](infra/Local/readme.md#persistent-data-and-explicit-reset) first. Press Ctrl+C to stop everything.

### Selfhost

Selfhost builds images of the website, the API and exp, and runs them with the databases in Compose. Before the first start, point the
endpoints in `config.docker.json` at the Compose network and set `MSSQL_SA_PASSWORD` in your shell. The
[runbook](infra/Local/readme.md#before-the-first-start) explains both.

```bash
npm run dev:selfhost
npm run dev:selfhost:logs
npm run dev:selfhost:stop
```

| Service           | Address                                                       | HTTPS address                  |
| ----------------- | ------------------------------------------------------------- | ------------------------------ |
| Website           | http://localhost:3000                                         | https://website.localhost      |
| API               | http://localhost:5000                                         | https://api.localhost          |
| exp               | http://localhost:5002, editor at `/admin`                     |                                |
| Cosmos emulator   | `localhost:8081`, data explorer at http://localhost:1234      | https://cosmosdb.localhost     |
| Azurite           | `localhost:10000` (blobs), `10001` (queues), `10002` (tables) | https://azurite-blob.localhost |
| SQL Server        | `localhost:8082`                                              |                                |
| Redis             | `localhost:6379`                                              |                                |
| Healthchecks      |                                                               | https://health.localhost       |
| Traefik dashboard | http://localhost:8080                                         | https://traefik.localhost      |

Traefik also uses ports 80 and 443.

### Standalone services

| Command                                             | Address                | Notes                                                                                                                                                        |
| --------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev:website`                               | https://localhost:3000 | Uses `sites/arolariu.ro/.env`. Add `EXP_PROXY_URL=http://localhost:5002` there to read from a local exp                                                      |
| `npm run dev:api`                                   | http://localhost:5000  | Reads its configuration from exp on port 5002 and stops when exp is not running. Needs SQL Server, Cosmos and Azurite                                        |
| `npm run dev:exp`                                   | http://localhost:5002  | Uses the `python` on your `PATH`: activate `sites/exp.arolariu.ro/.venv` first. Reads `config.json`, or `config.template.json` when that file does not exist |
| `npm run dev:cv`                                    | http://localhost:5173  | No dependencies                                                                                                                                              |
| `npm run dev:status`                                | http://localhost:5174  | No dependencies                                                                                                                                              |
| `npm run dev:docs`                                  | http://localhost:3100  | Extracts the reference documentation first. The [docs guide](sites/docs.arolariu.ro/README.md) has a prose-only preview                                      |
| `npm run dev:components`                            |                        | Rebuilds the component library on change                                                                                                                     |
| `npm run storybook --workspace packages/components` | http://localhost:6006  | Shows the components                                                                                                                                         |

### Devcontainers

Open the checkout in VS Code, run **Dev Containers: Reopen in Container**, and choose a definition:

| Definition                                                         | Contains                                                  |
| ------------------------------------------------------------------ | --------------------------------------------------------- |
| [`exp`](.devcontainer/exp/devcontainer.json)                       | Python environment, pytest and Ruff                       |
| [`api`](.devcontainer/api/devcontainer.json)                       | .NET SDK and restored API projects                        |
| [`website`](.devcontainer/website/devcontainer.json)               | Website packages, license manifest and Next.js types      |
| [`components`](.devcontainer/components/devcontainer.json)         | Library packages, unit tests and Storybook                |
| [`cv-docs-status`](.devcontainer/cv-docs-status/devcontainer.json) | Packages of the three sites and a prose-only docs preview |

- A devcontainer holds one project's tools, not the stack. It has no container engine and no databases. Do not run `npm run setup`,
  `npm run dev` or root-wide generators in it.
- Creating the container installs the dependencies; reopening it does not. After you change a dependency file, run the definition's hook
  again, for example `bash /workspaces/arolariu.ro/.devcontainer/exp/postCreate.sh`.
- For Podman, set `dev.containers.dockerPath` in the host's VS Code settings. Podman on a Linux host that enforces SELinux is not supported;
  use Rancher Desktop there.
- Use a normal clone. A linked worktree keeps its Git data outside the container, and the hook stops.
- Use one definition per checkout at a time. Each has its own dependency volumes and a committed feature lockfile.
- When you add an npm workspace, update the volume mounts and the hook's mount list in every Node definition. The contract tests compare
  them with the workspace list.
- Playwright browsers are not included. Install only the one you need.

## Common commands

```bash
npm run build                        # every project; build:website, build:api and so on for one
npm run test:unit                    # every unit suite; test:api, test:exp and so on for one project
npm run test:website                 # the website's unit, Playwright and Storybook checks
npm run test:e2e:backend             # Newman; needs E2E_TEST_AUTH_TOKEN and targets production unless E2E_TEST_ENVIRONMENT is local or aspire
npm run lint                         # ESLint, svelte-check, dotnet format and build, Ruff
npm run format                       # rewrites files
npm run generate -- artifacts i18n   # website license manifest and missing translation keys
npm run docs:assemble                # reference documentation
```

The [scripts guide](scripts/README.md) covers flags, exit codes and JSON output.

## Environment variables

The API and the website read most settings from the [exp service](sites/exp.arolariu.ro/README.md). You maintain these files yourself, and
Git ignores all of them:

| File                                       | Used by                                     | Created by                                                           |
| ------------------------------------------ | ------------------------------------------- | -------------------------------------------------------------------- |
| `sites/exp.arolariu.ro/config.docker.json` | exp in Aspire and selfhost                  | You, from `config.template.json`                                     |
| `sites/arolariu.ro/.env`                   | The website, and the selfhost image build   | `npm run setup`, which adds missing values and keeps existing ones   |
| `infra/Local/Frontend/.env`                | The selfhost website container              | You, see the [runbook](infra/Local/readme.md#before-the-first-start) |
| `.arolariu/tooling.local.json`             | Every command that needs a container engine | `npm run setup`                                                      |

| Variable                                                | Purpose                                                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `SITE_ENV`, `SITE_NAME`, `SITE_URL`                     | Website identity. Setup writes the local defaults                                                           |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | A matching Clerk pair. Leave both out only for a standalone local website, where Clerk can run without keys |
| `EXP_PROXY_URL`                                         | Address of exp for the API and the website. Aspire, selfhost and `npm run dev:api` set it                   |
| `INFRA`                                                 | `local`, `proxy` or `azure`. The API does not start without one of them; the local commands set it          |
| `MSSQL_SA_PASSWORD`                                     | SQL Server password for selfhost. Set it in the shell that starts selfhost, not in a `.env` file            |
| `AROLARIU_CONTAINER_ENGINE`                             | `rancher` or `podman`                                                                                       |

- With exp running, the website takes its Clerk secret key from the file that exp reads, and the value must not be blank. Aspire and
  selfhost use `config.docker.json`; `npm run dev:exp` uses `config.json`, or the template when that file does not exist.
- Setup asks for a Clerk key only when `sites/arolariu.ro/.env` has no line for it. An empty line counts as present.
- `npm run generate:env` overwrites the root `.env` and `sites/arolariu.ro/.env`. You do not need it after setup.

## Checking your environment

`npm run doctor` reports what is missing or misconfigured on your machine and suggests a fix for each finding. It changes nothing and does
not build or test code. Run it first when a command fails for no obvious reason. `npm run status` shows an overview of the repository. The
[scripts guide](scripts/README.md#doctor) describes both.

## Debugging

In VS Code, choose a configuration in **Run and Debug**; [.vscode/README.md](.vscode/README.md) describes each one. The full-stack
configurations start the AppHost with debuggers for .NET, Node.js and Python. In Visual Studio, open `arolariu.slnx`, make
`tooling/src/AppHost/AppHost.csproj` the startup project and press F5.

| To debug                       | Do this                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Website server code            | Attach with **Attach to Next.js (Aspire)**. The website's inspector listens on port 9229, under Aspire and standalone |
| The website in a browser       | **Next.js: Debug Client-Side (Edge)**                                                                                 |
| The API on its own             | **API only (standalone)**, with exp running                                                                           |
| exp on its own                 | **Python: exp FastAPI Debug**                                                                                         |
| A .NET process that is running | **Attach to running .NET process**                                                                                    |
| AppHost startup or seeding     | Use the breakpoint symbols in the [tooling guide](tooling/README.md#development-and-debugging)                        |

Under Aspire, C# changes need a resource restart or the debugger's Hot Reload.

## Troubleshooting

| Problem                                              | What to do                                                                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup` fails                                | Read the evidence below the failed phase. `npm run setup -- --verbose` also shows the commands                                      |
| "exp source config not found"                        | Create `config.docker.json`; see [First run](#first-run)                                                                            |
| Generated files or translations are missing          | Run `npm run generate -- artifacts i18n`                                                                                            |
| A port is in use                                     | Run `npm run doctor`, then stop the other process. A standalone website can move: `PORT=3001 npm run dev:website`                   |
| The debugger does not attach to Next.js              | Check that the website is running and that nothing else uses port 9229                                                              |
| A database client rejects the SQL Server certificate | The local container has no trusted certificate. Turn off mandatory encryption and trust the server certificate, as the AppHost does |
| `https://*.localhost` does not open                  | See [selfhost HTTPS](infra/Local/readme.md#https)                                                                                   |

### A resource is unhealthy

Start with the first unhealthy resource in the dashboard, because later ones wait for it. Open its console log, then its check:

| Resource               | Check                                | Covers                                                                   |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| `mssql`                | `SELECT 1`                           | SQL Server accepts connections                                           |
| `storage`              | Creates the containers and queues    | Azurite accepts requests                                                 |
| `local-bootstrap`      | Must exit with code 0                | The databases are seeded                                                 |
| `exp`                  | `http://localhost:5002/api/ready`    | The service runs. `keysLoaded` is 0 when it could not read its file      |
| `local-identities`     | `http://localhost:5011/health`       | The identity service runs                                                |
| `api`                  | `https://localhost:5000/health`      | SQL Server, Cosmos, Blob storage and exp                                 |
| `website`              | `https://localhost:3000/api/health/` | The website, exp and the API. Without the final slash you get a redirect |
| `cv`, `docs`, `status` | `/`                                  | The development server answers                                           |

### The AppHost stops at startup

1. Read the first error in the terminal. The exp configuration is generated before the dashboard exists, so its errors appear only there.
2. Run `npm run doctor`. It reports a missing `config.docker.json` and missing AppHost parameters by name. `npm run setup` creates the
   parameters.
3. Restore the packages with `dotnet restore arolariu.slnx`.
4. If the error points at old build output, delete `tooling/src/AppHost/bin` and `tooling/src/AppHost/obj` and start again.

### The container engine is not available

Start the engine and wait until it is ready. Then check that the command line reaches the one you selected:

```bash
docker version           # Rancher Desktop
podman --version         # Podman Desktop
podman compose version   # Podman's Compose provider
```

[Container engines](infra/Local/readme.md#container-engines) lists the settings each one needs. VS Code must find the same command, so start
it from a shell where these work.

### A new resource cannot bind its port

Aspire puts a proxy in front of most endpoints. An application that binds a fixed port itself, as Docusaurus does, collides with that proxy.
Declare its endpoint with `isProxied: false`, or let Aspire choose the port and read it from the dashboard.

### The dashboard shows no telemetry

The dashboard receives OpenTelemetry data on port 21030 (gRPC) and port 21031 (HTTP). The API exports over gRPC. exp and the website export
over HTTP, and the AppHost points exp at the HTTP port. Check the resource's console log for exporter errors. Then compare its
`OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_PROTOCOL` values with the protocol it uses.

### A certificate is not trusted

| Address                    | Certificate                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Dashboard and API (Aspire) | The ASP.NET Core development certificate. Setup creates and trusts it; `dotnet dev-certs https --trust` does it again |
| Website                    | A certificate from your local mkcert authority; see [Website certificate](infra/Local/readme.md#website-certificate)  |
| `*.localhost` (selfhost)   | A mkcert certificate that Traefik serves; see [selfhost HTTPS](infra/Local/readme.md#https)                           |

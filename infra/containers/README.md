# Container Images for arolariu.ro

This directory contains the Dockerfiles that build from the repository root. `npm run containers:build` and `containers:run` use all four;
the `infra/Local` selfhost stacks use the frontend, backend, and exp files; and CI builds the website image from `Dockerfile.frontend`. CI
builds the API and exp images from `sites/api.arolariu.ro/Dockerfile` and `sites/exp.arolariu.ro/Dockerfile` instead. CV deploys to Azure
Static Web Apps, and the status and docs sites have no Dockerfile.

## Features

All Dockerfiles include:

- ✅ **Multi-stage builds** for optimized image size
- ✅ **Non-root users** for security
- ✅ **Health checks** for container orchestration
- ✅ **OCI-compliant labels** for container metadata
- ✅ **Proper signal handling** (dumb-init in the frontend, CV, and exp images; the backend runs `dotnet` directly as PID 1)
- ✅ **Layer caching optimization** for faster builds
- ✅ **Security hardening** with minimal attack surface
- ✅ **Alpine-based images** where possible

## Available Files

| File                  | Site            | Technology            | Port | Base Image                |
| --------------------- | --------------- | --------------------- | ---- | ------------------------- |
| `Dockerfile.frontend` | arolariu.ro     | Next.js 16 + React 19 | 3000 | node:24-alpine            |
| `Dockerfile.backend`  | api.arolariu.ro | .NET 10 ASP.NET Core  | 8080 | dotnet/aspnet:10.0-alpine |
| `Dockerfile.cv`       | cv.arolariu.ro  | SvelteKit + serve     | 3000 | node:24-alpine            |
| `Dockerfile.exp`      | exp.arolariu.ro | FastAPI + Uvicorn     | 8080 | python:3.12-slim          |

## Build Context

**Important:** All Dockerfiles are designed to be built from the **repository root**, not from the `infra/containers` directory or
individual site directories.

```bash
# Correct: from repository root
npm run containers:build -- --engine rancher --target frontend

# Wrong: a direct engine build that uses infra/containers as its context
cd infra/containers && docker build -f Dockerfile.frontend .  # ❌ context lacks package.json and sites/
```

## Local engine-aware builds

Docker Desktop is deprecated for this repository. Use Rancher Desktop or Podman Desktop:

```powershell
npm run containers:build -- --engine rancher --target frontend
npm run containers:build -- --engine podman --target backend
npm run containers:run -- --engine rancher --target frontend
npm run containers:run -- --engine podman --target backend
```

The helper builds from the repository root and routes build/run commands through the selected runtime adapter.

Podman image and Compose build commands select Docker image format explicitly so `HEALTHCHECK` survives serialization. Direct Podman builds
must also use `--format docker`.

Build contexts exclude environment files, private exp configuration, package-feed configuration, key material and nested build/dependency
artifacts. The website recipe installs the published `@arolariu/components` tarball pinned in `sites/arolariu.ro/package.json` (it copies
only the `packages/components` workspace manifest), so local component-library changes are not included; it preserves the complete Next.js
standalone hierarchy. Only public website values are build arguments: `SITE_ENV`, `SITE_NAME`, `SITE_URL`, and
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`. `containers:build --target frontend` reads them from exp (`EXP_PROXY_URL` is required, the label comes
from `SITE_ENV` and defaults to `DEVELOPMENT`), `dev:selfhost` reads them from the selfhost exp, and CI reads them with
`node scripts/cli.ts exp env`. No dotenv file or build secret is read, and private values are never passed to the compiler. The image has no
`scripts/` directory, so its recipe runs the launcher-free `npm run build:next` instead of `npm run build`, which wraps it in the exp
launcher.

Frontend `containers:run` reads nothing from disk: it starts the container with only `INFRA=local` and
`EXP_PROXY_URL=http://host.docker.internal:5002` (start that exp with `npm run dev:exp` or `containers run --target exp`), and the website
fetches every private value from it at startup. The exp seeded from `config.local.example.json` answers with host-side endpoints such as
`https://localhost:5000`, which inside the container points back at the container itself, so this run mode proves configuration loading but
not API calls; use `dev:selfhost` or Aspire for a container-reachable backend. Exp `containers:run` requires
`sites/exp.arolariu.ro/config.local.json`, mounts it read-only as the seed file (`EXP_SEED_FILE`) and points
`EXP_APPCONFIG_CONNECTION_STRING` at the local App Configuration emulator on the host (`host.docker.internal:8483`; start it with
`npm run dev:config-store`; verified from a container on Rancher Desktop for Windows against the loopback-published port, not verified on
Podman, where `host.docker.internal` may not resolve, and not a supported route on native Linux). The seed file is not copied into an image.
Runtime configuration is never passed as environment variables: the website and API read it from exp.

Use the package feeds configured for your environment. The image helper accepts `AROLARIU_CONTAINER_NPM_CONFIG`,
`AROLARIU_CONTAINER_PIP_CONFIG` and `AROLARIU_CONTAINER_NUGET_CONFIG` as paths to private feed-policy files. The corresponding build secret
IDs are `npm_config`, `pip_config` and `nuget_config`, mounted only during dependency installation. Direct builds can pass
`--secret id=<id>,src=<file>`. Do not copy these files into the context. A Windows remote Podman build may reject secret-mount temporary
paths; run the same build natively inside the existing Podman guest rather than changing engine, disabling TLS or using a fallback registry.

The repository `.npmrc` is excluded from build contexts too, so the recipes pass `--engine-strict` to `npm ci` directly. A build on a cached
Node base below `engines.node` (`^24.15.0 || >=26.0.0`) fails with `EBADENGINE` until the base is refreshed, for example with `--pull`.

## Build Commands

### Frontend (arolariu.ro)

```bash
npm run containers:build -- --engine rancher --target frontend
npm run containers:run -- --engine rancher --target frontend
```

### Backend (api.arolariu.ro)

```bash
npm run containers:build -- --engine podman --target backend
npm run containers:run -- --engine podman --target backend

# CI owns tests; image recipes only restore/build/publish.
# Build the optional security-scanning input stage:
podman build --format docker -f infra/containers/Dockerfile.backend --target=security-scan -t arolariu-backend-scan .
```

### CV Site (cv.arolariu.ro)

```bash
npm run containers:build -- --engine rancher --target cv
npm run containers:run -- --engine rancher --target cv
```

### Experimentation Service (exp.arolariu.ro)

```bash
npm run containers:build -- --engine rancher --target exp
npm run containers:run -- --engine rancher --target exp
```

## Build Arguments

### Common Build Arguments

The frontend, backend, and CV Dockerfiles declare these arguments; `Dockerfile.exp` declares no build arguments.

| Argument     | Description                     | Default   |
| ------------ | ------------------------------- | --------- |
| `COMMIT_SHA` | Git commit SHA for traceability | `unknown` |
| `BUILD_DATE` | ISO 8601 build timestamp        | -         |
| `VERSION`    | Semantic version                | `1.0.0`   |

### Frontend-Specific

| Argument                            | Description                                                                  | Default   |
| ----------------------------------- | ---------------------------------------------------------------------------- | --------- |
| `NODE_VERSION`                      | Node.js major version                                                        | `24`      |
| `AZURE_TENANT_ID`                   | Azure AD tenant ID                                                           | -         |
| `AZURE_SUBSCRIPTION_ID`             | Azure subscription ID                                                        | -         |
| `AZURE_CLIENT_ID`                   | Azure managed identity client ID                                             | -         |
| `INFRA`                             | Infrastructure type                                                          | `unknown` |
| `SITE_ENV`                          | `PRODUCTION` or `DEVELOPMENT`; baked into the bundle and required at startup | -         |
| `SITE_URL`                          | Public site URL; baked into the bundle                                       | -         |
| `SITE_NAME`                         | Public site host name; baked into the bundle                                 | -         |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Public Clerk key inlined into the client bundle                              | -         |
| `TIMESTAMP`                         | Build timestamp                                                              | -         |

### Backend-Specific

| Argument                | Description                      | Default                   |
| ----------------------- | -------------------------------- | ------------------------- |
| `DOTNET_VERSION`        | .NET SDK/runtime version         | `10.0`                    |
| `BUILD_CONFIGURATION`   | Build configuration              | `Release`                 |
| `API_NAME`              | API service name                 | `arolariu-backend-api`    |
| `API_URL`               | API base URL                     | `https://api.arolariu.ro` |
| `AZURE_TENANT_ID`       | Azure AD tenant ID               | -                         |
| `AZURE_SUBSCRIPTION_ID` | Azure subscription ID            | -                         |
| `AZURE_CLIENT_ID`       | Azure managed identity client ID | -                         |
| `INFRA`                 | Infrastructure type              | `unknown`                 |

## Environment Variables (Runtime)

### Frontend

Public configuration is supplied by CI as Docker build arguments that the workflow reads from exp: each job runs
`node scripts/cli.ts exp env --label "$SITE_ENV" --format github-env >> "$GITHUB_ENV"` after the Azure login, and `docker build` passes
`SITE_ENV`, `SITE_URL`, `SITE_NAME`, and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` from there. `COMMIT_SHA` and `TIMESTAMP` describe the build and
stay workflow inputs. Cloud builds do not generate or mount a website `.env`, and no GitHub secret or variable carries a website
configuration value; the Azure sign-in identifiers (`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_CLIENT_ID`) and the registry address
remain secrets. A transient exp failure (a timeout, `429`, or `5xx`) is retried twice, two seconds apart; any other failure fails the job
immediately.

#### Configuring the public build values in exp

The workflow keeps only `EXP_PROXY_URL=https://exp.arolariu.ro` and `SITE_ENV` (the label: `PRODUCTION` for production dispatches, otherwise
`DEVELOPMENT`) in its global `env` block. Both labels of the cloud store must hold `Site:Environment`, `Site:Name`, `Site:Url`, and
`Auth:Clerk:PublishableKey`; `Site:Environment` must equal its label (case-insensitively), and the publishable key must pair with the Clerk
secret stored under the same label. A missing, blank, or multi-line value fails the job before the image is built.

The CI identity that `Azure/login` signs in with must be in exp's `EXP_CALLER_INFRA_IDS`, because `exp env` authenticates with that Azure
CLI session. After the first successful `development` and `production` dispatches, delete the `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
environment secrets in GitHub (**Settings > Environments**); the workflow no longer reads them.

The existing Next.js `instrumentation.register()` hook awaits `initializeRuntimeEnvironmentConfiguration()` before requests are served. That
method fetches the complete exp runtime document using the PRODUCTION or DEVELOPMENT label selected by `SITE_ENV`; missing or unsupported
environments are rejected. Server-side reads use the initialized document, and runtime configuration is applied to the Node process without
logging values.

Every mode uses exp and none substitutes a dotenv value for it. If exp is unreachable, exceeds its deadline, or returns an invalid document,
the website fails startup rather than silently substituting defaults. Set `INFRA=local` when using a local Azure identity to access other
resources; both startup and subsequent config reads then retain local exp routing.

Feature flags (`website.commander.enabled`, `website.web-vitals.enabled`) are read through exp's per-key TTL cache, so a change made in exp
appears once the cached value expires instead of on every request; exp caches its own reads for the same interval, so a change reaches a
page within up to twice it (600 seconds by default). If exp cannot supply a flag, the last known value for that flag is used, and a flag
that was never fetched is off; the website has no built-in flag defaults.

The container keeps the standard `node server.js` entrypoint. Private values are not baked into image layers. Restarting the Node server
reloads changed private configuration from exp.

Cloud bootstrap gives token acquisition its own 30-second abort signal. Each exp HTTP attempt has a fresh 30-second deadline starting only
after request credentials are available; managed-identity cold-start latency does not consume the exp request budget. If that HTTP deadline
expires, bootstrap retries up to twice with a one-second pause between attempts (at most 92 seconds for HTTP attempts and pauses).
Authentication failures, HTTP error responses, and invalid documents are not retried. Ordinary per-key reads retain their 10-second cloud
deadline; local bootstrap makes a single two-second attempt and then fails startup.

Retries happen inside initialization because Next.js caches the instrumentation registration promise, including a rejected promise. An
exhausted bootstrap remains a startup failure; restarting/replacing that Node worker is required to attempt initialization again. Cloud
failures identify `stage=authentication` or `stage=http`, elapsed time, known SDK/network error identifiers, and whether a managed-identity
endpoint was configured. Provider messages, tokens, endpoint values, and private configuration are never included in these errors.

The build workflow runs a bounded startup smoke test on the final image before publishing it. It uses the image's normal entrypoint and
runner-stage environment (without setting `SITE_ENV` or private variables), plus a local exp fixture. The test checks the requested exp
label and the application's health report, proving the build-time environment survives into runtime instrumentation. Run it on a Linux
Docker host after building an image:

```bash
node sites/arolariu.ro/tests/container/runtime-configuration.smoke.mjs <image> PRODUCTION
```

The smoke also exercises the real bundled Azure SDK against a loopback App Service-shaped managed-identity endpoint, checking the selected
client ID, token audience and Authorization handoff. A delayed valid token response covers managed-identity cold-start latency. Only the
external identity and exp services are controlled; the normal server entrypoint remains unchanged. The fixtures and test containers are
temporary; no real Azure credentials are used.

The process environment carries only the build inputs, the exp address, and the Clerk secret. Every other value is read from exp by key, so
there is no variable to set for it:

| Process environment variable        | Description                                                                                 | Required |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | -------- |
| `SITE_ENV`                          | Public build input: PRODUCTION or DEVELOPMENT                                               | Yes      |
| `SITE_URL` / `SITE_NAME`            | Public site metadata from exp's build-time document                                         | Build    |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Public Clerk key from exp's build-time document                                             | Build    |
| `CLERK_SECRET_KEY`                  | Set by the website at startup from exp's `Auth:Clerk:SecretKey`; Clerk's SDK reads it there | Runtime  |
| `EXP_PROXY_URL`                     | Optional exp URL override, including bare-metal local exp                                   | No       |

| exp key (run-time document)                        | Description                                         | Required |
| -------------------------------------------------- | --------------------------------------------------- | -------- |
| `Auth:Clerk:SecretKey`                             | Clerk secret; mirrored into `CLERK_SECRET_KEY` only | Yes      |
| `Auth:JWT:Secret`                                  | JWT signing secret                                  | Yes      |
| `Auth:JWT:Issuer` / `Auth:JWT:Audience`            | JWT metadata                                        | Yes      |
| `Endpoints:Service:Api` / `Endpoints:Storage:Blob` | Service endpoints                                   | Yes      |
| `Communication:Email:ApiKey`                       | Email key; an explicitly empty value disables email | Yes      |

### Backend

The exp service is the only source of backend configuration values: the API fetches every key from it at startup and refreshes them every
five minutes. The image's `appsettings.json` holds only logging levels, `AllowedHosts`, and the static `/terms` text. The backend build
arguments only set overridable `ENV` defaults.

| Variable                 | Description                                                                                                                     | Required |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `INFRA`                  | `azure`, `proxy`, or `local`; the image default `unknown` stops startup                                                         | Yes      |
| `EXP_PROXY_URL`          | exp URL override                                                                                                                | No       |
| `AZURE_CLIENT_ID`        | Unless `EXP_PROXY_URL` is set: present selects `https://exp.arolariu.ro` with Entra ID, absent selects `http://exp`             | No       |
| `ASPNETCORE_ENVIRONMENT` | Names the host environment (logging, developer pages); no environment file is shipped and exp values win; default `Development` | No       |

### CV Site

| Variable | Description | Default   |
| -------- | ----------- | --------- |
| `PORT`   | Server port | `3000`    |
| `HOST`   | Server host | `0.0.0.0` |

`serve` always listens on port 3000 (`-l 3000`); `PORT` and `HOST` are informational, and overriding them has no effect.

## Multi-Architecture Builds

For building multi-architecture images (amd64/arm64):

Use the engine-native multi-architecture build workflow for the selected runtime. For local development, prefer the
`npm run containers:build -- --engine <rancher|podman>` wrapper; publishing multi-architecture images remains a release pipeline concern.

## Health Checks

Each Dockerfile declares a `HEALTHCHECK`, which Docker-compatible engines and Docker Compose run (Podman keeps it only with the Docker image
format described above). Kubernetes and Azure Container Apps do not read it; configure their own probes against these endpoints.

| Container | Endpoint                       | Interval | Timeout | Start Period |
| --------- | ------------------------------ | -------- | ------- | ------------ |
| Backend   | `GET /health` (port 8080)      | 30s      | 10s     | 30s          |
| Frontend  | `GET /api/health/` (port 3000) | 30s      | 10s     | 30s          |
| CV        | `GET /` (port 3000)            | 30s      | 10s     | 10s          |
| Exp       | `GET /api/health` (port 8080)  | 30s      | 5s      | 10s          |

## Security

### Non-Root Users

| Container | User        | UID  | Group      | GID  |
| --------- | ----------- | ---- | ---------- | ---- |
| Frontend  | `nextjs`    | 1001 | `nodejs`   | 1001 |
| Backend   | `appuser`   | 1001 | `appgroup` | 1001 |
| CV        | `sveltekit` | 1001 | `nodejs`   | 1001 |
| Exp       | `app`       | 1001 | `app`      | 1001 |

### Image Hardening

- Alpine-based frontend, backend, and CV images; exp uses `python:3.12-slim`
- Non-root runtime users (UID/GID 1001); the backend user has no login shell
- Multi-stage builds keep SDKs and build tools out of runtime images

The images do not themselves enforce a read-only root filesystem, dropped capabilities, or SUID/SGID removal, and every runtime image
includes `/bin/sh`, which the shell-form health checks use.

### Vulnerability Scanning

```bash
# Scan with Trivy
trivy image arolariu-frontend:latest
trivy image arolariu-backend:latest
trivy image arolariu-cv:latest

# Scan with Grype
grype arolariu-frontend:latest
grype arolariu-backend:latest

# Build security scan stage (backend only)
podman build --format docker -f infra/containers/Dockerfile.backend --target=security-scan -t scan .
```

## Compose Stacks

The maintained multi-container definitions are the selfhost Compose files under `infra/Local`: `Storage` (including the profile-gated exp
service), `Backend`, and `Frontend`. Start them with `npm run dev:selfhost -- --engine <rancher|podman>`; see the
[local environment guide](../Local/readme.md).

A hand-written Compose file must supply what those files do:

- Frontend build arguments `SITE_ENV` (`PRODUCTION` or `DEVELOPMENT`), `SITE_URL`, `SITE_NAME`, and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`,
  read from exp's build-time document (`node scripts/cli.ts exp env --format build-args`); there is no build secret for them. These values
  are baked into the bundle, so a runtime-only `SITE_ENV` cannot replace them.
- `INFRA=local` and `EXP_PROXY_URL=http://exp:8080` on both applications. The backend image default `INFRA=unknown` stops API startup, and
  without the override both applications target `http://exp` on port 80 while exp listens on 8080.
- An exp service built from `Dockerfile.exp` with `sites/exp.arolariu.ro/config.local.json` mounted read-only as `EXP_SEED_FILE`, and an App
  Configuration emulator service (`mcr.microsoft.com/azure-app-configuration/app-configuration-emulator`) that
  `EXP_APPCONFIG_CONNECTION_STRING` points at. See `infra/Local/Storage/docker-compose.yml` for the exact settings.
- A frontend probe on `/api/health/`: with `trailingSlash: true`, `/api/health` answers with a 308 redirect, which `curl -f` treats as
  success.

## Troubleshooting

### Build Fails with "file not found"

Ensure you're building from the repository root, not from a subdirectory.

### Health Check Fails

1. Check container logs: `containers:run` streams them in the foreground; for the selfhost exp, API, and website containers, use
   `npm run dev:selfhost:logs -- --engine rancher` or `npm run dev:selfhost:logs -- --engine podman`
2. Verify the application started correctly
3. Probe the image's endpoint manually: backend `curl http://localhost:5000/health`, frontend `curl http://localhost:3000/api/health/`, exp
   `curl http://localhost:5002/api/health`, or CV `curl http://localhost:4173/`

### Large Image Size

1. Use `docker image inspect` with Rancher or `podman image inspect` with Podman to check layer sizes
2. Ensure multi-stage build is being used
3. Check for unnecessary files in build context (add to `.dockerignore`)

### Permission Denied Errors

The containers run as non-root users. Ensure mounted volumes have correct permissions:

```bash
# Fix permissions for mounted volumes
sudo chown -R 1001:1001 /path/to/volume
```

## Related Documentation

- [Azure Bicep Infrastructure](../Azure/Bicep/)
- [GitHub Actions Workflows](../../.github/workflows/)
- [Site-specific Dockerfiles](../../sites/)
- Use multi-stage builds to exclude build tools from production images

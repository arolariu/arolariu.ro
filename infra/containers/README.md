# Container images

The Dockerfiles here build the website, API, CV and exp images from the repository root. `npm run containers:build` and the
[selfhost stack](../Local/readme.md#selfhost) use them. CI builds the website image from `Dockerfile.frontend`, but it builds the API and
exp images from the Dockerfiles in their own project directories. The status and documentation sites have no image.

| File                  | Application                          | Container port | Host port | User        |
| --------------------- | ------------------------------------ | -------------- | --------- | ----------- |
| `Dockerfile.frontend` | Website, Next.js standalone server   | 3000           | 3000      | `nextjs`    |
| `Dockerfile.backend`  | API, ASP.NET Core                    | 8080           | 5000      | `appuser`   |
| `Dockerfile.cv`       | CV site, static files behind `serve` | 3000           | 4173      | `sveltekit` |
| `Dockerfile.exp`      | exp, FastAPI on Uvicorn              | 8080           | 5002      | `app`       |

The host port is the one that `npm run containers:run` publishes. Every image is built in several stages, so build tools stay out of the
final image, and runs as UID and GID 1001.

## Build and run

```bash
npm run containers:build -- --target frontend
npm run containers:run -- --target frontend
```

`--target` is `frontend`, `backend`, `cv` or `exp`. Add `--engine rancher` or `--engine podman` to override the saved engine. The image is
tagged `arolariu-<target>`.

- **frontend** needs `sites/arolariu.ro/.env` at run time. The helper passes the values through the environment, not on the command line.
- **backend** stops at startup when it cannot reach exp, and `containers:run` starts it alone. Use selfhost for a working API.
- **cv** serves the static pages only. The CV site's JSON API runs separately in Azure Static Web Apps.
- **exp** needs `sites/exp.arolariu.ro/config.docker.json`, which it mounts read-only.

To build without the helper, use the repository root as the context. With Podman, also add `--format docker`; its default format drops the
health check:

```bash
podman build --format docker -f infra/containers/Dockerfile.backend -t arolariu-backend .
```

CI runs the tests. The Dockerfiles only restore, build and publish.

## Build inputs

`.dockerignore` keeps environment files, exp configuration, package-feed configuration, keys, installed packages and build output out of the
build context.

The website image installs the published `@arolariu/components` package that `sites/arolariu.ro/package.json` pins. Local changes to the
component library are not included.

### Arguments

| Argument                                                               | Images                | Purpose                                                                                         |
| ---------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------- |
| `COMMIT_SHA`, `BUILD_DATE`, `VERSION`                                  | frontend, backend, cv | Image labels and build metadata                                                                 |
| `NODE_VERSION`                                                         | frontend, cv          | Node.js major version of the base image                                                         |
| `DOTNET_VERSION`, `BUILD_CONFIGURATION`                                | backend               | .NET version and build configuration                                                            |
| `SITE_ENV`, `SITE_URL`, `SITE_NAME`                                    | frontend              | Built into the website. `SITE_ENV` is `PRODUCTION` or `DEVELOPMENT`, and the server requires it |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`                                    | frontend              | Built into the browser bundle                                                                   |
| `TIMESTAMP`                                                            | frontend              | Build time                                                                                      |
| `INFRA`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_CLIENT_ID` | frontend, backend     | Default environment variables, which you can override at run time                               |
| `API_NAME`, `API_URL`                                                  | backend               | Default environment variables for the API's name and address                                    |

`Dockerfile.exp` takes no arguments. A `SITE_*` value is fixed when the image is built, so setting it at run time has no effect.

### Secrets

| Secret ID      | Set it with                               | Purpose                                                          |
| -------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| `npm_config`   | `AROLARIU_CONTAINER_NPM_CONFIG`           | npm feed configuration for the website and CV images             |
| `nuget_config` | `AROLARIU_CONTAINER_NUGET_CONFIG`         | NuGet feed configuration for the API image                       |
| `pip_config`   | `AROLARIU_CONTAINER_PIP_CONFIG`           | pip feed configuration for the exp image                         |
| `website_env`  | The helper, from `sites/arolariu.ro/.env` | `NEXT_PUBLIC_*` values for the website build; others are ignored |

Each variable holds the path of a file. A secret is mounted only for the step that needs it and is not stored in the image. In a direct
build, pass `--secret id=<id>,src=<file>`.

## Runtime configuration

### Website

- Before it serves requests, the server loads its private settings from exp, using the label that `SITE_ENV` selects. Restart it to read
  changed settings.
- In Azure, the server does not start when that fails. The error names the stage (`authentication` or `http`) and the elapsed time. The
  identity token has 30 seconds. Each request to exp also has 30 seconds, and only a timeout is retried, twice at most.
- Everywhere else, an unreachable exp is not an error. The server keeps the values from its environment.
- `EXP_PROXY_URL` overrides the address of exp. `INFRA=local` keeps the local address even when an Azure identity is configured.

In CI, the Clerk publishable key is a GitHub environment secret named `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, with one value per environment.
CI also starts the finished image before it publishes it. To run the same check on a Linux Docker host:

```bash
node sites/arolariu.ro/tests/container/runtime-configuration.smoke.mjs <image> PRODUCTION
```

### API

| Variable                 | Purpose                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `INFRA`                  | Required: `azure`, `proxy` or `local`. The image's default, `unknown`, stops startup         |
| `EXP_PROXY_URL`          | Address of exp                                                                               |
| `AZURE_CLIENT_ID`        | Without `EXP_PROXY_URL`: when set, the API uses exp in Azure; when not, it uses `http://exp` |
| `ASPNETCORE_ENVIRONMENT` | Selects `appsettings.<environment>.json`. The default is `Development`                       |

### CV

`serve` always listens on port 3000. `PORT` and `HOST` have no effect.

## Health checks

| Image    | Path           |
| -------- | -------------- |
| frontend | `/api/health/` |
| backend  | `/health`      |
| cv       | `/`            |
| exp      | `/api/health`  |

Keep the final slash on the website path: without it the server answers with a redirect, which `curl -f` counts as success.

## Your own Compose file

Copy what the files in [`infra/Local`](../Local) do:

- Pass `SITE_ENV`, `SITE_URL`, `SITE_NAME` and the `website_env` secret to the website build.
- Set `INFRA=local` and `EXP_PROXY_URL=http://exp:8080` on the website and the API. Without the second one, both look for exp on port 80.
- Mount `config.docker.json` read-only into exp.
- Probe exp on `/api/ready` if you need to know that its configuration loaded. `/api/health` only shows that it runs.

## Troubleshooting

| Problem                                    | Cause and fix                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `COPY` fails with "file not found"         | The build context is not the repository root                                           |
| `npm ci` fails with `EBADENGINE`           | The cached Node.js base image is too old for `engines.node`. Build again with `--pull` |
| A Podman image has no health check         | It was built without `--format docker`                                                 |
| Podman on Windows rejects a secret's path  | Run the same build inside the Podman machine                                           |
| The API container exits at startup         | It cannot reach exp, or `INFRA` is not set                                             |
| The website container exits at startup     | Read the error: `SITE_ENV` was not set at build time, or a setting is missing in exp   |
| A code change does not show up in selfhost | Compose reuses the image. [Rebuild it](../Local/readme.md#troubleshooting)             |

# cv.arolariu.ro

The CV site of Alexandru-Razvan Olariu, live at <https://cv.arolariu.ro>. It is a prerendered SvelteKit site with one JSON endpoint, hosted
on Azure Static Web Apps. It imports no other package from this repository.

## Develop

Run these from the repository root. The [development guide](../../DEVELOPMENT.md) covers setup and ports.

```bash
npm run dev:cv      # development server
npm run build:cv    # production build of the pages, into build/static
npm run test:cv     # unit tests
npm run format:cv   # Prettier
```

`npm run preview` in this folder serves the last build. The preview server and the container image serve static files only, so they do not
answer `/rest/json`.

## JSON API

`/rest/json` returns the CV as JSON. It accepts `format=resume`, `format=minimal`, `section=<name>` and `pretty=true`.

- `src/lib/api/cv-json.ts` handles the request. `api/` wraps it as an Azure Function, and `scripts/cv-json-dev.ts` serves it from the
  development server.
- SvelteKit `+server.ts` routes do not deploy as an API. Add an endpoint as a Function in `api/src/functions/` and list it in
  `api/build.mjs`.
- `api/` has its own `package.json` and lock file, outside the npm workspace. The check and test scripts restore it with
  `npm run prepare:api`.
- Responses carry an ETag. It changes with every request, because the body contains the current time. Only `format=resume` keeps the same
  ETag, until the Function restarts.

To build the Function into `build/server`:

```bash
npm run prepare:api --workspace=sites/cv.arolariu.ro
npm run build --prefix sites/cv.arolariu.ro/api
```

## Test

- **Unit tests:** `npm run test:cv` from the repository root.
- **Accessibility:** build the site, then run `npm run test:e2e:a11y` in this folder. Playwright starts the preview server on port 4173.
- **Live checks:** `npm run test:e2e:cv` from the repository root runs `postman-collection.json` against production. It covers the pages,
  the JSON API and its ETag.

To run the live checks against your machine, start the development server on the port that the local profile expects:

```powershell
npm run dev --workspace=sites/cv.arolariu.ro -- --host localhost --port 4173 --strictPort
```

Then, in a second terminal at the repository root:

```powershell
$env:E2E_TEST_ENVIRONMENT = "local"
npm run test:e2e:cv
```

`NEWMAN_STRICT_MODE=true` stops at the first failure, and `NEWMAN_REPORT_DIR` changes the report folder from `e2e-logs`.

## Icons

`static/manifest.json` and `src/app.html` reference the files in `static/icons/` by exact name. Keep the names and sizes when you replace
them:

- `icon-<size>.png` for the sizes listed in the manifest. The page also uses 48 and 192 as favicons, 192 as the Apple touch icon and 144 as
  the Microsoft tile.
- `icon-maskable-192.png` and `icon-maskable-512.png`. Keep the artwork inside the central 80%, because some devices crop the edges.
- `shortcut-human.png`, `shortcut-pdf.png` and `shortcut-json.png`, 96 by 96 pixels.

The repository has no source image for them. The manifest also lists two screenshots in `static/screenshots/` that do not exist yet.

## Deployment

Pushes to `main` that change this folder run [`official-cv-trigger.yml`](../../.github/workflows/official-cv-trigger.yml). It checks and
tests the site and the API, builds both once, and deploys that build without rebuilding it. There is no staging environment.

- Start manual runs from `main`. `infrastructure=local` stops after uploading the build artifact, and `commit_sha` selects an older commit
  from `main`.
- The workflow needs the secret `AZURE_STATIC_WEB_APPS_CV_TOKEN`.
- `static/staticwebapp.config.json` rewrites `/rest/json` to the Function and serves the 404 page. The Function redirects `/rest/json/` to
  `/rest/json`.
- The same file selects the Node version for the Function, and `api/build.mjs` bundles for that version. Before raising it, check which
  [runtimes Static Web Apps supports](https://learn.microsoft.com/en-us/azure/static-web-apps/languages-runtimes#api): they can be older
  than those of standalone Azure Functions.

Local checks cannot prove the rewrite or the start of the Function host. Run `npm run test:e2e:cv` after a deployment that changes them.

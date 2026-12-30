# status.arolariu.ro

The public status page for arolariu.ro, live at <https://status.arolariu.ro>. It shows uptime, response times and incidents for the website,
the API, the configuration service and the CV.

The page has no backend. A scheduled workflow probes the services and commits the results to the `status-data` branch, and the browser reads
those files from GitHub. [`AGENTS.md`](AGENTS.md) describes the data flow and the code.

## Develop

Run these from the repository root. The [development guide](../../DEVELOPMENT.md) covers setup and ports.

```bash
npm run dev:status      # development server
npm run build:status    # production build, into build/static
npm run format:status   # Prettier
```

On `localhost` the page shows generated sample data. Add `?mocks=off` to the address to load the live data instead.

`npm run probe:all` in this folder probes the live services and writes the results to `./data`, or to the folder named in `DATA_DIR`. Run it
on Linux, macOS or WSL: on Windows the scripts exit without doing anything.

## Test

`npm run test:unit` in this folder runs the unit tests with two coverage checks. The thresholds are in `vitest.config.ts`. A stricter
minimum for branches, in `tests/unit-coverage/`, leaves out the branches that only the Svelte compiler creates.

- To run part of the suite, turn coverage off: `npm run test:unit -- <selector> --coverage.enabled=false`.
- Pull request checks run the tests without coverage. The deployment workflow runs the complete command.
- For the browser tests, build the site and then run `npm run test:e2e`. Playwright serves the build on port 4175.

## Deploy

Pushes to `main` that change this folder run [`official-status-trigger.yml`](../../.github/workflows/official-status-trigger.yml). It
checks, tests and builds the site, then deploys that build to Azure Static Web Apps without rebuilding it.

- Start manual runs from `main`. `infrastructure=local` stops after uploading the build artifact, and `commit_sha` selects an older commit
  from `main`.
- The workflow needs the secret `AZURE_STATIC_WEB_APPS_STATUS_TOKEN`.

There is no API today. To add one, create an `api/` folder with its own lock file and a `build` script that writes the complete Function app
to `build/server`. The workflow then builds and deploys it, and fails when `host.json` or `package.json` is missing there. SvelteKit
`+server.ts` routes do not deploy as an API.

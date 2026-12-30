<div align="center">

<img src="readme/logo.png" alt="arolariu.ro logo" width="160">

# arolariu.ro

The open-source platform behind [arolariu.ro](https://arolariu.ro): a personal website, an app that turns receipts into searchable invoices,
and the API, component library and Azure infrastructure they run on.

[![License: MIT](https://img.shields.io/github/license/arolariu/arolariu.ro)](LICENSE)
[![npm: @arolariu/components](https://img.shields.io/npm/v/%40arolariu%2Fcomponents?label=%40arolariu%2Fcomponents)](https://www.npmjs.com/package/@arolariu/components)
[![Website build](https://github.com/arolariu/arolariu.ro/actions/workflows/official-website-build.yml/badge.svg?branch=preview)](https://github.com/arolariu/arolariu.ro/actions/workflows/official-website-build.yml)

[Website](https://arolariu.ro) · [Documentation](https://docs.arolariu.ro) · [API reference](https://api.arolariu.ro) ·
[Service status](https://status.arolariu.ro) · [Discussions](https://github.com/arolariu/arolariu.ro/discussions)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="sites/arolariu.ro/docs/screenshots/05-home-desktop-dark.webp">
  <img src="sites/arolariu.ro/docs/screenshots/02-home-desktop-light.webp" alt="The arolariu.ro home page: a gradient headline next to a wireframe globe" width="820">
</picture>

</div>

## What is in here

| Project                                                | What it is                                                                                           | Built with                  | Live at                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------- |
| [`sites/arolariu.ro`](sites/arolariu.ro)               | The website and its invoice app: upload a receipt, review the result, organize, analyze and share it | Next.js, React, CSS Modules | [arolariu.ro](https://arolariu.ro)                        |
| [`sites/api.arolariu.ro`](sites/api.arolariu.ro)       | The API for invoices, merchants and identity. It analyzes receipts with Azure AI                     | .NET Minimal APIs           | [api.arolariu.ro](https://api.arolariu.ro)                |
| [`packages/components`](packages/components)           | An accessible, domain-agnostic component library for React 19 apps                                   | React, Base UI, Storybook   | [npm](https://www.npmjs.com/package/@arolariu/components) |
| [`sites/exp.arolariu.ro`](sites/exp.arolariu.ro)       | The configuration service that gives the website and the API their settings                          | Python, FastAPI             | Internal                                                  |
| [`sites/docs.arolariu.ro`](sites/docs.arolariu.ro)     | The documentation site: architecture decisions and generated code reference                          | Docusaurus                  | [docs.arolariu.ro](https://docs.arolariu.ro)              |
| [`sites/status.arolariu.ro`](sites/status.arolariu.ro) | The status page: uptime, response times and incidents                                                | SvelteKit                   | [status.arolariu.ro](https://status.arolariu.ro)          |
| [`sites/cv.arolariu.ro`](sites/cv.arolariu.ro)         | The author's CV                                                                                      | SvelteKit                   | [cv.arolariu.ro](https://cv.arolariu.ro)                  |
| [`infra`](infra)                                       | Azure resources, container images and the containerized local stack                                  | Bicep, Docker Compose       |                                                           |
| [`tooling`](tooling), [`scripts`](scripts)             | Local orchestration and the repository's own command line                                            | .NET Aspire, TypeScript     |                                                           |

Exact versions are in [AGENTS.md](AGENTS.md#versions).

## How it fits together

```mermaid
flowchart LR
    browser([Browser]) --> frontdoor[Azure Front Door] --> website[Website]
    browser -- receipt scans --> blob[(Blob Storage)]
    website --> api[API]
    website & api --> exp[Configuration service]
    api --> sql[(Azure SQL)]
    api --> cosmos[(Cosmos DB)]
    api <--> queue[[Storage queue]]
    api --> ai[Azure AI]
```

- The browser talks to the website, and the website's server calls the API. Receipt scans are the exception: the browser uploads them
  straight to Blob Storage with a short-lived link.
- Receipt analysis runs in the background. The API puts each analysis on a queue, and a worker inside the API picks it up.
- The website and the API get their settings from the configuration service, which reads Azure App Configuration and Key Vault.
- The website, the API and the configuration service send traces, metrics and logs to Application Insights through OpenTelemetry.

The [RFC index](docs/rfc/README.md) records why each part is built the way it is.

## Quick start

You need Git, Node.js, npm, and either Rancher Desktop or Podman Desktop for the local databases. Setup prepares .NET and Python, and it
asks before it installs anything system-wide.

```bash
git clone https://github.com/arolariu/arolariu.ro.git
cd arolariu.ro
npm ci
npm run setup
cp sites/exp.arolariu.ro/config.template.json sites/exp.arolariu.ro/config.docker.json
```

In `config.docker.json`, replace the Clerk and JWT placeholders and empty the value of `Endpoints:Observability:Telemetry`. Then start
everything:

```bash
npm run dev
```

The .NET Aspire dashboard opens at <https://localhost:17080> with the address, health and logs of every service. The website runs at
<https://localhost:3000>.

Most changes need only one project, for example `npm run dev:cv`. The [development guide](DEVELOPMENT.md) covers the other modes, debugging
and troubleshooting.

## Find your way

| You want to                                     | Read                                               |
| ----------------------------------------------- | -------------------------------------------------- |
| Set up, run and debug the repository            | [DEVELOPMENT.md](DEVELOPMENT.md)                   |
| Contribute a change                             | [CONTRIBUTING.md](CONTRIBUTING.md)                 |
| Use the component library in your app           | [Component library](packages/components/README.md) |
| Look up versions, commands and repository rules | [AGENTS.md](AGENTS.md)                             |
| Find any other document                         | [Documentation map](docs/README.md)                |

## Environments

| What                                           | Address                                      | Updated by                                   |
| ---------------------------------------------- | -------------------------------------------- | -------------------------------------------- |
| Website, production                            | [arolariu.ro](https://arolariu.ro)           | A manual release                             |
| Website, staging                               | [dev.arolariu.ro](https://dev.arolariu.ro)   | A push to `preview` that changes the website |
| API, configuration service, CV and status page | Their own subdomains                         | A push to `main` that changes them           |
| Documentation                                  | [docs.arolariu.ro](https://docs.arolariu.ro) | Almost every push to `main`                  |

The [workflow guide](.github/docs/WORKFLOW_GUIDE.md) explains every pipeline.

## Roadmap

Planned, in no particular order:

- Progressive Web App support
- Real-time notifications with SignalR
- An analytics dashboard
- Visual regression tests
- Deployment to more than one region

See the [open issues](https://github.com/arolariu/arolariu.ro/issues) for known problems and smaller ideas.

## Contributing

Bug reports, documentation fixes and code are welcome. Start with the [contributing guide](CONTRIBUTING.md), and follow the
[Code of Conduct](CODE_OF_CONDUCT.md). [SUPPORT.md](SUPPORT.md) says where to ask a question.

Please report vulnerabilities privately, as the [security policy](SECURITY.md) describes.

## License

[MIT](LICENSE) © Alexandru-Razvan Olariu. The [acknowledgements page](https://arolariu.ro/acknowledgements/) credits the packages that the
website uses.

Get in touch on [LinkedIn](https://www.linkedin.com/in/olariu-alexandru/) or at <admin@arolariu.ro>.

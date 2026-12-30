# Documentation

Documentation lives next to the code it describes. This directory holds what has no single owner in the code: the
[architecture decisions](./rfc/README.md) and this map.

[docs.arolariu.ro](https://docs.arolariu.ro) publishes this directory together with the API references generated from XML comments, TSDoc,
and docstrings.

## Start here

| You want to                                    | Read                                                                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Set up, run, and debug the repository          | [DEVELOPMENT.md](https://github.com/arolariu/arolariu.ro/blob/main/DEVELOPMENT.md)                                 |
| Contribute a change                            | [CONTRIBUTING.md](https://github.com/arolariu/arolariu.ro/blob/main/CONTRIBUTING.md)                               |
| Learn why something is built the way it is     | [RFC index](./rfc/README.md)                                                                                       |
| Look up versions, commands, and working rules  | [AGENTS.md](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md)                                           |
| Use the repository command line                | [scripts/README.md](https://github.com/arolariu/arolariu.ro/blob/main/scripts/README.md)                           |
| Operate the local Aspire or selfhost stack     | [infra/Local/readme.md](https://github.com/arolariu/arolariu.ro/blob/main/infra/Local/readme.md)                   |
| Provision or change Azure resources            | [infra/Azure/Bicep/README.md](https://github.com/arolariu/arolariu.ro/blob/main/infra/Azure/Bicep/README.md)       |
| Follow a build, release, or scheduled workflow | [Workflow guide](https://github.com/arolariu/arolariu.ro/blob/main/.github/docs/WORKFLOW_GUIDE.md)                 |
| Change how AI assistants work here             | [AI customization guide](https://github.com/arolariu/arolariu.ro/blob/main/.github/docs/ai-customization-guide.md) |
| Report a vulnerability                         | [SECURITY.md](https://github.com/arolariu/arolariu.ro/blob/main/SECURITY.md)                                       |

Two how-to guides accompany their RFCs: [website telemetry](./frontend/opentelemetry-guide.md) for RFC 1001 and
[JSDoc](./frontend/jsdoc-guide.md) for RFC 1002.

## Projects

Each project has a README that explains what it is, how to run it, and how to test it. Some have more:

- [Website](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/README.md)
  - [Product brief](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/PRODUCT.md) and
    [user journeys](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/UX-FLOWS.md)
  - [Visual design](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN.md) and
    [styling cookbook](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/DESIGN_SYSTEM.md)
  - [Tests](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/tests/README.md),
    [workers](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/src/workers/README.md), and
    [emails](https://github.com/arolariu/arolariu.ro/blob/main/sites/arolariu.ro/emails/readme.md)
- [API](https://github.com/arolariu/arolariu.ro/blob/main/sites/api.arolariu.ro/README.md), with a live
  [HTTP reference](https://api.arolariu.ro/index.html)
- [Component library](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/README.md)
  - [Examples](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/EXAMPLES.md),
    [migration](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/MIGRATION.md),
    [accessibility](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/ACCESSIBILITY.md), and
    [changelog](https://github.com/arolariu/arolariu.ro/blob/main/packages/components/CHANGELOG.md)
- [Configuration service](https://github.com/arolariu/arolariu.ro/blob/main/sites/exp.arolariu.ro/README.md)
- [CV](https://github.com/arolariu/arolariu.ro/blob/main/sites/cv.arolariu.ro/README.md)
- [Status page](https://github.com/arolariu/arolariu.ro/blob/main/sites/status.arolariu.ro/README.md)
- [Documentation site](https://github.com/arolariu/arolariu.ro/blob/main/sites/docs.arolariu.ro/README.md)
- [Aspire AppHost and local data tools](https://github.com/arolariu/arolariu.ro/blob/main/tooling/README.md)
- [Container images](https://github.com/arolariu/arolariu.ro/blob/main/infra/containers/README.md)

The `AGENTS.md` files hold the working rules for a project. They are written for coding agents, but they apply to everyone.

## Writing documentation

- **The code wins.** When a document and the code disagree, correct the document. If the code is wrong, fix it in the same pull request.
- **One owner per fact.** Link to the owner instead of repeating the fact.
- **Say what the code cannot.** Purpose, constraints, procedures, and reasons belong in documents. Inventories, counts, and copied versions
  do not.
- **Decisions go into an RFC.** The [RFC index](./rfc/README.md) explains when and how to write one.
- **Remove what is obsolete.** Git keeps the history.
- **Use absolute GitHub URLs for links that leave `docs/`.** The documentation site mirrors only this directory, and its build fails on
  relative links that it cannot resolve.
  [Site-only development](https://github.com/arolariu/arolariu.ro/blob/main/sites/docs.arolariu.ro/README.md#site-only-development) checks
  them in about a minute.

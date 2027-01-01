# RFCs

An RFC records one architecture decision: the problem, the choice, its consequences, and the alternatives. It also holds the working rules
that follow from the decision, so it is the reference for its topic.

## Index

### Repository (0000-0999)

| RFC                                                  | Decision                                                                                |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [0001](./0001-github-actions-workflows.md)           | GitHub Actions: build and release workflows, trigger workflows, and one shared setup    |
| [0002](./0002-lean-monorepo-tooling-architecture.md) | One Effect-based command line for setup, diagnosis, generation, formatting, and linting |

### Frontend (1000-1999)

| RFC                                                          | Decision                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| [1001](./1001-opentelemetry-observability-system.md)         | OpenTelemetry traces, metrics, and logs for the website                        |
| [1002](./1002-comprehensive-jsdoc-documentation-standard.md) | TSDoc and JSDoc standard for TypeScript                                        |
| [1003](./1003-internationalization-system.md)                | Typed `next-intl` messages in English, Romanian, and French                    |
| [1004](./1004-metadata-seo-system.md)                        | One metadata factory for every page                                            |
| [1005](./1005-state-management-zustand.md)                   | Zustand stores with IndexedDB persistence for global client state              |
| [1006](./1006-component-library-architecture.md)             | A domain-agnostic component library on Base UI and CSS Modules                 |
| [1007](./1007-advanced-frontend-patterns.md)                 | Server-first pages with client islands, typed action results, and lazy dialogs |
| [1008](./1008-scss-system-architecture.md)                   | Shared SCSS partials with CSS Modules and design tokens                        |

### Backend (2000-2999)

| RFC                                                        | Decision                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [2001](./2001-domain-driven-design-architecture.md)        | A modular monolith with bounded contexts                                             |
| [2002](./2002-opentelemetry-backend-observability.md)      | OpenTelemetry, distributed tracing, and log event IDs for the API                    |
| [2003](./2003-the-standard-implementation.md)              | The Standard: layered services, strict dependency flow, and exception classification |
| [2004](./2004-comprehensive-xml-documentation-standard.md) | XML documentation standard for C#                                                    |

Every RFC in this index is implemented unless its header says otherwise.

## When to write one

Write an RFC when a change sets a pattern that others must follow, is expensive to reverse, or picks one of several options that a future
reader will question. Everything else belongs in the README or the comments next to the code.

## Add an RFC

1. Copy [the canonical template](../RFC_TEMPLATE.md) to `NNNN-short-title.md` and take the next unused number in the range. `3000-3999` is
   reserved for databases and `4000-4999` for infrastructure.
2. Fill in the header and every section that applies. Delete the sections that do not.
3. Update both RFC indexes ([`docs/rfc/README.md`](./README.md) and [`docs/README.md`](../README.md)) and the
   [root `AGENTS.md` RFC map](https://github.com/arolariu/arolariu.ro/blob/main/AGENTS.md#rfc-map).
4. Open a pull request with the status `Proposed`. The merge accepts it.

## Statuses

| Status      | Meaning                                          |
| ----------- | ------------------------------------------------ |
| Draft       | Being written                                    |
| Proposed    | Ready for review                                 |
| Accepted    | Agreed, but not completely built                 |
| Implemented | In the code                                      |
| Deprecated  | Superseded or no longer recommended for new work |

## Keep an RFC current

The code describes the current behavior and an accepted RFC describes the intent. When the code changes but the decision stands, update the
RFC in the same pull request. When the decision changes, write a new RFC that names the old one under `Supersedes`. Keep the old filename
and published page instead of deleting it: mark its status `Deprecated` and add a supersession notice linking to the replacement RFC.
Existing links and published URLs must continue to resolve; Git history alone does not preserve them.

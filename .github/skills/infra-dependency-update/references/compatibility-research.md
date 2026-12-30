# Compatibility Research

Do this before you ask for approval to change a dependency. It covers evidence, the affected files, the approval packet, phases, and
rollback. The research itself is read-only: no installs, codemods, generators, or edits to manifests, locks, environments, or source.

## Sources

Use them in this order:

1. The live declaration, its lock or observed graph, the runtime configuration, and the uses in this repository.
2. Official registry metadata for the exact versions.
3. Maintainer release notes and migration guides for every crossed major and every documented breaking interval.
4. Peer, engine, target-framework, and platform documentation.
5. Official advisories and end-of-support notices.

Search tools may find a page, but every claim about a break, a default, or an advisory needs a primary source for the exact version. An
unbounded "latest" page is not evidence. If release notes are missing, say so; do not conclude that nothing breaks.

Official starting points: [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces/),
[Next.js upgrades](https://nextjs.org/docs/app/guides/upgrading), [React versions](https://react.dev/versions),
[Nx migrations](https://nx.dev/docs/features/automate-updating-dependencies), [Svelte](https://svelte.dev/docs),
[NuGet central packages](https://learn.microsoft.com/en-us/nuget/consume-packages/central-package-management),
[.NET compatibility](https://learn.microsoft.com/en-us/dotnet/core/compatibility/), [PyPI](https://pypi.org/),
[FastAPI releases](https://fastapi.tiangolo.com/release-notes/), [Pydantic migration](https://docs.pydantic.dev/latest/migration/), and
[workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax). For an action, read its repository
releases and `action.yml`.

For a broad update:

- Fetch each package's metadata once and compare every declaration with that record, using the ecosystem's own version ordering.
- In a monorepo, prefer package-scoped tags or changelogs. A date-filtered release list can miss the target or mix packages.
- Include versioned tarball URLs and aliases. They have package versions too.
- For a floating tool or range, record the declared and the observed version separately. Raising a minimum does not create a lock.

## Record

| Question               | Evidence                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| What is current?       | The original declaration and channel, its owner, the resolved version, its lock entry or "no lock", and the runtime     |
| What is the target?    | The newest supported stable, the exact version you selected, the reason for any difference, and the retrieval time      |
| Is the path supported? | Required intermediate versions, codemods, deprecations, and end-of-support notes                                        |
| What constrains it?    | Runtime, language, operating system, peers, plugins, analyzers, and SDKs                                                |
| What breaks?           | Removed APIs, changed defaults, serialization, lifecycle, rendering, errors, generated output, and configuration format |
| What moves with it?    | Transitive changes, duplicate majors, advisories, and native or optional packages                                       |

## Affected Files

Mark an item as not affected only with live evidence:

- the owning manifest or central declaration, every lock paired with its owner, `overrides`, and the matching `.github/dependabot.yml`
  entry;
- runtime, SDK, and engine settings, and the `FROM` lines of the tracked Dockerfiles, which Dependabot also tracks;
- static, dynamic, type-only, generated, and reflection-based imports, configuration keys, plugins, registrations, and adapters;
- public exports, peer ranges, transport and stored shapes;
- tests, builders, stories, generated files, documentation, and AI guidance;
- containers, local orchestration, startup, health checks, and native assets;
- workflow and composite callers, with their permissions, caches, and artifacts.

## Approval Packet

State the exact current and target versions, why the target is needed, the supported path with sources, the affected files, the proposed
edits and generated output, the validation before and after, the phases, the rollback and what it can guarantee, and any protected impact.
Do not change anything until that packet is approved.

## Phases for a Major or Framework Migration

A narrow compatible update does not need phases. Otherwise work in this order, and stop at the last green phase when the target, scope, or
rollback changes:

1. Pass the focused checks before any change, and record failures that already exist.
2. Change the declarations with the native tool, review the resolution, and prove a clean install before you edit source.
3. Run an approved codemod as its own step and review everything it changed.
4. Move one group of consumers at a time, each to a green check. A temporary adapter is internal and has a step that removes it.
5. Prove startup, serialization, and the production install or container.
6. Remove old imports, configuration, pins, and adapters, then repeat the freshness check on the final graph.

## Rollback

Write it before the first approved change. Reverse only what this migration changed, in the opposite order, and never with a reset or a
wholesale lockfile checkout. Restore old source and configuration before you remove compatibility code.

The guarantee cannot exceed the evidence. A committed lock restores the exact graph. Without one, you restore the declarations and a clean
resolution, not the same transitive versions. If the exact graph matters, get approval for a lock, a pinned snapshot, or a retained image
before the first change. The ecosystem files say which owners have locks.

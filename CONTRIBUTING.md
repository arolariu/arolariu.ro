# Contributing to AROLARIU.RO

First off, thank you for considering contributing to `arolariu.ro`! It's people like you that make open source great.

## Getting Started

**New to the project?** Start with the [Development Guide](DEVELOPMENT.md) — it covers setup, tooling, and getting your dev environment
running in minutes. The short version is:

```bash
npm ci
npm run setup
cp sites/exp.arolariu.ro/config.template.json sites/exp.arolariu.ro/config.docker.json
# edit config.docker.json as the guide describes, then:
npm run dev
```

You do not need the full stack for most changes; the guide also covers running a single service and the per-project devcontainers.

Open the repository folder (or the root `arolariu.code-workspace`) in VS Code; launch configurations, tasks, and recommended extensions are
described in [.vscode/README.md](.vscode/README.md).

## Where do I go from here?

If you've noticed a bug or have a feature request, [make one](https://github.com/arolariu/arolariu.ro/issues/new/choose)! It's generally
best if you get confirmation of your bug or approval for your feature request this way before starting to code.

If you have a general question, feel free to reach out or start a [discussion](https://github.com/arolariu/arolariu.ro/discussions).
[SUPPORT.md](SUPPORT.md) lists every place to ask. Please report vulnerabilities privately, as the [security policy](SECURITY.md) describes.

Please ask before you start when your change needs a new dependency, or touches authentication, a database schema, cloud infrastructure or a
deployment workflow.

## Fork & create a branch

If this is something you think you can fix, then fork `arolariu.ro` and create a branch with a descriptive name.

A good branch name would be (where issue #325 is the ticket you're working on):

```bash
git checkout -b feat/325-add-japanese-translations
```

**Branch naming conventions:**

- `feat/description` — new features
- `fix/description` — bug fixes
- `refactor/description` — code refactoring
- `docs/description` — documentation changes
- `test/description` — tests
- `chore/description` — tooling and maintenance

Create the branch from `main`, which is production. `preview` is the staging branch: larger work is collected there and deployed to
[dev.arolariu.ro](https://dev.arolariu.ro) first.

## Get the test suite running

Make sure you're familiar with the project structure and how to run tests:

```bash
npm run test             # all tests
npm run test:website     # website Vitest + Playwright + Storybook tests
npm run test:api         # backend tests (MSTest)
npm run test:e2e         # Newman/Postman E2E collections (production unless E2E_TEST_ENVIRONMENT=local)
```

Details for each sub-project can be found in their respective guides:

| Area                                            | Guide                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Website (`sites/arolariu.ro`)                   | [README](sites/arolariu.ro/README.md), [local rules](sites/arolariu.ro/AGENTS.md)                                            |
| API (`sites/api.arolariu.ro`)                   | [README](sites/api.arolariu.ro/README.md), [local rules](sites/api.arolariu.ro/AGENTS.md)                                    |
| Component library (`packages/components`)       | [Contributing guide](packages/components/CONTRIBUTING.md)                                                                    |
| CV, status and documentation sites              | [CV](sites/cv.arolariu.ro/README.md), [status](sites/status.arolariu.ro/README.md), [docs](sites/docs.arolariu.ro/README.md) |
| Configuration service (`sites/exp.arolariu.ro`) | [README](sites/exp.arolariu.ro/README.md)                                                                                    |
| Azure infrastructure (`infra/Azure`)            | [README](infra/Azure/Bicep/README.md)                                                                                        |
| Root scripts and local tooling                  | [scripts](scripts/README.md), [tooling](tooling/README.md)                                                                   |
| GitHub workflows (`.github`)                    | [Directory guide](.github/INFO.md)                                                                                           |

## Implement your fix or feature

At this point, you're ready to make your changes! Feel free to ask for help; everyone is a beginner at first :smile_cat:

## Before Submitting a PR

Run these checks locally before opening a PR. CI's Code Hygiene workflow re-checks Prettier, ESLint, and the Vitest, .NET, and pytest suites
for the projects you changed. It does not run `svelte-check`, `dotnet format` or Ruff, so run `npm run lint` yourself when you change a
Svelte site, the API or the Python service:

```bash
npm run format           # Prettier + dotnet format + Ruff (writes)
npm run lint             # ESLint, svelte-check, dotnet format verify, Ruff
npm run test:unit        # run unit tests
npm run doctor           # read-only environment diagnosis
```

`npm run setup` prepares your environment (dependency-aware install/restore/generate); `npm run doctor` only diagnoses that environment
afterward and never builds, type-checks, or runs tests itself, so it is not a substitute for
`npm run test:unit`/`npm run lint`/`npm run build` — run those separately. See
[DEVELOPMENT.md](DEVELOPMENT.md#diagnosing-with-npm-run-doctor) for the full doctor contract.

### Per-Role Checklist

**Frontend changes:**

- [ ] TypeScript strict mode — no `any` types
- [ ] Components use `Readonly<Props>` and explicit return types
- [ ] All user-facing strings of the website go through `next-intl`, in English, Romanian and French (no hardcoded text)
- [ ] Loading, error, and empty states handled
- [ ] Accessibility: semantic HTML, ARIA attributes, keyboard navigation
- [ ] Tests written with Vitest + Testing Library

**Backend changes:**

- [ ] Follow The Standard layer hierarchy (Brokers → Foundation → Orchestration → Processing → Management → Endpoints)
- [ ] At most three direct domain collaborators per service (Florance Pattern)
- [ ] XML documentation on all public APIs
- [ ] `.ConfigureAwait(false)` in library code
- [ ] Tests written with MSTest
- [ ] No business logic in Brokers

**All changes:**

- [ ] [Conventional commit](https://www.conventionalcommits.org/) message (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`)
- [ ] No secrets or credentials in code
- [ ] Tests cover the changed behavior
- [ ] Documentation updated if behavior changes

## Make a Pull Request

At this point, you should switch back to your main branch and make sure it's up to date with `arolariu.ro`'s main branch:

```bash
git remote add upstream git@github.com:arolariu/arolariu.ro.git
git checkout main
git pull upstream main
```

Then update your feature branch from your local copy of main, and push it!

```bash
git checkout feat/325-add-japanese-translations
git rebase main
git push --force-with-lease origin feat/325-add-japanese-translations
```

Finally, go to GitHub and make a Pull Request against `main`, unless the issue or a maintainer says otherwise. Fill in the template, and say
which checks you ran and which you could not. Commits made in GitHub's web editor must be signed off, which the editor does when you commit.

## Keeping your Pull Request updated

If a maintainer asks you to "rebase" your PR, they're saying that a lot of code has changed, and that you need to update your branch so it's
easier to merge.

To learn more about rebasing in Git, there are a lot of good resources but here's the suggested workflow:

```bash
git checkout feat/325-add-japanese-translations
git pull --rebase upstream main
git push --force-with-lease origin feat/325-add-japanese-translations
```

## Code Style

This project enforces strict code quality standards:

- **TypeScript**: Strictest mode with zero `any` tolerance
- **C#**: XML docs required, `TreatWarningsAsErrors` enabled
- **Formatting**: Prettier (TS/JS/Svelte), `dotnet format` + `.editorconfig` (C#), Ruff (Python)
- **Linting**: ESLint (15 plugin namespaces), svelte-check, .NET analyzers, Ruff

Run `npm run format && npm run lint` before committing. CI will reject PRs that don't pass.

## Further Reading

- **[DEVELOPMENT.md](DEVELOPMENT.md)** — Setup, tooling, debugging, troubleshooting
- **[docs/README.md](docs/README.md)** — Map of all documentation
- **[docs/rfc/](docs/rfc/README.md)** — Architecture decisions and design patterns
- **[AGENTS.md](AGENTS.md)** — AI agent guidance for automated contributions

Contributions are accepted under the repository's [MIT License](LICENSE). Thank you for contributing!

# Contributing to arolariu.ro

Bug reports, documentation fixes and code are all welcome. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Question or idea?** Open a [discussion](https://github.com/arolariu/arolariu.ro/discussions).
- **Bug or feature?** Open an [issue](https://github.com/arolariu/arolariu.ro/issues/new/choose). For anything bigger than a small fix, wait
  for a reply before you write the code.
- **Vulnerability?** Report it privately. See the [security policy](SECURITY.md).

Please ask first if your change needs a new dependency, or touches authentication, a database schema, cloud infrastructure or a deployment
workflow.

## Set up

Fork and clone the repository, then follow the [development guide](DEVELOPMENT.md#first-run). It says which values to fill in before the
last step. The commands are:

```bash
npm ci
npm run setup
cp sites/exp.arolariu.ro/config.template.json sites/exp.arolariu.ro/config.docker.json
npm run dev
```

You do not need the full stack for most changes. The guide also covers running one service on its own and the per-project devcontainers.

## Make the change

Create a branch from `main` named `type/short-description`, where the type is `feat`, `fix`, `refactor`, `docs`, `test` or `chore`:

```bash
git checkout -b fix/invoice-filter-reset
```

Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/), for example
`fix(website): keep invoice filters after a refresh`. Commits made in GitHub's web editor must be signed off, which the editor does when you
commit.

Each project documents its own rules. Read the guide for the area you are changing:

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

A few rules apply everywhere:

- Changed behavior comes with tests.
- Documentation changes in the same pull request as the code it describes.
- TypeScript never uses an explicit `any`. Public C# APIs carry XML documentation.
- Text on the website goes through translations, in English, Romanian and French. The other sites are in English.
- Secrets, tokens and connection strings never go into the repository.

Architecture decisions are recorded in the [RFC index](docs/rfc/README.md). If your change needs a new one, start from the RFC template
there.

## Check your work

```bash
npm run format     # rewrites files: Prettier, dotnet format, Ruff
npm run lint       # ESLint, svelte-check, dotnet format and build, Ruff
npm run test:unit  # every project's unit tests
```

Each command has a narrower variant, such as `npm run lint:website` or `npm run test:api`.

Pull requests run Prettier, ESLint and the unit tests again for the projects you changed. They do not run `svelte-check`, `dotnet format` or
Ruff, so run `npm run lint` yourself when you change a Svelte site, the API or the Python service.

## Open the pull request

`main` is production and `preview` is staging. Open your pull request against `main` unless the issue or the maintainer says otherwise.
Larger work is usually collected on `preview` first, which deploys to [dev.arolariu.ro](https://dev.arolariu.ro).

Fill in the template, and say which checks you ran and which you could not. If the target branch has moved on, rebase:

```bash
git remote add upstream https://github.com/arolariu/arolariu.ro.git   # once
git fetch upstream
git rebase upstream/main
git push --force-with-lease
```

A review is requested automatically. Contributions are accepted under the repository's [MIT License](LICENSE).

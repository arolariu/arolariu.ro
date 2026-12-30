# docs.arolariu.ro

The developer documentation site for this repository, live at <https://docs.arolariu.ro>. It combines authored pages with reference pages
generated from the .NET, TypeScript and Python sources. It is a Docusaurus site on Azure Static Web Apps.

The HTTP API contract is not here. The API serves its own [Swagger UI](https://api.arolariu.ro/index.html), and the navigation bar links to
it.

## Where the pages come from

| Address                    | Source                                                | Tool                         |
| -------------------------- | ----------------------------------------------------- | ---------------------------- |
| `/` and `/intro`           | `src/pages/` and `docs/intro.md` in this folder       | None                         |
| `/monorepo/`               | `docs/` at the repository root                        | Copied into `docs/monorepo/` |
| `/internals/dotnet/`       | `sites/api.arolariu.ro/src`                           | DefaultDocumentation         |
| `/reference/typescript/`   | `packages/components/src` and `sites/arolariu.ro/src` | TypeDoc                      |
| `/internals/experimental/` | `sites/exp.arolariu.ro`                               | pydoc-markdown               |

Git ignores `docs/monorepo/` and `_generated/`, and each assembly replaces them. Edit the source, not the copy.

`scripts/commands/docs/assemble.ts` at the repository root runs the extractors, checks that each one produced pages, normalizes the front
matter, writes the landing pages and copies the authored pages. After the build, `scripts/postbuild.ts` adds `staticwebapp.config.json` and
`llms.txt`.

### Links in authored pages

Markdown under the repository's `docs/` folder must not link relatively to files outside `docs/`. The copy cannot resolve such a link, and
an unresolved Markdown link fails the build. Use an absolute GitHub URL instead.

## Build the full site

A full build needs Node.js, the .NET SDK and Python. Prepare it once from the repository root:

```bash
npm ci
dotnet restore sites/api.arolariu.ro/src/Core/arolariu.Backend.Core.csproj
dotnet tool restore
python -m pip install -r sites/exp.arolariu.ro/requirements-dev.txt
```

Assembly runs the `python` on your `PATH`. If you installed the packages with `npm run setup`, activate `sites/exp.arolariu.ro/.venv` first.

Then use:

```bash
npm run docs:assemble  # generate the reference pages and copy the authored pages
npm run build:docs     # assemble, then build the site into build/
npm run dev:docs       # assemble, then start a server on http://localhost:3100
```

## Site-only development

To work on the site itself without the other toolchains, use the
[CV, docs and status devcontainer](../../.devcontainer/cv-docs-status/devcontainer.json). It installs only those three workspaces and sets
`AROLARIU_DOCS_SITE_ONLY=1`, which leaves out the generated reference pages and the links to them. Authored pages, search and diagrams still
work.

```bash
npm run prepare:site --workspace @arolariu/docs   # copy the authored pages again
npm run start --workspace @arolariu/docs          # http://localhost:3100
npm run build --workspace @arolariu/docs
```

Do not use `npm run dev:docs` or `npm run build:docs` there: they always run the full assembly.

Outside the devcontainer, set the variable to `1` yourself. Leave it unset or set it to `0` for the full site. Any other value is an error.

## Check changes

```bash
npm run typecheck --workspace @arolariu/docs
npm run test:unit --workspace @arolariu/docs
npm run test:e2e --workspace @arolariu/docs   # optional, in Chromium
```

- None of these run the extractors. The browser tests start their own site-only server and need port 3100 to be free. To use an installed
  Chrome, set `PLAYWRIGHT_CHROMIUM_CHANNEL=chrome`.
- `tsconfig.json` sets `baseUrl` to `null` to clear the deprecated value that the Docusaurus preset sets.
- `static/js/clarity.js` is an unmodified vendor script, so the type check excludes it.

## Extractor notes

- **Missing output stops the build.** Assembly fails when a tool produces no pages. The landing pages that assembly writes itself do not
  count.
- **Failures show their own log.** The tools run at the same time with captured output. The first failure stops the others and prints the
  end of its log.
- **.NET projects are discovered.** Assembly finds every project in `sites/api.arolariu.ro/src`, builds the ones that no other project
  references, and documents each assembly, including its internal and private members. A new project needs no change here.
- **DefaultDocumentation is a local .NET tool.** `dotnet tool restore` installs it from `.config/dotnet-tools.json`. Its command name is
  lowercase: `dotnet defaultdocumentation`.
- **The TypeScript pages keep `_`-prefixed modules.** The TypeScript reference plugin overrides Docusaurus' default `exclude`, because the
  component library has `_`-prefixed internal modules that other pages link to.
- **Diagrams render in the browser.** The built HTML does not contain Mermaid diagrams, so check them on the running site.

### Website files that TypeDoc skips

`sites/arolariu.ro/tsconfig.typedoc.json` lists the excluded files. Keep the list as short as TypeDoc allows, and do not relax compiler
options instead.

| Excluded                                                                              | Reason                                                                                              |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/app/`                                                                            | Pages and layouts use the `PageProps` and `LayoutProps` types, which only a Next.js build generates |
| A few components that read translations through typed selectors, such as `Header.tsx` | `noPropertyAccessFromIndexSignature` rejects the selectors when TypeDoc checks them                 |

The same file loads `src/types/globals.d.ts`, so that TypeDoc can resolve stylesheet and `?raw` imports.

## Deploy

Pushes to `main` run [`official-docs-trigger.yml`](../../.github/workflows/official-docs-trigger.yml), unless they only change files
directly in `.github/`. It assembles and builds the full site, and uploads `build/` to Azure Static Web Apps. You can also start it by hand.

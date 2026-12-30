# arolariu.ro website

The main website. It is a Next.js App Router application with strict TypeScript, Clerk sign-in, `next-intl`, Zustand, CSS Modules, and the
published `@arolariu/components` library.

Versions, commands, and working rules are in the root [`AGENTS.md`](../../AGENTS.md). The [`AGENTS.md`](./AGENTS.md) in this folder maps the
source tree.

## Run it

From the repository root:

```bash
npm ci
npm run setup
npm run dev -- --engine rancher   # or podman; starts everything through Aspire
npm run dev:website               # starts only this site
```

Start only this site when the services it calls already run, or when you do not need them. The
[development guide](../../DEVELOPMENT.md) covers setup, addresses, and environment files.

## Debugging

`npm run dev` in this folder deletes `.next` and `storybook-static`, then serves `https://localhost:3000` with a generated certificate and
opens the Node.js inspector on port 9229.

In VS Code, pick one of the configurations that [`.vscode/README.md`](../../.vscode/README.md) describes:

- **Website only (standalone)** runs `npm run dev` with the debugger attached to server code.
- **Attach to Next.js (Aspire)** connects to port 9229 when Aspire already runs the site.
- **Next.js: Debug Client-Side (Edge)** stops at breakpoints in browser code. Start the site first. To debug both sides, run it next to one of
  the other two.

Without VS Code, open `chrome://inspect` and connect to `localhost:9229`.

`next.config.ts` turns on its debug settings when `NODE_ENV` is `development`, and prints `>>> isDebugBuild ✅`. The build then keeps source
maps, readable code, and all console calls, and it logs fetches, requests, and Server Action calls. The Content Security Policy only reports:
a violation shows up in the browser console but nothing is blocked. Every other build enforces the policy, so check a new external source
against one of those.

To debug the standalone server that the container image runs:

```bash
npm run build:debug
node scripts/prepareStandalone.ts   # copies public/ and .next/static/ next to the server
npm run start:debug                 # serves it with the inspector and source maps
```

For a slow build, start the site with `NEXT_TURBOPACK_TRACING=1` to record a Turbopack trace.

## Architecture

Server Components are the default. `page.tsx` reads data, decides access, and builds metadata. It passes a small serializable result to
`island.tsx`, the interactive part of the route, which uses the route's own pieces from `_components/`.

Each topic has one owner:

| Topic                                         | Read                                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Pages and islands, Server Actions, dialogs    | [RFC 1007](../../docs/rfc/1007-advanced-frontend-patterns.md)                                                          |
| Messages and languages                        | [RFC 1003](../../docs/rfc/1003-internationalization-system.md)                                                         |
| Titles, social previews, robots, sitemap      | [RFC 1004](../../docs/rfc/1004-metadata-seo-system.md)                                                                 |
| Client state and IndexedDB                    | [RFC 1005](../../docs/rfc/1005-state-management-zustand.md)                                                            |
| Traces, metrics, and logs                     | [RFC 1001](../../docs/rfc/1001-opentelemetry-observability-system.md)                                                  |
| Styles and design tokens                      | [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md) and [RFC 1008](../../docs/rfc/1008-scss-system-architecture.md)               |
| Shared components                             | [RFC 1006](../../docs/rfc/1006-component-library-architecture.md)                                                      |
| Code comments                                 | [RFC 1002](../../docs/rfc/1002-comprehensive-jsdoc-documentation-standard.md)                                          |
| Unit and browser tests                        | [`tests/README.md`](./tests/README.md)                                                                                 |
| Web Workers                                   | [`src/workers/README.md`](./src/workers/README.md)                                                                     |
| Emails                                        | [`emails/readme.md`](./emails/readme.md)                                                                               |

## Access

`src/proxy.ts` runs the Clerk middleware on pages and API routes and enforces sign-in for `/admin` paths. Server Components and Server Actions
make every other decision: redirects, guest and public views, ownership, and authorization. Never move one of these checks into client code.
A change to any of them needs approval first; the root `AGENTS.md` explains why.

[`UX-FLOWS.md`](./UX-FLOWS.md) lists what guests and signed-in users see on each route.

## Component library version

The site installs `@arolariu/components` from the npm registry, not from `packages/components`. [`package.json`](./package.json) names the
exact tarball, and the root [`package-lock.json`](../../package-lock.json) records its integrity. Development, builds, tests, Storybook, and
containers all use that package.

The tarball URL is deliberate. npm would link a version range or an alias to the workspace with the same name, even when the versions match.
Do not add an alias to the library's source or `dist`, and do not build the library as a step of the website build.

To move to a newer release:

1. Publish the library with its own release workflow and check the published package.
2. Update the tarball URL here and the matching version in the root `package.json`.
3. Install, and commit the changed lockfile. Reverting that commit restores the previous release.

A library version that is not published cannot be used here.

## Documentation

- [`PRODUCT.md`](./PRODUCT.md): audience, purpose, and product principles
- [`UX-FLOWS.md`](./UX-FLOWS.md): routes, access, user journeys, and known gaps
- [`DESIGN.md`](./DESIGN.md): visual identity, tokens, and named rules
- [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md): styling and theming in practice
- [`docs/screenshots/`](./docs/screenshots/): reference screenshots
- [TypeScript reference](https://docs.arolariu.ro/reference/typescript/website/): generated from the source comments

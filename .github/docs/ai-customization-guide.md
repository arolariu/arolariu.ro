# AI Customization Guide

How the repository's Copilot guidance is organized, and how to run Copilot CLI safely with it. Guidance is small and layered, and it loads
only when a task needs it. Live source stays authoritative for behavior.

## Supported Surfaces

- **First-class:** GitHub Copilot CLI, GitHub Copilot in Visual Studio Code, and the GitHub Copilot coding agent.
- **Best-effort:** other clients that read the root `CLAUDE.md`, which links to `AGENTS.md`. They have no configuration of their own here.

## Authority

The root [`AGENTS.md`](../../AGENTS.md) owns the order of authority, the asset locations, and all repository-wide facts. The universal
Copilot rules are in [`copilot-instructions.md`](../copilot-instructions.md). Code describes current behavior, accepted RFCs describe
intent, and a real difference between them is reported, not hidden.

The [governance catalog](../instructions/references/agent-governance.md#choose-the-asset) helps you choose between an instruction, agent,
skill, prompt, extension, and memory. Use the default agent when a task needs no specialist.

## Assets

### Instructions

Path rules load automatically. [`instructions/README.md`](../instructions/README.md) lists them and their catalogs.

### Agents

| Agent                | Role                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `backend-expert`     | Builds and reviews API changes with DDD and The Standard                                 |
| `frontend-expert`    | Builds and reviews website changes                                                       |
| `infra-expert`       | Handles approved Bicep and GitHub Actions work, and local Aspire and selfhost operations |
| `code-reviewer`      | Reviews a diff read-only and routes the corrections                                      |
| `full-stack-planner` | Plans changes across the website and API, read-only                                      |

Each agent owns the routing from a task to a skill. Agents use the model of the active surface.

### Skills

Skills work in Copilot CLI, Visual Studio Code, and the coding agent. Each one loads only the resource that its trigger names.

| Skill                        | Use it to                                                    |
| ---------------------------- | ------------------------------------------------------------ |
| `backend-vertical-slice`     | Add or extend an Invoices endpoint and its service path      |
| `react-server-component`     | Build a page, layout, route boundary, or server component    |
| `react-client-component`     | Build an interactive component or island                     |
| `react-client-hook`          | Create or change a custom Hook                               |
| `react-server-action`        | Create or change a browser-callable `"use server"` export    |
| `react-client-store`         | Extend an approved Zustand store                             |
| `react-internationalization` | Change messages, selectors, or localized metadata and emails |
| `react-auth`                 | Investigate or change approved access control                |
| `react-compiler`             | Audit or adopt React Compiler                                |
| `code-unit-test`             | Test behavior that is already correct                        |
| `code-fix-bug`               | Reproduce and fix a defect                                   |
| `code-refactor`              | Improve structure without changing behavior                  |
| `code-documentation`         | Correct or add documentation                                 |
| `code-review`                | Review a diff, range, or directory read-only                 |
| `infra-dependency-update`    | Research or perform a dependency or runtime update           |
| `infra-selfhost`             | Start, observe, troubleshoot, or stop local environments     |

The `code-*` skills hold one procedure for every language and load the TypeScript, .NET, or Python reference once the project is known. For
React work, [`react.instructions.md`](../instructions/react.instructions.md) routes to the right skill.

### Prompts

Local Visual Studio Code shortcuts in `.github/prompts/`: `api-endpoint`, `react-server-component`, `react-client-component`,
`react-client-hook`, `react-server-action`, `fix-bug`, and `unit-test`. Each one collects input and calls one skill. Agent Host and cloud
tasks do not use prompt files.

### Extensions

| Extension          | Role                                               |
| ------------------ | -------------------------------------------------- |
| `arolariu-context` | Adds bounded pointers to relevant repository files |
| `arolariu-checker` | Provides a read-only inventory and diagnostics     |

Extensions are optional accelerators for Copilot CLI. They are experimental: they load only when the CLI's experimental features are on, the
folder is trusted, and each launch is approved. The pointers prefer paths and asset names in your prompt over guesses, and they are
suggestions, not instructions or permissions. The static guidance is complete without them.

A file on disk does not prove that an extension loaded. Check the loaded extension and its log. Non-interactive `--prompt` mode skips
project extensions unless `GITHUB_COPILOT_PROMPT_MODE_EXTENSIONS=true` is set and their launch is already approved, so use an interactive
session for that check.

### Memory and MCP

- `.github/memory/memory.json` follows the policy in [`copilot-instructions.md`](../copilot-instructions.md#memory). Keep it empty unless a
  durable fact that source cannot show is approved. Copilot's own server-side memory is separate.
- `.github/mcp.json` is the workspace MCP configuration. An entry runs a package with your credentials, so adding, replacing, or widening
  one needs approval and CODEOWNERS review. The entries use `cmd /c` and start only on Windows.
- The Playwright entry exposes every tool of a package that `npx` downloads at launch. Treat it as able to run code, keep permissions and
  sandboxing on, and use an isolated environment for hostile content.

## Native CLI Safety

The repository deliberately has no extension that judges shell commands. A command can start scripts, aliases, interpreters, or hooks, so a
parser would only give a false sense of security. Use the built-in layers:

1. Keep the default permission flow. Do not use `--allow-all` or `--yolo` for routine work, and do not approve destructive commands or
   general-purpose runtimes for the rest of a session.
2. To have requests reviewed instead of answering each one, use assisted mode, never allow-all: `/permissions assisted` in an interactive
   session, or `--assisted-approval` for a non-interactive run. Its judge is probabilistic, not a security boundary.
3. Turn on command sandboxing with `/sandbox enable`, turn **Allow sandbox bypass** off, keep local MCP and LSP processes sandboxed, and
   check the result with `/sandbox policy`. Windows needs a version from the [supported list](https://aka.ms/ghcp-sandbox-os-support); a
   build number alone is not enough.
4. Give the sandbox Git or `gh` credentials only for a task that needs authenticated GitHub access.
5. Query the live branch and ruleset settings before you rely on review, force-push, or deletion protection. They are not stored in this
   repository.

The sandbox limits access outside its policy, but the working directory stays readable and writable. An approved recursive deletion there
still destroys work, so permission review, small commits, and branch rules remain necessary.

The sandbox also inherits most of the shell environment. Credentials already present there can stay visible, **Allow dev tool access** can
expose package-manager tokens, and network access is on by default. For hostile or untrusted code, prefer a cloud sandbox. Otherwise start
without secrets, turn off dev-tool access, Git and `gh` authentication, outbound and local networking, and sandbox bypass, and then confirm
with `/sandbox policy`.

In a review-only session, approve each shell command separately, even for Git. `diff`, `log`, and `show` accept options that write files or
run programs. Never grant `shell(git:*)` to a reviewer, because it also covers `clean`, `reset`, and `checkout`. A deny rule wins over an
allow rule, including `--allow-all-tools`.

## Maintenance

The change that makes guidance wrong also updates it. The
[operating protocol](../agent-governance/operating-protocol.md#event-driven-updates) says which file owns each kind of update. To add or
change an asset:

1. Choose the one asset that owns the topic, and link to facts that another file owns.
2. Follow the operating protocol, and use current product documentation for frontmatter or SDK changes.
3. Check links, metadata, and runtime behavior.
4. Keep CODEOWNERS coverage for security-sensitive paths.
5. For a new or removed agent, skill, prompt, or extension, update the tables above.

## Troubleshooting

| Problem                                                         | Action                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| An extension file exists, but its tool or hook does not appear  | Check the extension's runtime status and its process log                                                      |
| An extension reports `Hook processor is not configured`         | Confirm that the running CLI is current, close stale host sessions, and retry in an interactive session       |
| `copilot update` succeeds, but `/restart` keeps the old version | Check `copilot --version`, then close and start the CLI again. A supervised host can keep its bundled process |
| The checker tool is missing in `--prompt` mode                  | Use an interactive session; prompt mode skips project extensions by default                                   |
| A skill does not load                                           | Check that its directory matches `name`, and that the description says when to use it                         |
| A prompt does not run in a cloud task or Agent Host             | Put the behavior in a skill. Prompts are local Visual Studio Code shortcuts                                   |
| Guidance conflicts with source                                  | Follow the source, and report the difference                                                                  |

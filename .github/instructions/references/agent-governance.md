# Agent Asset Governance Reference Catalog

Examples and corrections for `.github/instructions/agent-governance.instructions.md`, which owns the rules. The
[operating protocol](../../agent-governance/operating-protocol.md) owns evidence, escalation, and who updates what. The
[threat model](../../agent-governance/threat-model.md) owns the prompt-injection risk and its mitigations.

## Choose the Asset

| The concern is...                               | Put it in...                                | Not in...                                       |
| ----------------------------------------------- | ------------------------------------------- | ----------------------------------------------- |
| A rule that always applies to matching paths    | An `.instructions.md` file                  | An agent or a skill step                        |
| Examples and edge cases for one path family     | That instruction's catalog in `references/` | The instruction body, which loads automatically |
| Judgment and routing across many tasks          | An agent                                    | A prompt                                        |
| A repeatable procedure with decision points     | A skill                                     | An agent; agents route, they do not list steps  |
| A short local alias for a skill                 | A prompt                                    | A second skill                                  |
| A deterministic, optional, read-only capability | An extension                                | An instruction, which cannot run code           |
| Durable context that source cannot show         | Memory                                      | An instruction or a copied snapshot             |
| An external tool or service                     | MCP client configuration                    | An agent or skill that acts as its owner        |

A request that changes both a judgment and the order of a procedure is two changes: one in the agent, one in the skill.

## Frontmatter

| Asset       | Required keys                                   | Also                                                           |
| ----------- | ----------------------------------------------- | -------------------------------------------------------------- |
| Instruction | `name`, `description`, `applyTo`                | `applyTo` is never the global `**`                             |
| Agent       | `name`, `description`, `tools`                  | No `model`; the surface's default applies                      |
| Skill       | `name`, `description`                           | `name` equals the directory name, or the skill cannot be found |
| Prompt      | `name`, `description`, `argument-hint`, `agent` | No `model`                                                     |

No asset carries a `version`, `lastUpdated`, or `lastReviewed` key.

`arolariu_ai_doctor` checks these keys, relative links, duplicate names, the governance scope, JSON syntax, and obvious extension mistakes.
It also flags an agent, instruction, prompt, or `SKILL.md` that names the full website test or the global lint command, because routine work
uses a targeted check. It does not validate YAML, a broad glob other than `**`, or runtime permissions, so read the complete file yourself.

## One Owner

- Root `AGENTS.md` owns versions, commands, and risk boundaries. The RFC index owns the list of decisions.
- An accepted RFC owns its rules. An instruction, agent, or skill links to it and adds only what the RFC leaves out.
- A skill resource can own a rule for several skills. Examples are the
  [mock-boundary catalog](../../skills/code-unit-test/references/mock-boundary-catalog.md) and the
  [exception catalog](../../skills/backend-vertical-slice/references/exception-telemetry-catalog.md).
- When you find a second copy, move any unique fact to the owner, and then replace the copy with a link or delete it.

## Progressive Disclosure

A trigger names the exact decision that justifies opening a resource. `code-unit-test` shows the shape:

```markdown
| Named trigger                                                          | Resource                                                    |
| ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| After confirming a .NET/MSTest boundary                                | [.NET MSTest guidance](references/dotnet-mstest.md)         |
| After confirming a TypeScript, React, Svelte, worker, or Node boundary | [TypeScript test decisions](references/typescript-tests.md) |
```

"See `references/python.md` for more details" is not a trigger, because it never tells the reader when to stop. A resource that no trigger
names is orphaned: link it or delete it.

## Extensions

Repository extensions are read-only or add bounded context. None calls a model, runs a shell command, or decides a permission.

- `arolariu-checker` provides `arolariu_ai_inventory` and `arolariu_ai_doctor`. Both only read files.
- `arolariu-context` logs one status line at session start. For a prompt, it adds at most 2,000 characters of pointers to paths that exist.

The doctor scans each `extension.mjs` for shell calls and the word `approveAll`. It does not follow imports, and it cannot prove that every
allowing hook is absent. Read each local import, and reject `permissionDecision: "allow"`, an equivalent computed value, and any claim to
secure arbitrary shell text.

## MCP

- The `filesystem` server in `.github/mcp.json` lists the source roots it may use. Everything else, such as the other sites, `tooling/`,
  `scripts/`, and `.github/`, needs the normal tools. The list narrows one tool; it is not a security boundary.
- Every entry starts with `cmd /c`, so the servers start only on Windows.
- Packages resolve through `npx -y` without a pinned version. The threat model records that as an accepted risk, not as a pattern. Adding,
  replacing, or pinning one is an MCP and a dependency decision: get approval, read the official source, and define a rollback. Do not fix
  it as a side effect.
- There is no second GitHub server, because Copilot CLI has its own integration. Adding one needs approval, a least-privilege token review,
  and evidence that the built-in tools lack something.

## Memory

`.github/copilot-instructions.md` owns the policy, and `.github/memory/memory.json` may stay empty. The doctor recognizes dotted versions,
some build and Git commands, and asset counts. That is incomplete, so also reject other source-derived values, such as runtime floors,
paths, and architecture summaries.

## Prompts

A prompt names one skill and passes the input on. Steps, decisions, and examples belong to the skill:

```markdown
Follow the [code-fix skill](../skills/code-fix-bug/SKILL.md) for this request:

${input:request:Describe the observed behavior, expected behavior, and reproduction}
```

## Runtime Evidence

A file on disk does not prove that an extension loaded. Collect the evidence that matches the claim:

| Claim                           | Evidence                                                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| An extension is active          | Its line in the session log: `arolariu-checker: read-only AI diagnostics enabled` or `arolariu-context: live path-based context enabled` |
| Its logic is correct            | Its Node tests, which write only temporary fixtures: `node --test .github/extensions/arolariu-checker/checker.test.mjs`                  |
| Copilot discovers an MCP server | `copilot mcp list --json` shows the source `workspace` and the path `.github/mcp.json`                                                   |
| An MCP server works             | One harmless read-only call in an interactive session, and its log                                                                       |

Report a failure as a failure. Never infer health from the JSON file or a file listing.

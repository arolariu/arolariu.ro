# Action helpers

There are two ways to reach GitHub, Git, and the runner:

| Import                                  | What you get                                                         |
| --------------------------------------- | -------------------------------------------------------------------- |
| `sdk/<entry point>.ts`                  | The exact `@actions/*` API, with its own types, defaults, and errors |
| A helper module, such as `git/index.ts` | A wrapper with the stricter rules below                              |

Import the module you need directly. Use `sdk/` when you need behavior that a wrapper hides. For example, use `sdk/exec.ts` when a nonzero
exit code is a result and not an error.

An SDK function being available does not mean a workflow may use it. OIDC tokens, attestations, deletions, and access to other runs follow
the [workflow rules](../../instructions/workflows.instructions.md#escalation).

## What the wrappers guarantee

| Module                              | Rules to know                                                                                                                                                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exec/`                             | `execChecked` throws `CommandExecutionError` on a nonzero exit and keeps the output                                                                                                                                    |
| `git/`                              | `getChangeSet` compares with the merge base and keeps renames. `getChangedFiles` and `getDiffStats` compare two commits directly. A failed Git command never looks like an empty change                                |
| `environment/`                      | A missing or blank value uses the default; `get` treats "null" and "undefined" the same way. An invalid boolean or integer throws. A snapshot can contain secrets, so never log one                                                                                 |
| `filesystem/`                       | `readJson` does not check the data. For evidence, use `readValidatedJson` or `readTextBounded`, which also limit the size. A failed atomic write keeps the old file. `withTemporaryDirectory` cleans up even after an error |
| `http/`                             | `timeout` limits inactivity, not the total time. A download needs a 2xx response and never replaces a file with a partial one. Unsupported options throw. Call `dispose()` when you are done                           |
| `cache/`                            | Restores only an exact match unless you pass `restoreKeys`. Every key file must exist. Nothing is saved until you call `save`                                                                                          |
| `artifacts/`                        | An upload without a valid artifact ID throws. So does a download whose digest does not match                                                                                                                           |
| `github/`                           | Comment and issue lists are paginated. Comments are matched by their marker text. `getClient()` returns the full Octokit client                                                                                        |
| `comments/`                         | `MarkdownUtils.fence` and `tableCell` make their input safe to embed. `addRaw` does not                                                                                                                                |
| `newman/`, `playwright/`, `vitest/` | Decode JSON reports instead of trusting their shape. Playwright setup errors stay separate from test counts                                                                                                            |
| `reports/`                          | Returns raw report data. `lib/testing/` turns JUnit and TRX results into suites and findings                                                                                                                           |
| `workspace/`                        | Runs the root worker that reads the Nx project graph                                                                                                                                                                   |

## Tests

Test a helper with real temporary files and repositories, and replace only the external service. The
[scripts guide](../README.md#verification) lists the commands.

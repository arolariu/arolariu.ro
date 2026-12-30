# Dependency Migration Troubleshooting

Open this only after a concrete failure. Keep the exact output, stop later phases, and return to the last green phase before you try
something else. Never skip tests, edit a generated lock by hand, weaken analyzers, or hide a peer conflict.

## Resolution Failures

| Failure                                  | Check first                                                                                                    | Stop when                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| npm `ERESOLVE` or a peer conflict        | Peers and engines of the exact target, `npm explain`, the workspace owner, and duplicate majors                | It needs `--force`, legacy peer mode, or a blind override                          |
| NuGet downgrade or version conflict      | The API and tooling catalogs separately, project SDK declarations, and package sources                         | It needs a suppressed diagnostic or mixed ownership in one project                 |
| pip `ResolutionImpossible`               | `Requires-Python` and the FastAPI, Pydantic, Starlette, and httpx constraints together, in a clean environment | It needs an unsupported runtime or an undocumented bypass                          |
| A lock changed without a manifest change | Working directory, package-manager version, registry, and workspace owner                                      | A clean run from the right owner still gives unexplained drift                     |
| A codemod changed unexpected files       | The tool, its input, and the scope it accepts                                                                  | It cannot be scoped, or it touches workflows, infrastructure, auth, or another app |

## Misleading Signals

- **Tests pass but coverage drops.** The library may no longer call a selector or callback while the output stays the same. Use a supported
  compatibility path or document a hold. Do not lower thresholds.
- **Timeouts.** Reproduce the narrow case without other heavy jobs, and check documented new defaults. Longer timeouts and repeated full
  runs do not find the cause.
- **A filtered run fails full coverage.** That is a property of the partial run, not a regression.
- **The resolver succeeds but imports fail.** Metadata compatibility does not prove runtime symbols. Import the real application.
- **Metadata works but the artifact download fails TLS.** Keep certificate verification. Use an official alternative feed or a hash-verified
  download. Do not switch to a stale mirror or keep an accidental source change.
- **The SDK package changed but the tool did not.** Check the version of the compiler, runner, or SDK that actually runs.
- **The documentation build lacks reference pages.** Check the preparation command and mode first. A preview of authored pages is not a full
  build.

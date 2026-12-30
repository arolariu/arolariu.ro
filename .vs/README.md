# Visual Studio

Open `arolariu.slnx` and set `tooling/src/AppHost` as the startup project. F5 then starts the full stack through Aspire. The
[development guide](../DEVELOPMENT.md) owns setup, addresses and debugging.

| Part                               | In Visual Studio 2026                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| API and `tooling/`                 | Native. The debugger attaches to the API that the AppHost starts, and Test Explorer lists the tests                                        |
| Aspire dashboard                   | Also available in the Aspire tool window                                                                                                   |
| Website, CV, docs and status sites | Open as `.esproj` projects. Debug their Node.js processes with **Attach to Process**; large refactorings are faster in VS Code             |
| Python `exp` service               | Debugs through Aspire's Python integration                                                                                                 |
| Vitest, Playwright and Newman      | Run them in a terminal, for example `npm run test:unit`                                                                                    |
| Copilot                            | The agents in `.github/agents` appear in the agent picker. Check that the servers in `.github/mcp.json` were found before you rely on them |

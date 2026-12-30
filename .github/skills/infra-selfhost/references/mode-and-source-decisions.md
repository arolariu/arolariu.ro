# Mode and Source Decisions

The [local-environment runbook](../../../../infra/Local/readme.md) owns how each mode starts, stops, stores data, and uses certificates.
This file tells you which source to read for the current value. Never rely on a remembered port, URL, or service list.

## Owners

| Mode       | Behavior                                                                    | Read                                                                         |
| ---------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Aspire     | The AppHost runs applications natively and only the databases in containers | `scripts/container-runtime/aspire.ts`, `tooling/src/AppHost/Program.cs`      |
| Selfhost   | Four Compose projects run everything in containers                          | `scripts/container-runtime/selfhost.ts`, `infra/Local/**/docker-compose.yml` |
| Standalone | One development target without the rest of the stack                        | Root `package.json` and the nearest `AGENTS.md`                              |
| Ad hoc     | One image or one Compose file                                               | `scripts/container-runtime/{image,compose}.ts`, `infra/containers/**`        |

Use standalone only when missing dependencies are intended or already running. An API or website symptom usually needs its upstream
services.

`scripts/container-runtime/selection.ts` owns the accepted engines, `adapters.ts` the executable for each operation, and `preflight.ts` the
engine and Compose checks. Rancher uses its own Docker-compatible backend; that does not make Docker Desktop supported.

## Startup Order

- **Aspire:** `LocalApplication.WireStartupDependencies` in `tooling/src/AppHost/LocalApplication.cs`, with `WaitFor`, `WaitForCompletion`,
  and health checks in the slices beside it.
- **Selfhost:** `buildSelfhostPlan` in `scripts/container-runtime/selfhost.ts`. Storage starts with `--profile selfhost`, which also starts
  exp. No Compose file declares `depends_on`, so the order between projects comes only from this plan.

Recover in the same order: engine, ports, databases, bootstrap, exp, API, website.

## URLs and Health

| Need                                       | Source                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| Aspire dashboard and telemetry bindings    | `tooling/src/AppHost/Properties/launchSettings.json`                                |
| Aspire endpoints, ports, and health paths  | The slices under `tooling/src/AppHost`, and `Constants.cs`                          |
| Selfhost ports and container health checks | `infra/Local/**/docker-compose.yml`                                                 |
| Selfhost HTTPS routes                      | `scripts/container-runtime/traefik.ts`                                              |
| Image health commands                      | `infra/containers/Dockerfile.*`                                                     |
| API health                                 | `MapHealthChecks` under `sites/api.arolariu.ro/src/Core/Domain/General/Extensions/` |
| exp liveness and readiness                 | `sites/exp.arolariu.ro/api/health.py`                                               |
| Website health, including upstream checks  | `sites/arolariu.ro/src/app/api/health/route.ts`                                     |

A service without its own probe has only a serving endpoint. Test it, but do not call it a health contract. The Healthchecks web page is not
a substitute for container health or a direct probe.

## Commands

Take the script name from the root `package.json` each time. Pass `--engine` only to scripts that select a container engine.

```text
npm run <script> -- --engine <rancher|podman> <arguments>
npm run containers:compose -- --engine <engine> --file <compose-file> -- ps
npm run containers:compose -- --engine <engine> --file <compose-file> -- logs --tail <lines> <service>
```

The selfhost log script covers only exp, the API, and the website. Use the Compose form for the others.

To find what owns a port in PowerShell, read the listener and then the process. Stop only that process, and only when it is the service you
were asked to stop:

```powershell
Get-NetTCPConnection -LocalPort <port> | Select-Object LocalAddress,LocalPort,State,OwningProcess
Get-CimInstance Win32_Process -Filter 'ProcessId = <owning-process-id>' |
  Select-Object ProcessId,Name,ExecutablePath,CommandLine
```

## First Source for a Failure

| Symptom                                 | Read first                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Wrong or missing engine                 | The preflight output and `selection.ts`. Never bypass the wrapper                                                   |
| Container name or network collision     | The preflight warning, then the owning Compose project                                                              |
| SQL is unhealthy                        | Query readiness, then the password variable name and host mapping                                                   |
| Cosmos is unhealthy                     | Emulator logs. Allow a cold start before anything else                                                              |
| Uploads fail                            | CORS and container bootstrap, not only the storage connection                                                       |
| exp starts but is not ready             | Its readiness response, which reports missing configuration. Fix it before the API                                  |
| Generated Aspire configuration is wrong | `ExpConfigGenerator.cs`. The developer's `config.docker.json` is the source; the output is generated                |
| API or website is unhealthy             | The named entry in its health response, then that dependency                                                        |
| Telemetry export fails                  | The endpoint, protocol, and scheme in `launchSettings.json` and `ExpResources.cs`. Do not turn off TLS or telemetry |
| Image build fails                       | The target and generated prerequisites in `scripts/container-runtime/image.ts`, at the first failing stage          |

The runbook's [troubleshooting table](../../../../infra/Local/readme.md#troubleshooting) covers the common selfhost causes.

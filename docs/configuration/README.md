# How configuration works

`exp.arolariu.ro` is the **only** place the platform stores, creates, reads, and updates configuration. There is no `.env` file, no
`appsettings` value, and no environment-variable fallback for a value exp owns. A client that cannot read a value from exp fails or keeps
its last known value; it never substitutes one from somewhere else. (The API's `appsettings.json` still holds static text that is not
configuration: log levels, `AllowedHosts`, and the public Terms and Conditions served at `/terms`.)

The environment supplies only what a client needs to _find_ exp and to say who it is. These are the variables each client reads; none of
them holds a value exp owns:

| Client                 | Variables it reads                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API                    | `EXP_PROXY_URL`, `AZURE_CLIENT_ID`, `INFRA` to reach exp (the host also reads platform variables such as `ASPNETCORE_ENVIRONMENT`; Aspire also injects `LOCAL_DEVELOPMENT_IDENTITY_URL` for local Swagger only) |
| Website server         | `EXP_PROXY_URL`, `INFRA`, `AZURE_CLIENT_ID`, `WEBSITE_INSTANCE_ID`, `SITE_ENV`, `NEXT_PHASE` (skips the fetch during a build), `COMMIT_SHA`                                                                     |
| Website build launcher | `EXP_PROXY_URL`, `SITE_ENV` (the label), and `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, `COMPUTERNAME`, `HOSTNAME` for its instance name                                                                            |
| Local identity service | the exp URL and `LOCAL_SWAGGER_ORIGIN` that Aspire injects                                                                                                                                                      |

A process also reads variables that its platform or an SDK owns, none of which is a value exp could serve because each is needed before exp
can be asked. The website starts its OpenTelemetry exporters before it fetches exp's run-time document, so their target comes from
`APPLICATIONINSIGHTS_CONNECTION_STRING` (an App Service setting) or `OTEL_EXPORTER_OTLP_ENDPOINT` (set by Aspire); with neither, it exports
no telemetry. The Azure credential reads `IDENTITY_ENDPOINT`, `MSI_ENDPOINT`, and the `AZURE_*` variables, and the trace names its instance
from `HOSTNAME`. The rest are build stamps and operational switches, not configuration: `COMMIT_SHA` and `TIMESTAMP` (set by the build),
`SITE_NAME` and `SITE_URL` (public values the launcher baked from exp's build-time document; the website's health endpoint reports them),
`OTEL_SUPPRESS_HEALTH_TELEMETRY` (API and website; silences health-probe telemetry unless it is `false`), and `NEXT_RUNTIME` (set by
Next.js). Every value that configures behavior is read from exp.

## Who reads what

```mermaid
flowchart LR
    Operator([Operator]) -->|/admin| EXP[exp.arolariu.ro]
    EXP --- Store[(App Configuration<br/>emulator or Azure)]

    Launcher[Website build launcher<br/><i>website-build</i>] -->|GET /build-time?for=website| EXP
    Web[Website server<br/><i>website-server</i>] -->|GET /run-time?for=website<br/>at startup, then when stale| EXP
    Web -->|GET /config?name=...| EXP
    Api[API<br/><i>api</i>] -->|GET /build-time?for=api<br/>and /run-time?for=api| EXP
    Ident[Local identity service<br/><i>local-identities</i>] -->|GET /config?name=Auth:JWT:*| EXP
```

## Two value classes

Every key is either **run-time** or **build-time**, and exp publishes which. The admin page shows it in the **Applies** column.

|           | Run-time                                           | Build-time                                       |
| --------- | -------------------------------------------------- | ------------------------------------------------ |
| Meaning   | Swapped in a running process; no restart           | Fixed when the process builds or starts          |
| Secrets   | Yes (connection strings, JWT secret, API keys)     | Never a secret on the website                    |
| API       | Nine keys (see below)                              | `Endpoints:Observability:Telemetry`              |
| Website   | Ten required keys, one optional, two feature flags | Eight keys, four of them baked into the build    |
| To change | Edit in exp and wait one refresh interval          | API: edit and restart. Website: edit and rebuild |

- **API run-time keys:** `Auth:JWT:Secret`, `Auth:JWT:Issuer`, `Auth:JWT:Audience`, `Identity:Tenant:Id`, `Endpoints:Database:SQL`,
  `Endpoints:Database:NoSQL`, `Endpoints:Storage:Blob`, `Endpoints:AI:OCR`, `Endpoints:AI:OCR:Key`. The API rebuilds its Cosmos and Azure
  OpenAI clients when their values change and swaps the others in `IOptionsMonitor<AzureOptions>`.
- **API build-time key:** `Endpoints:Observability:Telemetry`, because tracing, metering, and logging exporters are wired once at startup.
  It must be present in exp, but an empty value is accepted and simply runs the API without an exporter; every run-time key needs a real
  value.
- **Website build-time keys baked by the launcher:** `Site:Environment`, `Site:Name`, `Site:Url`, `Auth:Clerk:PublishableKey`. The document
  also lists `Auth:JWT:Issuer`, `Auth:JWT:Audience`, `Endpoints:Service:Api`, and `Endpoints:Storage:Blob`; the launcher ignores them and
  the running website reads them live, so an edit to one of them needs no rebuild and the **Applies** column lists no website for them.

> **Run-time values update in place. Build-time values need a restart (API) or a rebuild (website).**

### The Clerk secret is the one exception

`Auth:Clerk:SecretKey` is a run-time key, and the website snapshot refreshes it like the others. But `@clerk/nextjs` reads
`CLERK_SECRET_KEY` once, when it is imported, so the website copies the value into `process.env` at startup only. A change in exp is logged
as `Runtime configuration changed in exp and needs a restart to take effect` (naming the key, never the value) and takes effect when the
website process restarts. exp's `/admin` page says the same in its **Applies** column (`restart/rebuild: website`), although the key stays
in the run-time document only, so the secret is never moved into a build-time document. Making it live would need a new
`CLERK_ENCRYPTION_KEY` secret and a catalog change, which is outside this contract.

## The protocol

All calls are server to server. Never call exp from browser code.

| Endpoint                                  | Returns                                                     | Used by                               |
| ----------------------------------------- | ----------------------------------------------------------- | ------------------------------------- |
| `GET /api/v1/run-time?for=api\|website`   | The whole run-time document: `config`, `features`, interval | API (startup and refresh), website    |
| `GET /api/v1/build-time?for=api\|website` | The build-time document                                     | API (startup), the build launcher     |
| `GET /api/v1/config?name=<key>`           | One key with its metadata                                   | Website feature flags, local identity |
| `GET /api/ready`                          | Whether exp can read its configuration store                | Aspire and Compose health probes      |

Every document carries `contractVersion` (`"1"`), a `version` (a hash of the key **names**, so it does not change when a value changes),
`refreshIntervalSeconds` (default 300), and `fetchedAt`. The shared examples live in [`fixtures/`](./fixtures) and are read by the exp, API,
and website tests, so the clients cannot drift from the service.

### Headers

| Header           | Meaning                                                      | Example                 |
| ---------------- | ------------------------------------------------------------ | ----------------------- |
| `X-Exp-Target`   | Which document set to serve (`api` or `website`)             | `website`               |
| `X-Exp-Client`   | Logical client name; low cardinality                         | `website-server`        |
| `X-Exp-Version`  | Client build: the commit (website) or assembly version (API) | `abc123`, or `dev`      |
| `X-Exp-Instance` | This process: host name plus a process nonce or id           | `host-1234abcd`         |
| `User-Agent`     | `<client>/<version>`                                         | `website-server/abc123` |
| `X-Request-Id`   | Correlation id; the website sends its trace id               | 32 hex characters       |

exp keeps an incoming `X-Request-Id` only when it is 1 to 64 characters of letters, digits, and `._:-`; anything else is replaced with a
generated id, because the id is echoed in a response header and written to every log line.

Client names are `api`, `website-server`, `website-build`, and `local-identities`; a missing, malformed, or reserved (`other`, the overflow
label) one is `unknown`.

**The identity is attribution only.** exp never uses it to decide what a caller may read; the bearer token (Azure) or local trust decides
that, and a forged `X-Exp-Client` gets exactly the answer the same request without it would. exp sanitizes it (name must match
`^[a-z][a-z0-9-]{1,39}$`; version and instance use only letters, digits, and `._+:-` with anything else replaced by `_`, at most 64
characters), tracks at most 32 names (overflow is `other`) and 64 client records, and shows them in three places: one structured log line
per request (no values; the stage is `run-time`, `build-time`, `config`, or `other`), `/api/health` (`connectedClients`,
`configResponsesByClient`), and the **Connected clients** table on `/admin`. The log line covers every request, including rejected ones,
which is how a refused caller is diagnosed; the health counters and the table record only requests exp served (answered `2xx`), so an
unauthenticated caller cannot fill them. Each exp process shows only what it saw.

### Outcomes

Clients return a typed outcome instead of `null`. The API returns an `ExpDocument` whose `Outcome` is an `ExpReadOutcome`; the website
client returns a discriminated result or throws a typed error.

| Situation                                            | API `ExpReadOutcome` | Website                                                           |
| ---------------------------------------------------- | -------------------- | ----------------------------------------------------------------- |
| A valid document                                     | `Ok`                 | `{kind: "document"}`                                              |
| `401` or `403`: the credential is the problem        | `Unauthorized`       | `{kind: "status"}` (the status is kept)                           |
| `404`: the address is wrong, not the service down    | `NotFound`           | `{kind: "status"}`                                                |
| Another `4xx`: the request cannot succeed if retried | `Rejected`           | `{kind: "status"}`; a refused single key is `ExpReadRefusedError` |
| `500` with `missingRequiredKeys`                     | `MissingKeys`        | `{kind: "status"}`                                                |
| `5xx` other than the above                           | `Unavailable`        | `{kind: "status"}`                                                |
| Any other status, such as a `3xx` redirect           | `Unavailable`        | `{kind: "status"}` (a redirect is never followed)                 |
| `408` or `429`: transient, retry later               | `Unavailable`        | `{kind: "status"}`                                                |
| Timeout or network failure                           | `Unavailable`        | `ExpRequestError` (stage `authentication` or `http`)              |
| A body that is not the document                      | `Unavailable`        | `{kind: "malformed"}`                                             |

A run-time document with a required key absent is answered `500` with `missingRequiredKeys` (key names only). The clients treat it as a
failure, not as a partial document.

Retries are narrow. At startup the API makes up to three attempts and retries every `Unavailable` outcome: a timeout or network failure,
`408`, `429`, any other `5xx`, any status outside `2xx`, `4xx`, and `5xx` (a redirect, for example), and a body that is not the document.
`Unauthorized`, `NotFound`, `Rejected`, and `MissingKeys` come back at once, because repeating the same request would not change them. The
website retries only a request whose deadline expired (three attempts in the cloud, one locally); any status answer, including a `5xx`,
fails startup at once. A background refresh makes a single attempt in both clients and leaves the next one to the back-off.

## Freshness and failure

A value edited in exp reaches a running client in two steps: exp reloads its snapshot every `refreshIntervalSeconds` (default 300), and the
client then reads it on its own cadence. The API polls on the same interval. The website has no timer: the first read after the interval
expires starts a background refresh and is still answered with the old value. Typical delay is about 5 minutes and the worst case about 10
while the service is in use; a website process that nobody calls stays as it was until the next call.

| Situation                              | API                                                                                                     | Website                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edit a run-time value                  | Live after exp's refresh and the next poll                                                              | Same, once a read triggers the refresh                                                                                                                                                               |
| Edit a build-time value                | Logged, `exp` health turns `Degraded`; applied on restart                                               | Applied on rebuild (the values are baked in)                                                                                                                                                         |
| exp down at process start              | Three attempts (2 s base, 25 % jitter), then the host does not start                                    | A request that times out is retried (three 30 s attempts in the cloud, one 2 s locally, plus up to 30 s per attempt to acquire the Azure token); a refused connection or `5xx` fails startup at once |
| exp down while running                 | Keeps the last known values, logs each failure, retries with backoff                                    | Keeps the last known values, warns on each failed refresh, tries again 30 s later                                                                                                                    |
| A refreshed document is invalid        | Rejected (wrong target, a non-string value, or a missing or blank required key); last known values kept | Rejected (wrong environment, missing or blank required key); last known values kept                                                                                                                  |
| Build-time read fails, run-time OK     | Run-time values are applied; the cycle counts as failed (backoff, health)                               | Not read by the running server                                                                                                                                                                       |
| Required key removed or blanked in exp | Rejected as above; `exp` health `Degraded` after three failed refreshes                                 | Rejected as above                                                                                                                                                                                    |

- **API.** `AddExpConfiguration` (`sites/api.arolariu.ro/src/Common/Configuration/Exp/`) reads the run-time and build-time documents at
  startup, binds them to `AzureOptions`, and `ExpRefreshService` re-reads the run-time document on the published interval (kept within 30 s
  and one hour, spread by 10 %). It swaps the options only when a value changed, logs the changed **key names**, and never logs a value. The
  JWT validators read the live options, so a rotated secret is accepted without a restart. Every rebuild of the options (after a refresh or
  a configuration reload) ends by applying the newest published values, so a reader can never be handed the startup values again.
- **Website.** `sites/arolariu.ro/src/lib/config/exp/` holds the client, snapshot, cache, and policy modules; `configProxy.ts` is the public
  facade. The website's token minters (`/api/user` and `fetchBFFUserFromAuthService`) read the signing secret, issuer, and audience from it,
  so nothing about a token is hard-coded. The snapshot is **stale-while-revalidate**: a read older than the interval is answered from the
  snapshot while one shared background refresh runs. There is no timer, so a process nobody asks does not poll. Keys outside the snapshot
  (the feature flags) use the per-key cache with the TTL exp declares and a 30 s circuit breaker that serves the stale value while open.

## Rotating the JWT secret

The website signs tokens and the API validates them. Each picks up a rotated `Auth:JWT:Secret` on its own cadence, so for up to about 10
minutes one side holds the old value and the other the new one. The API does not accept two secrets at once. The same applies to
`Auth:JWT:Issuer` and `Auth:JWT:Audience`: the website signs with the values exp serves and the API validates against them, so change those
the same way. Rotate in four steps, and treat the rotation as done only when each process has logged that it adopted the value (or started
after exp published it, see below):

1. Edit `Auth:JWT:Secret` in exp.
2. Wait at least two refresh intervals (10 minutes by default). The API polls on its own. It has adopted the value when it logs
   `exp run-time configuration changed; applied keys: Auth:JWT:Secret.`
3. Make the website refresh. It has no timer, so the first read after its snapshot goes stale only _starts_ a refresh and is still answered
   with the old value. `GET /api/user` reads the secret, so request it (or load any signed-in page) on **every website instance**, wait a
   few seconds, and request it again. An instance has adopted the value when it logs `Runtime configuration refreshed from exp` with
   `changedKeys` containing `Auth:JWT:Secret`.
4. If an instance logs `Runtime configuration refresh failed; serving the last known values` instead, it is still signing with the old
   secret. It retries on the first read 30 s later; investigate the `reason` in that log if it repeats. Until every API and website instance
   has logged adoption, a token signed with one secret can be rejected by the side that has not refreshed yet, so users may see a failed
   request and must retry.

An instance that started _after_ exp published the new value loaded it at startup, so it never logs a change. Its startup line carries only
a count (`[exp] Loaded N config keys` for the API, `Private runtime environment configuration initialized` for the website), never a key
name, and a value that cannot be read stops the process from starting at all. Count such an instance as adopted when its process start time
is later than the edit plus one exp refresh interval (5 minutes by default; an edit made through a local exp's admin page is published at
once), because exp itself republishes only on that interval. The rule is approximate: a starting instance can be served the previous
snapshot by an exp that is mid-refresh. Any instance that started earlier, or that you are unsure about, needs the log line from step 2 or
3, or a restart once exp has published the edit.

To shorten the window on a local machine, lower `EXP_CONFIG_REFRESH_INTERVAL_SECONDS` (see [Running it](#running-it)).

The local Swagger identity service (`local-identities`) is the exception to "live": it reads `Auth:JWT:Secret`, `Auth:JWT:Issuer`, and
`Auth:JWT:Audience` from exp once, when it starts, and keeps minting persona tokens with them. After you change any of the three locally,
restart that resource (from the Aspire dashboard, or with `aspire resource <name> restart`, the name as listed by `aspire describe`), or the
API will reject the persona tokens it mints until you do. The **Applies** column says the same (`restart/rebuild: local-identities`) for
those three keys; that consumer exists only in local development.

## Adding a key

1. **exp.** Add the key to the right target index in `sites/exp.arolariu.ro/config/catalog.py`, choosing run-time or build-time, and add its
   description and usage text. Add a value to `sites/exp.arolariu.ro/config.local.example.json` so a fresh local environment has it.
2. **API.** Add one row to the table in `ExpKeys.cs` that maps the key to its `AzureOptions` property. If a long-lived SDK client is built
   from it, register that client with `AddLiveClient` so a changed value rebuilds it.
3. **Website.** Read a run-time key with `fetchConfigValue("<key>")` from `src/lib/config/configProxy.ts`; it is served from the live
   snapshot. To make startup fail when the key is missing or blank, add it to `RUNTIME_REQUIRED_KEYS` in `src/lib/config/exp/snapshot.ts`.
   For a public build value, add it to the launcher's allow-list in `scripts/commands/exp/env.ts`.
4. **Fixtures.** Update the files in [`fixtures/`](./fixtures); the exp, API, and website tests read them.
5. **Verify.** `npm run test:exp`, the two backend test projects, and `npx vitest run src/lib/config` in `sites/arolariu.ro`.

## Running it

- Aspire (`npm run dev -- --engine rancher`) starts the App Configuration emulator, then exp, which seeds the emulator from the gitignored
  `sites/exp.arolariu.ro/config.local.json` (it adds only the keys the emulator lacks, so admin edits survive restarts). Edit values at
  `https://127.0.0.1:5002/admin`. See [infra/Local/readme.md](../../infra/Local/readme.md).
- To watch a change propagate in seconds instead of minutes under Aspire, set `EXP_CONFIG_REFRESH_INTERVAL_SECONDS=30` in the shell before
  `npm run dev`. exp publishes that as `refreshIntervalSeconds`, and the clients honor it within their 30 second to one hour bounds.
  Selfhost takes the value from `infra/Local/Storage/docker-compose.yml` instead.
- The exp service itself: [sites/exp.arolariu.ro/README.md](../../sites/exp.arolariu.ro/README.md).

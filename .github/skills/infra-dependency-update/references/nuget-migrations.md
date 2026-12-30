# NuGet Migrations

Open this after live inspection shows that NuGet owns the dependency.

## Ownership

- [`sites/api.arolariu.ro/Directory.Packages.props`](../../../../sites/api.arolariu.ro/Directory.Packages.props) owns every API package
  version. Projects declare the use without a version, and each one commits a `packages.lock.json`.
- [`sites/api.arolariu.ro/Directory.Build.props`](../../../../sites/api.arolariu.ro/Directory.Build.props) owns the API target framework,
  language, and compiler policy.
- [`tooling/Directory.Packages.props`](../../../../tooling/Directory.Packages.props) owns the tooling versions. It is independent of the API
  catalog, and its projects commit no lock.
- The AppHost SDK version stays in [`AppHost.csproj`](../../../../tooling/src/AppHost/AppHost.csproj).

Do not add an inline version to a centrally managed project, or assume that one catalog governs the other. Do not infer or create a lock for
a project that has none.

## Before Approval

1. Find the central, project-local, and SDK declarations, every consumer, and the configuration, registration, serialization, and test uses.
2. Check target frameworks, dependencies, and advisories for the exact target. Warnings are errors, so check analyzer changes too.
3. For Azure and provider SDKs, compare constructors, methods, models, serialization, and lifecycle with the Broker that uses them. For
   ASP.NET, EF, and serialization packages, compare coupled runtime packages, defaults, and wire or stored shape.
4. For packages that the shared framework also supplies, inspect the runtime image and the published output. A newer
   `Microsoft.Extensions.*` or ASP.NET implementation copied beside the app bypasses servicing from the `aspnet` image. Keep those on the
   runtime's version unless a separate servicing plan is approved. Independent packages such as `Microsoft.Extensions.AI` are not affected.

List packages only against a named project and with implicit restore off, because the SDK otherwise restores:

```powershell
dotnet package list --project <PROJECT> --no-restore --include-transitive
```

Use `--no-restore` for vulnerability and deprecation queries too. If the assets are missing or stale, record that limit. Restore, update,
and `dotnet add package` need approval.

## After Approval

1. Change the version at its owner and restore the affected projects.
2. Review each existing lock before you edit source. For tooling, compare the restored graph with the one you recorded, and do not add a
   lock.
3. Move one group of consumers at a time and run its smallest build and tests. Add the contract tests that the package can affect:
   `DocumentIntelligenceRecordContractTests` for provider records, `AnalysisPersistenceSerializationTests` for storage, and
   `InvoiceResponseTransportContractTests` for HTTP.
4. Prove startup and registration, plus the emulator or provider boundary that the migration needs.

## Retire Security Workarounds

After you upgrade a parent package, look again at references and pins that exist only for a transitive advisory:

1. Find the advisory, its fixed range, the original path, and whether the code uses the package directly. A central version entry alone
   proves neither a direct dependency nor an override.
2. Remove only the workaround in an isolated restore, and check the resolved versions in every affected project.
3. If every path is fixed or gone, remove the declaration, the reference, and its comment together. Otherwise keep the smallest mitigation
   and record the path that is still vulnerable.

## Rollback

Restore the prior versions at their owner, restore the projects, and regenerate only locks that existed. The API locks make the exact graph
restorable. For tooling, compare the restored graph with the recorded one and state the limit.

## Stop When

- The target does not support the current framework or runtime.
- One project would mix central and local versions.
- A conflict would be hidden by a suppression or an unexplained direct reference.
- Serialization, auth, stored data, or public HTTP behavior changes without separate approval.

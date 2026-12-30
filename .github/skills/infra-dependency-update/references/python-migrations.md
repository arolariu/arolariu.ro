# Python Migrations

Open this after live inspection shows that Python requirements or the Python runtime own the dependency. Paths are relative to
`sites/exp.arolariu.ro/`.

## Ownership

- `requirements.txt` owns the production specifiers, including one compatible-release (`~=`) range.
- `requirements-dev.txt` includes the production file and adds test, lint, and documentation tools.
- `pyproject.toml` owns the runtime floor, the Ruff and pytest configuration, and build constraints. It is not the application's dependency
  list.
- Two images install the production layer: this folder's `Dockerfile` for CI, and `infra/containers/Dockerfile.exp` at the repository root
  for selfhost. A runtime, base-image, or install-flag change touches both.
- `project.json` defines the local test and lint targets.

Keep that layering. No Python lock is committed, so exact direct specifiers still leave the transitive graph open.

## Before Approval

1. Find the exact specifier and every import, configuration key, fixture, and startup use.
2. For FastAPI or Pydantic, compare validation, serialization, model configuration, exception handling, OpenAPI, the test client, and the
   compatible Starlette and httpx versions.
3. For Ruff or pytest, compare rules, discovery naming, fixtures, async behavior, warnings, and plugins.
4. Resolve the proposed graph with a pip dry run that ignores installed packages and reports to standard output.
5. Check the production image separately from the development environment.

`pip check`, `pip inspect`, and registry queries are allowed. Installing into any environment, writing a snapshot, or building an image is
not.

## After Approval

1. Decide the rollback guarantee first. A `pip freeze` dump shows drift but cannot restore a graph; a fully pinned, hash-verified file or a
   retained image can.
2. Change the specifier in its owning file, install into a clean environment, and review the transitive changes before you edit source.
3. Move one group at a time: models, routes, telemetry and lifespan, tests and tools, then the images.
4. Start the application and call the health and configuration routes. If a runtime package changed, prove the install in the production
   image.
5. Confirm that no import works only because of a stale local package.

Without a restoring artifact, rollback restores the requirement files and source and resolves again. Say so in the packet, and report the
drift.

## Stop When

- The target excludes the current Python runtime or platform.
- Exact rollback is required but no restoring artifact was approved.
- A tool would reformat files outside the approved scope.
- HTTP, OpenAPI, auth, or stored behavior changes without separate approval.

# api.arolariu.ro

The backend of arolariu.ro: a .NET Minimal API that stores invoices and merchants, analyzes receipts, and manages identities.

Versions and commands are in the root [`AGENTS.md`](../../AGENTS.md). The [`AGENTS.md`](./AGENTS.md) in this folder maps the source tree and
holds the rules for a change.

## Run it

From the repository root:

```bash
npm run dev -- --engine rancher   # or podman; starts everything through Aspire
npm run dev:api                   # starts only the API
```

Start only the API when exp and the data stores already run. The [development guide](../../DEVELOPMENT.md) covers setup, modes, and
debugging.

The API listens on port 5000. It uses `https` under Aspire and `http` in the other modes.

| Path                       | Serves                              |
| -------------------------- | ----------------------------------- |
| `/rest/v1`                 | Invoices and merchants              |
| `/auth`                    | Sign-in and other identity requests |
| `/health`                  | Health status                       |
| `/`                        | Swagger UI                          |
| `/swagger/v1/swagger.json` | Swagger document                    |
| `/openapi/v1.json`         | Microsoft OpenAPI document          |

[`playground.http`](./playground.http) holds example requests for an editor with an HTTP client. Under Aspire, Swagger UI can sign you in as
one of the [local personas](../../infra/Local/readme.md#development-data). Keep that control limited to local development.

## Architecture

The API is a modular monolith: one deployment with four bounded contexts. Each topic has one owner:

| Topic                                                       | Read                                                                        |
| ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Bounded contexts, folders, and the direction of calls       | [RFC 2001](../../docs/rfc/2001-domain-driven-design-architecture.md)        |
| Endpoints, services, analysis, product updates, HTTP errors | [RFC 2003](../../docs/rfc/2003-the-standard-implementation.md)              |
| Traces, metrics, logs, and event IDs                        | [RFC 2002](../../docs/rfc/2002-opentelemetry-backend-observability.md)      |
| Code comments                                               | [RFC 2004](../../docs/rfc/2004-comprehensive-xml-documentation-standard.md) |

## Configuration

The API loads its settings from [exp](../exp.arolariu.ro/README.md) at startup and does not start without them. A background service
refreshes them every five minutes. Restart the API when a change must reach everything: clients that are created once, such as the Cosmos DB
client, keep the value from startup.

## Data stores

| Store               | Holds                                                                           |
| ------------------- | ------------------------------------------------------------------------------- |
| Cosmos DB           | Invoices and merchants                                                          |
| SQL Server          | ASP.NET Core Identity data                                                      |
| Azure Queue Storage | Analysis messages                                                               |
| Azure Blob Storage  | Receipt scans. The client uploads them, and the API stores only their location. |

## Category catalogs

Products, merchants, and invoices each have a flat list of categories. The API and the website ship their own copies, so neither needs a
lookup request.

| Application | Catalog files                                                         | Typed definitions                                                                 |
| ----------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| API         | `src/Invoices/Resources/Categories/`, embedded in the assembly        | The enums in `src/Invoices/DDD/ValueObjects/Categories/`                          |
| Website     | [`src/data/categories/`](../arolariu.ro/src/data/categories), bundled | [`src/types/invoices/Category.ts`](../arolariu.ro/src/types/invoices/Category.ts) |

- Each list has 100 numeric IDs, including `Other`. Never renumber a released ID, and never use it again for something else.
- An uncategorized record has the category `null`.
- In an update request, a missing or `null` category keeps the saved value. Send `-1` to clear it.
- A product category marked `isFood` makes its products available as ingredients for recipe generation.

To change a catalog:

1. Edit both copies of the JSON file. They must stay identical, byte for byte.
2. Update the C# enum, the TypeScript definition, and the English, Romanian, and French dictionaries in the same change.
3. Run the parity test from the repository root, then the checks of both applications:

   ```bash
   npm exec --no -- vitest run category-catalog-parity.test.ts --coverage.enabled=false
   ```

4. Release the API and the website as a matched pair. They deploy separately.

## Tests

| Project                               | Covers                      |
| ------------------------------------- | --------------------------- |
| `tests/arolariu.Backend.Core.Tests`   | Core, Core.Auth, and Common |
| `tests/arolariu.Backend.Domain.Tests` | Invoices                    |

Both use MSTest. [RFC 2003](../../docs/rfc/2003-the-standard-implementation.md#testing) lists the suites that protect each contract.

The Postman collection in this folder checks a running API over HTTP. The [scripts guide](../../scripts/README.md#end-to-end-tests) explains
`npm run test:e2e:backend` and its variables. The collection ends by deleting every invoice of the user whose token it uses, so run it only
with a test user. To run it against Aspire, set `E2E_TEST_ENVIRONMENT=aspire` and use the token of a local persona.

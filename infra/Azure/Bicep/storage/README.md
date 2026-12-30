# Storage

This module creates the storage account, the Azure SQL server and its databases, the Cosmos DB account and the container registry.

## Manual steps

Bicep does not open the databases to the applications. After the first deployment:

1. **SQL firewall**: Add a rule for each client that connects, including the API. Bicep defines none.
2. **SQL administrator**: Set a new administrator password. Repeat this after every later deployment.
3. **SQL users**: Create the [database users](../rbac/README.md#sql-database-users).
4. **Cosmos DB**: Give the backend identity a role that reads and writes documents, with `az cosmosdb sql role assignment create`. Account
   keys are turned off, and the Azure role in [`rbac`](../rbac/README.md) only manages the account.

## Storage account

- Account keys are turned off. Sign in with Entra ID or use a user delegation SAS.
- Browsers upload invoice scans directly to the `invoices` container with a short-lived SAS URL. The CORS rule for `arolariu.ro` and
  `dev.arolariu.ro` must therefore keep `PUT`.
- The lifecycle rule covers every block blob. A blob moves to the cool tier 30 days after its last change and to the archive tier after 90
  days. It is deleted after 365 days. An archived scan cannot be read until someone rehydrates it, which can take hours.
- You can restore a deleted blob for 90 days and a deleted container for 7 days. Point-in-time restore reaches back 30 days.
- The API reads its work from the `invoice-analysis` queue. Bicep creates that queue; the applications never create storage resources.

## Databases

- The Cosmos DB partition keys must match the mapping in the API: `/UserIdentifier` for `invoices` and `/ParentCompanyId` for `merchants`.
- Cosmos DB runs on the free tier, with a limit of 1000 RU/s for the whole account. It restores to any point in the last 7 days.
- The secondary SQL database is a serverless free offer. It pauses after an hour without activity, and also when the free limit is used up.
- SQL backups stay in the region, so there is no geo-restore.
- Keep the explicit `dependsOn` lists in `sqlServer.bicep`. Server-level changes share one lock, and parallel changes fail with
  `ConflictingServerOperation`.

## Container registry

CI pushes images with the infrastructure identity, and each App Service pulls with its own identity. The admin user is turned off.

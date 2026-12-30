# Role assignments

Every role assignment for the managed identities lives in this module. Each file covers one target resource and scopes its assignments to
that resource, never to the resource group. `facade.bicep` calls the files directly, so there is no `deploymentFile.bicep`.

| Resource             | Frontend                     | Backend                                | Infrastructure                      |
| -------------------- | ---------------------------- | -------------------------------------- | ----------------------------------- |
| Storage blobs        | Blob Data Contributor        | Blob Data Owner                        | Blob Data Reader                    |
| Storage queues       | Queue Data Reader            | Queue Data Contributor                 | Queue Data Reader                   |
| Storage tables       | Table Data Reader            | Table Data Contributor                 | Table Data Reader                   |
| Container registry   | AcrPull, Repository Reader   | AcrPull, Repository Reader             | AcrPush, AcrPull, Repository Reader |
| App Configuration    | Data Reader                  | Data Reader, Contributor               | Data Reader                         |
| Key Vault            | None                         | Secrets User                           | Secrets User, Reader                |
| SQL server           | None                         | SQL DB Contributor                     | None                                |
| Cosmos DB            | None                         | Cosmos DB Operator                     | None                                |
| AI Foundry           | None                         | Cognitive Services User, `azureAiUser` | None                                |
| App Services         | None                         | None                                   | Website Contributor                 |
| Application Insights | Monitoring Metrics Publisher | Monitoring Metrics Publisher           | Monitoring Metrics Publisher        |

Keep these limits in mind when access fails:

- SQL DB Contributor, Cosmos DB Operator and App Configuration Contributor manage the resource. They do not open its data.
- Container Registry Repository Reader reads a repository but cannot list the repositories in the registry.
- No identity can write App Configuration values or deploy these templates.

## Role IDs that differ from their constant names

Some constants in `constants/roles.bicep` are named after a different role than the one their ID selects. Azure applies the ID, and the
table above follows it.

| Constant                    | Role that the ID selects                                   |
| --------------------------- | ---------------------------------------------------------- |
| `cosmosDbDataOperator`      | Cosmos DB Operator, which manages accounts                 |
| `appConfigurationDataOwner` | App Configuration Contributor, which manages stores        |
| `azureAiUser`               | No built-in role; confirm the ID before you deploy with it |

Verify a role ID against [Microsoft's built-in role list](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles) before
you add or reuse a constant.

## SQL database users

The templates create no database users, and SQL DB Contributor does not open the data. Sign in to the application database as the server's
Entra ID administrator and run [`sql-rbac-uami.sql`](./sql-rbac-uami.sql).

Replace the user names in the script first. `FROM EXTERNAL PROVIDER` looks the name up in Entra ID, so `[backend]` must become
`[<prefix>-uami-backend]` and `[infra]` must become `[<prefix>-uami-infrastructure]`. The script gives both users read, write and schema
rights.

To add an assignment, follow the [role assignment pattern](../../../../.github/instructions/references/bicep.md#role-assignments).

# Identities

This module creates the user-assigned managed identities, the federation that lets GitHub Actions sign in without a stored Azure credential,
and the Entra ID security groups. [Role assignments](../rbac/README.md) lists what each identity may do.

## Managed identities

| Index | Name                           | Used by                                    |
| ----- | ------------------------------ | ------------------------------------------ |
| 0     | `<prefix>-uami-frontend`       | `www-arolariu-ro`, `dev-arolariu-ro`       |
| 1     | `<prefix>-uami-backend`        | `api-arolariu-ro`, `exp-arolariu-ro`       |
| 2     | `<prefix>-uami-infrastructure` | GitHub Actions jobs that run `azure/login` |

The index is a contract. `facade.bicep` and `deploymentFile.bicep` pick identities from the output array by position, and nothing checks
that when the template compiles. If you add, remove or reorder an identity, update every index in both files. Otherwise roles, app settings
and federated credentials move to the wrong identity without an error.

## GitHub Actions sign-in

Only the infrastructure identity has federated credentials: one for the `development` GitHub environment and one for `production`.

- A job that runs `azure/login` must request `id-token: write` and set `environment` to one of those names. Without it, the token matches no
  credential and the sign-in fails.
- The docs, CV and status deployments use Static Web Apps tokens, and npm publishing uses npm trusted publishing. They need no federated
  credential here.
- Keep `@batchSize(1)` on the credentials. Azure rejects parallel creation on the same identity.

## Security groups

Bicep creates `arolariu-JIT-Users` and `arolariu-JIT-Apps` without members or roles. Manage both by hand.

## Gotchas

- Deleting an identity leaves its role assignments behind. Remove them by hand.
- A new name prefix creates new identities with new client IDs. Update the [GitHub secrets](../DEPLOYMENT_GUIDE.md#finish-by-hand)
  afterwards.
- The security groups belong to the Entra ID tenant. Deleting the resource group does not remove them.

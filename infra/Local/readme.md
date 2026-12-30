# Local environment runbook

How to operate the two full-stack modes. **Aspire** runs the applications as native processes and only the databases in containers.
**Selfhost** runs everything in containers. For the first setup and for every address and port, see the
[development guide](../../DEVELOPMENT.md).

Both modes use the same ports, so run one at a time. Their data volumes are separate.

## Aspire

Start with `npm run dev` and stop with Ctrl+C. The [AppHost](../../tooling/README.md) works in this order:

1. It writes `config.aspire.json` from your `config.docker.json`. It replaces the SQL, Cosmos, Blob storage and API endpoints and keeps
   every other value, including your Clerk and JWT settings. It never changes your own file.
2. It starts SQL Server, Cosmos, Azurite and Redis, and creates the database, containers and queue that the API needs. If Azurite is slow,
   the `storage` resource stays unhealthy while its health check tries again.
3. It runs `local-bootstrap`, which seeds the first-use data and exits.
4. It starts `exp`, `local-identities`, `api` and `website`. Each one waits until the one before it is healthy.
5. It runs one `npm install` for the whole workspace. `cv`, `docs` and `status` wait only for that.

Every application has an HTTP health check, so a healthy resource answers requests. The first launch can download the Aspire command line
from your NuGet sources; see the [tooling guide](../../tooling/README.md#development-and-debugging).

### Website certificate

The website runs on HTTPS with Next.js's own development certificate, stored in `sites/arolariu.ro/certificates/`. A local certificate
authority from mkcert signs it.

- **No authority yet.** On the first start, Next.js downloads mkcert, creates the authority and adds it to your trust store. Your computer
  then trusts every certificate that authority signs, so decide whether you want that before you start.
- **Trusted authority, no certificate.** The AppHost issues the certificate from the existing authority.
- **Certificate expires within 14 days.** The AppHost renews it before the website starts. If the authority is missing or not trusted, the
  website does not start, and its console log gives the reason.

The AppHost itself never changes a trust store. It looks for the authority in mkcert's default directory, or in the directory that `CAROOT`
names. It also sets `NODE_USE_SYSTEM_CA=1` for the website, so the website's server trusts the API's development certificate.

### Development data

The first start seeds four fictional people and their invoices:

| Persona | Activity                                                                |
| ------- | ----------------------------------------------------------------------- |
| Bob     | A few invoices in one month, in one region                              |
| Charlie | Light use over two months, in two regions                               |
| Alice   | Regular use over a year in Romania and France, with one deleted invoice |
| Dmitryi | Heavy use over three years in five countries, with large baskets        |

Some receipts have a readable scan image. Dates count back from the first start and do not move when you restart.

The data comes from the four JSON files in `tooling/src/LocalDevelopment.Bootstrap/SeedData`. To use your own copies, set
`SEED_DATA_DIRECTORY` to a directory that holds all four files in the same version. A missing or invalid file stops the seeding before
anything is written. Categories are numbers from the [category catalogs](../../sites/api.arolariu.ro/README.md#category-catalogs); invoices
and products can also use `null`.

### Persistent data and explicit reset

Your data survives restarts. After the first start, `local-bootstrap` stores a receipt in Cosmos (database `primary`, container
`local-development`). While the receipt says that seeding finished, later starts change nothing, so your edits and deletions stay. If the
first start was interrupted, the next one continues with the same dates and writes only what is missing.

A new version of the seed data is never applied to old data. `local-bootstrap` fails instead, and the applications keep waiting. Export what
you need and reset, or go back to the matching code version.

#### Reset the data

1. Export what you want to keep. A reset cannot be undone.
2. Stop other programs that write to the databases.
3. In the Aspire dashboard, open the actions of `local-bootstrap` and choose **Reset local data**.
4. Read the confirmation and accept it.

| Service   | Deleted                                                        | Created again                                                          |
| --------- | -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `cosmos`  | Every database, container and document, including the receipt  | The invoice and merchant containers and the four personas              |
| `storage` | Every blob, queue message and table entity, with its container | The receipt scans and an empty analysis queue. CORS settings stay      |
| `mssql`   | Every database except the system databases                     | The `arolariu-sql` database and its sign-in tables. Server logins stay |

A reset does not touch Redis, the selfhost volumes, older volumes, or the CV, documentation and status sites. It stops the API and the
website first and starts them again when the new data is ready. Creating the sign-in tables is part of a reset only; a normal start does not
create them.

A reset runs only against the containers that this AppHost started, and it checks them again before each step. It needs the dashboard:
without someone to confirm, it refuses to run. After you confirm, it has five minutes to finish.

#### If a reset fails

A reset covers three stores and is not a transaction. A failed or cancelled reset can leave some of them empty, and it does not restart the
API or the website. The dashboard shows which step failed. Fix the cause and run the reset again. If the message says that an application
could not be stopped, stop the AppHost first.

A reset cannot repair a volume that the database engine itself cannot read.

#### Database images and volumes

Aspire pins each database image by digest and pairs it with a volume named after the image version. Both are in
[`Constants.cs`](../../tooling/src/AppHost/Constants.cs).

- Changing an image means a new volume name, so the next start uses an empty store. The old volume stays, and nothing is copied or deleted.
- Cosmos data belongs to the emulator version that wrote it. A newer emulator has failed to read older data, so decide how to keep your data
  before you change that image.
- If the Cosmos volume has its receipt but the storage volume is new, the receipt scans are missing and a normal start does not restore
  them. Copy the blobs from the old volume, or reset.

## Selfhost

Selfhost builds images of the website, the API and exp, and starts four Compose projects: `Management` (Traefik and Healthchecks), `Storage`
(the databases and exp), `Backend` (the API) and `Frontend` (the website). It creates the databases but adds no test data.

### Before the first start

Complete the [first run](../../DEVELOPMENT.md#first-run). Then prepare these values:

1. **Endpoints.** Inside the Compose network, `localhost` is the container itself. Change these keys in
   `sites/exp.arolariu.ro/config.docker.json`:

   | Key                        | Value                                                                                                     |
   | -------------------------- | --------------------------------------------------------------------------------------------------------- |
   | `Endpoints:Database:SQL`   | `Server=mssql,1433;Database=arolariu-sql;User Id=sa;Password=<your password>;TrustServerCertificate=True` |
   | `Endpoints:Database:NoSQL` | `AccountEndpoint=http://cosmosdb:8081/;AccountKey=<emulator key>;`                                        |
   | `Endpoints:Storage:Blob`   | `http://azurite:10000/devstoreaccount1`                                                                   |
   | `Endpoints:Service:Api`    | `http://api:8080`                                                                                         |

   The emulator key is public; it is in [`Constants.cs`](../../tooling/src/AppHost/Constants.cs). Aspire replaces all four values, so one
   file serves both modes.

2. **SQL Server password.** Set `MSSQL_SA_PASSWORD` in the shell that starts selfhost, to the password from the first key. Do not add the
   variable to a `.env` file or a launch profile.
3. **Clerk keys.** Use the same pair in three places: `config.docker.json`, `sites/arolariu.ro/.env` and `infra/Local/Frontend/.env`. The
   image build puts the publishable key into the browser bundle, and the website takes its secret key from exp when it starts. Without
   `infra/Local/Frontend/.env`, Compose uses placeholder keys that only let the container start.

   ```bash
   # infra/Local/Frontend/.env
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```

Selfhost stops before it starts any container when `config.docker.json` or `sites/arolariu.ro/.env` is missing.

### Start, check and stop

```powershell
$env:MSSQL_SA_PASSWORD = "<your password>"
npm run dev:selfhost
```

The command creates the HTTPS certificate when mkcert is available, starts Management and Storage, creates the databases, and then starts
Backend and Frontend. SQL Server and Cosmos can be slow to start, so it retries those steps for about a minute. It then exits, and the
containers keep running.

A running container is not always a ready one. Look for `healthy` in the status column:

```bash
docker ps    # Rancher Desktop
podman ps    # Podman Desktop
```

`npm run dev:selfhost:logs` prints the last lines of exp, the API and the website. For another container, use its Compose file:

```bash
npm run containers:compose -- --file infra/Local/Storage/docker-compose.yml -- logs mssql
```

`npm run dev:selfhost:stop` removes the containers and keeps the data. If a start fails, whatever it already started keeps running until you
stop it.

### Data volumes

SQL Server and Cosmos store their data in the volumes `arolariu-selfhost-mssql-data` and `arolariu-selfhost-cosmos-data`. Stopping never
deletes a volume, and you should not add `--volumes` to a Compose command.

Start and stop both refuse to continue when an existing `mssql` or `cosmosdb` container uses other storage, because removing that container
would delete its data. Copy the data out before you remove such a container yourself.

### Change configuration while it runs

The editor at http://localhost:5002/admin changes values in exp's memory only. exp reads `config.docker.json` again every five minutes and
when it restarts, and your change is then gone. Edit the file for a lasting change.

A changed value reaches the applications at different times:

- The API reads its settings again every five minutes.
- The website keeps the settings it loaded at startup until you restart it. It reads other keys when it needs them.

The [key catalog](../../sites/exp.arolariu.ro/config/catalog.py) of exp lists the keys that each application may read.

### HTTPS

Traefik serves the `https://*.localhost` addresses. It reads its routes from a file that the start command writes and the stop command
removes, and its certificate from `infra/Local/Management/certs/`, which Git ignores.

- **mkcert is installed.** The first start creates the certificate and adds mkcert's authority to your trust store. `npm run setup` can
  install mkcert and do the same with your consent.
- **mkcert is not installed.** Traefik uses its own certificate, and your browser shows a warning.

To replace the certificate, stop selfhost, run this, and start it again:

```bash
cd infra/Local/Management/certs
mkcert -key-file local-key.pem -cert-file local-cert.pem "localhost" "*.localhost"
```

If your computer does not resolve the `*.localhost` names, use the `http://localhost` addresses. You can also add the names to your hosts
file, which needs administrator rights on Windows:

```text
127.0.0.1  website.localhost api.localhost traefik.localhost health.localhost cosmosdb.localhost azurite-blob.localhost
```

## Container engines

`npm run setup` saves your choice and can install the engine with your consent. Docker Desktop is not supported; the commands stop when they
detect it.

### Rancher Desktop

1. Select the **dockerd (moby)** engine.
2. Run `docker version` and check that the server belongs to Rancher Desktop.

Rancher Desktop provides a Docker-compatible engine, so Aspire shows it as `docker`.

### Podman Desktop

1. Create and start a Podman machine.
2. Install a Compose provider and check it with `podman compose version`.

If that command reports a provider from another product's folder, install `podman-compose` and select it:

```powershell
python -m pip install --user podman-compose
$env:PODMAN_COMPOSE_PROVIDER = "<path-to-podman-compose.exe>"
```

### Run one Compose file

```bash
npm run containers:compose -- --file infra/Local/Storage/docker-compose.yml -- up -d
```

Everything after the second `--` goes to Compose. `Management` creates the network that the other files need, so start it first.

## Troubleshooting

For Aspire problems, see the [development guide](../../DEVELOPMENT.md#troubleshooting).

| Problem in selfhost                      | What to do                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| A port is in use                         | Selfhost needs 80, 443, 1234, 3000, 5000, 5002, 6379, 8080, 8081, 8082 and 10000 to 10002. Stop Aspire and other programs that use them        |
| exp does not start                       | Check that `config.docker.json` is valid JSON                                                                                                  |
| The API is unhealthy or keeps restarting | Read its log. The usual cause is an endpoint in `config.docker.json` that still names `localhost`, or a password that differs from the shell's |
| Sign-in fails                            | Use one matching Clerk pair in all three files, then rebuild the website image                                                                 |
| A code change does not show up           | Rebuild that project: `npm run containers:compose -- --file infra/Local/Backend/docker-compose.yml -- up -d --build --force-recreate`          |
| Start stops because of existing storage  | See [Data volumes](#data-volumes)                                                                                                              |

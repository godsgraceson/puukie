# puukie Docker manual

Puukie’s website and API share one application container. PostgreSQL runs in its own container, and Docker Compose starts both. You can follow this manual with Docker Desktop, a terminal, and pgAdmin Desktop on your Mac.

If you want to learn what the student, kitchen, and rider see before reading about Docker internals, start with the [beginner’s guide](beginner-guide.md).

## The pieces of the Docker setup

| Term | What it means in puukie |
| --- | --- |
| **Image** | The packaged code, dependencies, and startup settings. The app image contains Node.js, Express, and the built React website. |
| **Container** | A running instance of an image. `app` runs Express, `db` runs PostgreSQL, and `setup` runs the one-time database commands and then exits. |
| **Dockerfile** | The recipe for creating the app and setup images. It tells Docker what to copy, install, build, and run by default. |
| **Compose file** | The configuration that puts the containers on the same network and defines the order they start, the ports available to your Mac, and where PostgreSQL stores its files. |
| **Volume** | Storage that can outlive a container. PostgreSQL writes its files to the named volume `puukie_postgres-data`. A replacement database container can attach the same volume. |
| **Root `.env`** | The local settings Compose reads at startup, including the PostgreSQL password and the signing secret for staff login tokens. The Docker build excludes this file. |

The core files are [Dockerfile](../Dockerfile), [compose.yaml](../compose.yaml), and [.dockerignore](../.dockerignore).

For automatic payment and refund notifications, follow [Local webhooks with Docker and ngrok](payment.md#local-webhooks-with-docker-and-ngrok). The optional [webhook overlay](../compose.webhook.yaml) adds a proxy on loopback port 18081. Only an explicit tunnel command publishes that proxy. The [Jenkins workflow](jenkins.md) tests it privately with disposable data.

## Build and start puukie step by step

### 1. Build the images

Start Docker Desktop or Docker Engine with Compose. From the repository root, validate the Compose configuration and build the images. For a fresh checkout, create the root `.env` first. [README quick start](../README.md#run-with-docker-compose)

```bash
pwd
ls compose.yaml Dockerfile
docker compose config --quiet
docker compose build
```

Look for `npm ci`, `prisma generate`, and `vite build` in the build output. Docker reports `CACHED` for steps whose results it can reuse.

### 2. Start the containers

```bash
docker compose up -d --wait
docker compose ps -a
```

Expect `db` and `app` to show `Up (healthy)` and `setup` to show `Exited (0)`. The setup job exits when it finishes the migrations and catalog import. Open the site on port 8080. If you configured `PUUKIE_HTTP_PORT`, use that port in the URL and the commands below. [Puukie on localhost](http://localhost:8080) · [Compose startup conditions](https://docs.docker.com/compose/how-tos/startup-order/)

### 3. Read the startup logs

```bash
docker compose logs --tail=30 db
docker compose logs --tail=30 setup
docker compose logs --tail=30 app
```

| Service | Expected startup logs |
| --- | --- |
| `db` | `database system is ready to accept connections`. On later starts, `Skipping initialization` means PostgreSQL found an existing data directory in the volume. |
| `setup` | Prisma reports the `puukie` database at `db:5432`, then reports the migration and catalog import results. The first verified import added 17 restaurants and 2,351 menu items. A repeat setup can report zero additions when the catalog is already present. |
| `app` | `puukie API running on http://localhost:5001`. This is Express’s port inside the container. Compose publishes port 8080 on the host by default. |

If `setup` exits with a nonzero code, read its logs first. Compose waits for successful setup before starting a new application container.

### 4. Verify the app can read PostgreSQL

Check HTTP reachability first.

```bash
curl -fsS http://localhost:8080/api/health
curl -fsS http://localhost:8080/api/ready
```

Expect `{"status":"ok","name":"puukie API"}`. The health endpoint checks Express itself. The second command should return `{"status":"ready"}` after Express reads the payment table. A 503 here points to a database, permission or migration problem. The catalog endpoint exercises the database connection because it reads published restaurants through Prisma. Count the API results with Python 3.

```bash
curl -fsS http://localhost:8080/api/restaurants |
  python3 -c 'import json, sys; print(len(json.load(sys.stdin)))'
```

Run the matching count directly in the database container. The `archived = false` filter matches the public catalog.

```bash
docker compose exec -T db psql -U puukie -d puukie \
  -c 'SELECT COUNT(*) FROM "Restaurant" WHERE archived = false;'
```

The original import had **17** restaurants. After the demo seed there were **18**, including the Test Kitchen. Your count can change as restaurants are added, seeded, or archived. A successful catalog response shows Express can read PostgreSQL, and the SQL count lets you compare what the API returned with what the database contains. [Health route](../server/src/index.js) · [Catalog route](../server/src/routes/student.routes.js)

### 5. Place a practice order and inspect the receipt

On a local learning database, run the demo seed once to add the kitchen, rider and admin accounts. It also sets the demo rider to available. The following command assumes the pgAdmin override is active. For the base stack, omit both `-f` arguments so the command uses your existing configuration.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml run --rm -e SEED_DEMO=true setup npm run prisma:seed --workspace server
```

Follow the [browser exercise](beginner-guide.md#complete-your-first-food-order). At delivery the rider must confirm receiving the cash. Run the [order and payment query](beginner-guide.md#read-the-catalog-and-orders-in-postgresql) using your tracker ID. The two-dosa example should show ₹165 as 16,500 paise. [Payment tests](payment.md#practice-without-a-merchant-account)

## View Docker PostgreSQL in pgAdmin

### 1. Give pgAdmin a local port to connect to

PgAdmin Desktop runs on your Mac. The database runs inside Docker. Puukie already reaches the database over Docker’s network at `db:5432`. For pgAdmin, add a second Compose file that forwards `127.0.0.1:55480` on your Mac to port `5432` inside the same PostgreSQL container. The `127.0.0.1` binding makes the port accessible from your Mac. [pgAdmin Compose override](../compose.pgadmin.yaml) · [Compose file merge](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/) · [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml up -d --wait
docker compose -f compose.yaml -f compose.pgadmin.yaml port db 5432
```

The second command should print `127.0.0.1:55480`. The two `-f` flags tell Compose to use the main file and then add the local database port from the second file. If puukie is already running, Docker may briefly replace the database container to apply the new port. It attaches the existing volume to the replacement container.

| Client | Address | What the connection carries |
| --- | --- | --- |
| Browser | `http://localhost:8080` | Web pages and HTTP API requests sent to Express |
| Puukie’s Express server | `db:5432` | SQL requests from inside the Compose network |
| pgAdmin Desktop | `127.0.0.1:55480` | SQL requests from your Mac, forwarded to the same database |

Set `PUUKIE_PGADMIN_PORT` in the root `.env` if port 55480 is already in use. Run the two-file startup command again and use the port it reports.

### 2. Register the server in pgAdmin Desktop

Open pgAdmin. Right-click **Servers** in the sidebar and choose **Register → Server**. Use the **General** and **Connection** tabs for the settings below, then choose **Save**. The server name is a label you’ll see in the sidebar. The connection settings tell pgAdmin where the server is and which PostgreSQL account to use. [pgAdmin connection fields](https://www.pgadmin.org/docs/pgadmin4/latest/server_dialog.html)

| Tab | Field | Value |
| --- | --- | --- |
| General | Name | `puukie Docker` |
| Connection | Host name/address | `127.0.0.1` |
| Connection | Port | `55480`, or the port you configured |
| Connection | Maintenance database | `puukie` |
| Connection | Username | `puukie` |
| Connection | Password | The value of `PUUKIE_DB_PASSWORD` in the project’s root `.env` |

PostgreSQL checks this password when pgAdmin connects. Puukie staff sign-in uses a separate set of accounts stored in the database.

### 3. Open the restaurant and menu tables

Expand **Servers → puukie Docker → Databases → puukie → Schemas → public → Tables**. Right-click **Restaurant** or **MenuItem**, then choose **View/Edit Data → First 100 Rows**. The results grid shows the columns and rows stored in PostgreSQL. [pgAdmin object browser](https://www.pgadmin.org/docs/pgadmin4/latest/tree_control.html)

- A row in `Restaurant` is one listing. Its `id` identifies it, and `archived` records whether the listing has been removed from the public catalog.
- A row in `MenuItem` is one dish. Its `restaurantId` stores the `id` of the restaurant it belongs to. Each restaurant can have multiple dishes. [Prisma schema](../server/prisma/schema.prisma)

### 4. Use SQL to see which restaurant owns each dish

Right-click the **puukie** database and choose **Query Tool**. Paste the first query and click **Execute**. The value in the `id` column is what you’ll use to look up a menu. [pgAdmin Query Tool](https://www.pgadmin.org/docs/pgadmin4/latest/query_tool.html)

```sql
SELECT id, name, archived
FROM public."Restaurant"
ORDER BY name;
```

Run this second query and replace `1` with the ID of a restaurant from your results.

```sql
SELECT r.name AS restaurant, m.name AS dish, m.category, m.price, m."inStock"
FROM public."Restaurant" AS r
JOIN public."MenuItem" AS m ON m."restaurantId" = r.id
WHERE r.id = 1
ORDER BY m.category, m.name;
```

`SELECT` chooses the columns to display. `FROM` gives the starting table, and `AS r` is a short name for it in the query. `JOIN` combines each menu item with its restaurant by matching the two IDs. `WHERE` keeps one restaurant’s rows, and `ORDER BY` sorts the results. These queries only read data. Keep the double quotes around puukie’s mixed-case table and column names.

### 5. Check which server pgAdmin reached

```sql
SELECT current_database() AS database_name,
       current_user AS database_user,
       inet_server_port() AS server_port;
```

Expect `puukie`, `puukie`, and `5432`. PgAdmin connects to port 55480 on your Mac, while PostgreSQL reports the port where it received the connection inside Docker. The connection check through port 55480 found 17 published restaurants and 2,351 menu items in the initial catalog.

| If you see this | What to check |
| --- | --- |
| Connection refused | Check that `db` is healthy and the two-file `port db 5432` command reports the host port you used. |
| Password authentication failed | Check the saved pgAdmin entry against the root `.env`. PostgreSQL sets its initial password when the volume is first created. To change the password later, update the PostgreSQL user as well as the `.env` value. |
| The Tables list is empty | Refresh **Tables** under **puukie → Schemas → public** and check that `setup` finished successfully. |

To remove the local database port later, run `docker compose up -d --wait` with the base configuration. Docker can replace the database container again, and the named volume keeps the data.

## Build time and startup

Run the commands in this manual from the repository root. For the initial setup of the root `.env`, follow the [README quick start](../README.md#run-with-docker-compose).

| Command | What happens |
| --- | --- |
| `docker compose build` | Builds the `app` and `setup` images. Docker runs the `RUN` instructions in the stages those images need, or reuses cached results. This command finishes after building the images. |
| `docker compose up -d --wait` | Creates or starts the services, using the existing application images when available. Compose pulls the PostgreSQL image if needed and waits for the startup conditions. |
| `docker compose up --build -d --wait` | Combines both phases. `--build` builds before starting containers, `-d` keeps the stack running in the background, and `--wait` waits for readiness. [Compose up options](https://docs.docker.com/reference/cli/docker/compose/up/) |

During the **build**, npm installs packages inside the Linux image, Vite compiles React to static files, and Prisma generates the code Express uses to query PostgreSQL. The generated Prisma client comes from `schema.prisma`. This step can run before the database exists.

During **startup**, Compose starts PostgreSQL and checks whether it accepts TCP connections. Next, `setup` connects to the live database to apply any pending SQL migrations and import missing catalog listings. Once `setup` exits with code `0`, Compose starts Express and checks its `/api/health` endpoint. PostgreSQL and Express continue running. [Compose startup conditions](https://docs.docker.com/compose/how-tos/startup-order/)

| Operation | What it produces or changes |
| --- | --- |
| `prisma generate` | The generated TypeScript client, built from the Prisma schema. Express uses it to query PostgreSQL. |
| `prisma migrate deploy` | Database tables, columns, indexes, and constraints defined by the project’s pending SQL migrations. |
| `catalog:import` | Restaurant and menu rows loaded from the campus snapshot. |
| `node src/index.js` | The running Express process that serves the React files and handles API requests. |

The frontend build is copied into the app image. After changing a React or Express source file, rebuild the image and let Compose replace the application container to serve the updated version.

## Dockerfile line by line

Open the [Dockerfile](../Dockerfile) alongside these tables. Each `FROM` starts a named stage. Compose selects the final stage for each image, and `COPY --from` brings selected files forward from another stage. [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/)

### Shared workspace and build dependencies

| Line | What it does |
| --- | --- |
| 1 | `FROM node:24-bookworm-slim AS workspace` starts with Node.js 24 on a slim Debian Bookworm base and names the stage `workspace`. |
| 2 | `WORKDIR /app` creates and selects `/app` as the working directory for the following instructions. |
| 3 | Copies the root npm manifest and lockfile into `/app`. They define the workspace and the package versions to install. |
| 4 | Copies the client workspace manifest into `/app/client`. |
| 5 | Copies the server workspace manifest into `/app/server`. Copying manifests first lets Docker reuse dependency layers when only source files change. |
| 7 | `FROM workspace AS build-deps` inherits Node, the workspace manifests, and the working directory. |
| 8 | Starts a build-time command that refreshes Debian’s package indexes. Each trailing backslash continues the same instruction on the next line. |
| 9 | Installs CA certificates for HTTPS downloads and OpenSSL for Prisma’s tooling, with recommended extra packages omitted. |
| 10 | Removes the downloaded Debian package indexes in the same build step. The installed packages stay in the image. |
| 11 | Runs `npm ci` at the workspace root to install the locked dependencies, including Vite and the Prisma CLI, for the build stages. |

### Database tools and frontend build

| Line | What it does |
| --- | --- |
| 13 | `FROM build-deps AS database-tools` starts the stage used as the `setup` image. |
| 14 | Copies the Prisma CLI configuration, which points to the schema and migration directory. |
| 15 | Copies `server/prisma`, including the schema, SQL migrations, campus data, and maintenance scripts. |
| 16 | Copies the database client entry point imported by the catalog and seed scripts. |
| 17 | Runs `prisma generate` through the server workspace and writes the generated client to `/app/server/generated/prisma`. |
| 18 | Sets the built-in `node` account as the default user for the setup container. |
| 20 | `FROM build-deps AS web-build` starts a separate stage with the dependencies Vite needs. |
| 21 | Copies the React source, Vite configuration, and public assets into the image. |
| 22 | Runs the client workspace’s Vite build, which writes HTML, JavaScript, CSS, and public assets to `/app/client/dist`. |

### Application image and default command

| Line | What it does |
| --- | --- |
| 24 | `FROM workspace AS app` starts the application image from the shared base and workspace manifests. |
| 25 | Sets `NODE_ENV=production` for the application process and continues the environment declaration across the next three lines. |
| 26 | Sets `PORT=5001` for Express inside the container. |
| 27 | Sets `PUUKIE_HOST=0.0.0.0` so Express accepts connections on the container’s network interfaces, including traffic forwarded by Docker. |
| 28 | Sets `PUUKIE_SERVE_WEB=1` so Express serves the built React site alongside the API. |
| 29 | Runs `npm ci --omit=dev --workspace server` to install the server workspace with npm’s development dependency omission enabled. |
| 30 | Copies the Express source to `/app/server/src`. |
| 31 | Copies the generated Prisma client from the `database-tools` stage. |
| 32 | Copies the completed Vite build from the `web-build` stage. Express can now serve `client/dist` from the same image as the API. |
| 33 | Sets the built-in `node` account as the default runtime user for the application. |
| 34 | Selects `/app/server` as the working directory for the startup command. |
| 35 | `EXPOSE 5001` records which port the container listens on. The Compose port mapping makes it reachable from your machine. |
| 36 | `CMD ["node", "src/index.js"]` records the command to run when the app container starts. Node loads the Express server from `/app/server/src/index.js`. |

The [build context rules](../.dockerignore) exclude host `node_modules`, previous build output, `.env` files, database files, and uploads. Docker installs packages and builds its own copy. The database password and signing secret are supplied later as runtime environment variables.

## compose.yaml line by line

Open [compose.yaml](../compose.yaml) alongside these tables. Compose reads variables from the shell or the root `.env` when resolving the file. In the examples below, `${VAR:?message}` requires a value and `${VAR:-default}` supplies a default. [Compose variable interpolation](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)

### Project settings and database

| Line | What it does |
| --- | --- |
| 1 | Names the Compose project `puukie`. Docker uses this name for resources such as `puukie_default` and `puukie_postgres-data`. |
| 3 | Defines a reusable block with the YAML anchor `&database-env`. The `x-` prefix marks it as a Compose extension field. |
| 4 | Builds the connection URL with user `puukie`, the password from `PUUKIE_DB_PASSWORD`, hostname `db`, port `5432`, and database `puukie`. |
| 6 | Starts the list of services Compose manages. |
| 7 | Declares the `db` service. Its name is also its hostname on the Compose network. |
| 8 | Uses the official PostgreSQL 18 Bookworm image. Compose can pull it from Docker Hub. |
| 9 | Starts the database container’s environment variables. |
| 10 | Tells PostgreSQL’s image to create a database called `puukie` when initializing an empty volume. |
| 11 | Tells the image to initialize the `puukie` PostgreSQL user. |
| 12 | Supplies that user’s initial password from the same variable used in the application’s connection URL. |
| 13 | Starts the list of volumes mounted into the database container. |
| 14 | Mounts the `postgres-data` volume at `/var/lib/postgresql`, the parent directory of PostgreSQL 18’s version-specific data directory. [PostgreSQL volume layout](https://docs.docker.com/guides/postgresql/immediate-setup-and-data-persistence/) |
| 15 | Starts the definition of the database readiness check. |
| 16 | Runs `pg_isready` over TCP inside the database container. Compose turns `$$` into a single dollar sign, so the container shell expands its own `POSTGRES_USER` and `POSTGRES_DB`. |
| 17 | Schedules the database health check every five seconds. |
| 18 | Gives each attempt up to three seconds. |
| 19 | Marks the database unhealthy after 12 consecutive failed checks. |
| 20 | Sets Docker’s restart policy to `unless-stopped` for the database. |

### One-time setup

| Line | What it does |
| --- | --- |
| 22 | Declares the `setup` service, which is a short-lived database job. |
| 23 | Tells Compose to build the setup image from source. |
| 24 | Uses the repository root as the build context and picks up the root Dockerfile. |
| 25 | Selects the Dockerfile’s `database-tools` stage as the setup image. |
| 26 | Uses the YAML alias `*database-env` to give setup the shared `DATABASE_URL`. |
| 27 | Starts the list of services setup depends on. |
| 28 | Adds the PostgreSQL service as the dependency. |
| 29 | Makes Compose wait for the PostgreSQL health check to pass before running setup. |
| 30 | Runs a shell command when the container starts. It applies pending Prisma migrations first. `&&` runs the catalog import only if migration succeeds. The command’s exit status tells Compose whether the job succeeded. |

### Application and persistent volume

| Line | What it does |
| --- | --- |
| 32 | Declares the long-running `app` service for Express and React. |
| 33 | Tells Compose to build its image from source. |
| 34 | Uses the repository root as the app’s build context. |
| 35 | Selects the `app` stage in the Dockerfile. |
| 36 | Enables a small init process that forwards shutdown signals and cleans up exited child processes. |
| 37 | Starts the application’s runtime environment variables. |
| 38 | Uses the YAML merge key `<<` to add the shared `DATABASE_URL` to the app’s own variables. |
| 39 | Supplies the secret Express uses to sign and verify staff JWTs. |
| 40 | Sets the access token lifetime from `PUUKIE_JWT_EXPIRES_IN`, with a default of one day. |
| 41 | Passes the two local browser origins allowed by the API’s CORS settings, using the configured public port. |
| 42 | Reads the gateway mode. The default `off` supports COD only. |
| 43 | Passes the Razorpay key identifier to Express. |
| 44 | Supplies the server-side key secret for gateway API calls. |
| 45 | Supplies a distinct webhook secret for signed notifications. |
| 46 | Starts the list of ports published to the host. |
| 47 | Maps port 8080 on the host’s loopback interface to port 5001 inside the container. Set `PUUKIE_HTTP_PORT` to change the host side. |
| 48 | Starts the application’s list of startup dependencies. |
| 49 | Adds the database as a dependency. |
| 50 | Requires PostgreSQL to be healthy. |
| 51 | Adds the setup job as another dependency. |
| 52 | Requires setup to finish successfully before Compose starts the app. |
| 53 | Starts the definition of the app’s health check. |
| 54 | Starts the list of arguments Docker will run for the check. |
| 55 | Uses `CMD` to run the check directly as a process. |
| 56 | Selects Node.js as the executable for the check. |
| 57 | Uses `-e` to tell Node to evaluate the next argument as JavaScript. |
| 58 | Uses Node’s `fetch` to call Express on port 5001 from inside the container. The check passes on a successful response. This endpoint measures HTTP reachability. |
| 59 | Schedules the check every 10 seconds. |
| 60 | Gives each check up to five seconds. |
| 61 | Marks the app unhealthy after five consecutive failed checks. |
| 62 | Sets Docker’s restart policy to `unless-stopped` for the app. |
| 64 | Starts the top-level list of named volumes for the Compose project. |
| 65 | Declares `postgres-data` with Docker’s default volume settings so data can outlive the database container. |

## Follow a real request

```mermaid
sequenceDiagram
  participant Browser
  participant App as Express in app
  participant DB as PostgreSQL in db
  Browser->>App: GET /food via localhost:8080
  App-->>Browser: React HTML and static assets
  Browser->>App: GET /api/restaurants via localhost:8080
  App->>DB: Prisma queries db:5432
  DB-->>App: Restaurant rows
  App-->>Browser: JSON for the food page
```

1. When you open `/food`, your browser sends an HTTP request to port 8080 on your Mac. Docker forwards it to Express on port 5001 in the app container. Express serves the built `index.html` and the browser loads its JavaScript and CSS. React runs in the browser and draws the food page. [Express routing](../server/src/index.js)
2. The food page calls `api.get("/restaurants")`. The client adds `/api` to the path, so the browser makes a second request to `localhost:8080/api/restaurants`. This time Express runs the catalog route. [React food page](../client/src/pages/Food.jsx) · [API client](../client/src/services/api.js) · [Catalog route](../server/src/routes/student.routes.js)
3. The catalog route asks Prisma to read PostgreSQL. Inside Compose, the name `db` resolves to the database container. PostgreSQL returns rows to Express, Express sends JSON back to the browser, and React uses it to display the listings. PgAdmin can inspect the same rows using the optional connection above. [Compose networking](https://docs.docker.com/compose/how-tos/networking/)

## Rebuild and stop the stack

To create local demo accounts and an orderable Test Kitchen, follow the optional seed step. [README](../README.md#run-with-docker-compose)

After editing code, `docker compose up --build -d --wait` rebuilds the image and applies the updated service configuration. `docker compose down` stops and removes the containers and their Compose network. The database volume persists, so the next startup sees the same records. Adding `--volumes` deletes the named volume and its database contents. [Compose down options](https://docs.docker.com/reference/cli/docker/compose/down/)

If you’re using pgAdmin, keep both Compose files in the rebuild command to retain the local database port.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml up --build -d --wait
```

## Failure exercise and production upgrade

Suppose a rebuild starts Express but pgAdmin loses its connection. Run `docker compose -f compose.yaml -f compose.pgadmin.yaml port db 5432`. If the local mapping is absent, restore the two-file startup configuration. Check the reported port and compare the SQL restaurant count with the API. If a migration failed, inspect setup logs and repair the migration before rebuilding. A volume reset would discard order and payment history.

At higher traffic, run independent copies of the app behind a load balancer and move PostgreSQL to a backed-up private database. Run migrations once before deployment. [AWS deployment](aws-deployment.md) · [Release pipeline](ci-cd.md)

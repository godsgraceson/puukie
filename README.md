# puukie

puukie is a food delivery and ride booking app for Pondicherry University. Students order or request rides as guests. Restaurant owners manage menus and orders, approved riders accept rides and chat with students, and admins manage partners and activity.

The React website calls an Express API. The API uses Prisma to read and write PostgreSQL. The campus and service artwork is illustrative. The food catalog uses Pumato’s public Pondicherry University menu listings.

## Start here

1. Open the [beginner’s guide](docs/beginner-guide.md) to learn what the app does, what each role sees, and how the website, API, and database work together.
2. [Run with Docker Compose](#run-with-docker-compose) to try puukie on your computer. [Run with Node.js and PostgreSQL](#run-locally) if you want to edit code and see changes as you work.
3. [Complete a demo food order](docs/beginner-guide.md#complete-your-first-food-order), then [find it in PostgreSQL](docs/beginner-guide.md#read-the-catalog-and-orders-in-postgresql).

4. [Inspect React in the browser](docs/react-working.md), [trace the payment](docs/payment.md), then [explore system design](docs/system-design.md). For an AWS release, follow the [deployment manual](docs/aws-deployment.md) and [CI/CD setup](docs/ci-cd.md).

## Run with Docker Compose

Start Docker Desktop or Docker Engine with Compose. Open a terminal in the repository root, the folder that contains this README, `package.json`, and `compose.yaml`. Compose reads settings from `.env` in this folder. If the file already exists, generate a value with `openssl rand -hex 32` for each missing setting (`PUUKIE_DB_PASSWORD` or `PUUKIE_JWT_SECRET`) and add it to the file. Keep existing values if you already use this database.

```bash
if [ ! -e .env ]; then
  (umask 077
   printf 'PUUKIE_DB_PASSWORD=%s\nPUUKIE_JWT_SECRET=%s\n' \
     "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env)
fi

docker compose up --build -d --wait
```

Open the site at [localhost:8080](http://localhost:8080). Open [API health](http://localhost:8080/api/health) to see the server’s `"status":"ok"` response, then open the [restaurant list API](http://localhost:8080/api/restaurants) to see data read from PostgreSQL. If port 8080 is in use, set `PUUKIE_HTTP_PORT` in the root `.env` and use that port in your browser. Express serves the built React frontend and `/api` at the same address. The setup container waits for PostgreSQL, applies database migrations, and imports the campus catalog before the app starts. Compose saves the database in the `postgres-data` volume. [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/) · [PostgreSQL data persistence](https://docs.docker.com/guides/postgresql/immediate-setup-and-data-persistence/)

Check [database readiness](http://localhost:8080/api/ready) for `{"status":"ready"}` after migrations. To keep the optional pgAdmin port available on future rebuilds, use `docker compose -f compose.yaml -f compose.pgadmin.yaml up --build -d --wait`. [pgAdmin steps](docs/docker-manual.md#view-docker-postgresql-in-pgadmin)

The catalog opens in browsing mode until an admin connects restaurant owners. For local testing, add **puukie Test Kitchen** and the demo accounts listed below.

```bash
docker compose run --rm -e SEED_DEMO=true setup npm run prisma:seed --workspace server
```

Use `docker compose ps` to check the containers, `docker compose logs -f app` for API logs, and `docker compose exec db psql -U puukie -d puukie` for database access. `docker compose down` stops the stack and retains the database volume.

For a line-by-line walkthrough of the build and startup, see the [puukie Docker manual](docs/docker-manual.md).

## Run locally

Use Node.js 22.18 or later and a running PostgreSQL database with a database name and credentials you can use. Run the commands from the repository root. Node.js 24 is suitable for matching the Vercel runtime.

```bash
npm ci
if [ ! -f server/.env ]; then
  cp server/.env.example server/.env
fi
```

In `server/.env`, set both database URLs to your local PostgreSQL connection string and set `JWT_SECRET` to the output of `openssl rand -hex 32`. If you need to create a database or find its connection settings, follow the [native database setup](docs/beginner-guide.md#set-up-a-native-development-database). You can also use a dedicated Neon development database.

```bash
npm run prisma:generate --workspace server
npm run prisma:deploy --workspace server
SEED_DEMO=true npm run prisma:seed --workspace server
npm run dev
```

Open [puukie](http://localhost:5173) and use the [API health endpoint](http://localhost:5173/api/health) to check the app. The local Vite dev server forwards `/api/*` requests to Express on port 5001. Press `Ctrl+C` in the terminal running `npm run dev` to stop both Node processes. PostgreSQL is a separate service. The optional demo seed installs the campus catalog, adds an orderable **puukie Test Kitchen**, and creates these local accounts. All three use the password `password123`.

| Role | Demo email |
| --- | --- |
| Admin | `admin@puukie.local` |
| Restaurant | `kitchen@puukie.local` |
| Approved rider | `rider@puukie.local` |

Guest tracking for the latest order at each restaurant and the active ride stays in the browser tab across refreshes. The access token is sent in the request header. Restaurant staff handle preparation from their dashboard. Approved online riders claim ready orders and confirm pickup and delivery. Food orders default to **cash on delivery**. The rider confirms collection when completing the delivery. Online food checkout uses Razorpay Payment Links when configured. Rides currently have no fare or checkout. [Payment setup and tests](docs/payment.md)

## Dashboards and bookings

- **Admin Dashboard**, **Kitchen Dashboard**, and **Rider Dashboard** each use their role name in the header and browser tab. The guest title is **puukie · Pondicherry University**. **Food delivery**, **Campus rides**, and **Become a rider** appear on public pages where applicable. The light/dark toggle is in the top header and remembers the selection in the browser.
- Students see the item subtotal, **₹35 delivery fee**, and total in the bag and order tracker. Run the Prisma migrations before starting an updated checkout against an existing database. Earlier orders keep their original totals.
- Unassigned pending rides and unpaid COD orders expire after three hours. Online checkout closes after 30 minutes. A paid order still pending after three hours is cancelled and flagged for refund. The local API checks at startup and then every minute while it runs. [Booking cleanup behavior](docs/architecture.md#booking-expiration)

## Documentation

| If you want to… | Read |
| --- | --- |
| Learn the project by running a booking and following the code | [Beginner’s guide](docs/beginner-guide.md) |
| Build the containers, read the logs, or connect pgAdmin | [Docker manual](docs/docker-manual.md) |
| Send requests in Postman or look up an endpoint | [API and local testing](docs/api.md) |
| Understand system design, booking rules, and the growth plan | [Architecture](docs/architecture.md) |
| Follow JS, JSX, TypeScript, routing and browser requests | [React in the browser](docs/react-working.md) |
| Configure COD, online checkout, status checks and refunds | [Payments](docs/payment.md) |
| Receive automatic Razorpay test payment and refund updates | [Docker and ngrok webhooks](docs/payment.md#local-webhooks-with-docker-and-ngrok) |
| Estimate load and plan recovery under real-world failures | [System design](docs/system-design.md) |
| Reproduce the local Docker benchmark and investigate concurrent checkout failures | [Load testing](docs/load-testing.md) |
| Set up a VPC, ALB, Fargate tasks, RDS and alarms | [AWS deployment manual](docs/aws-deployment.md) |
| Test a change, release through GitHub Actions and roll back | [CI/CD](docs/ci-cd.md) |
| Connect Jenkins agents, verify builds and approve ECS releases | [Jenkins walkthrough](docs/jenkins.md) · [Jenkinsfile](Jenkinsfile) |
| Put a personal demo online | [Vercel setup](#deploy-a-free-personal-demo-on-vercel) |

## Check a local failure

Suppose the site opens after an update but checkout fails. Open `/api/health`, `/api/ready` and `/api/restaurants` on the same site. If only the first succeeds, inspect `docker compose logs --tail=30 setup app db`. Check the database connection and migration result before retrying the same checkout. For a larger deployment, alert separately on API process health, database readiness and failed orders. [Incident exercises](docs/system-design.md#incident-practice)

Run `bash scripts/test-payments.sh` after `npm ci` with Docker running for isolated API and payment regression checks. The script manages its own temporary PostgreSQL container.

## Deploy a free personal demo on Vercel

Use one Vercel project for the whole repository. Vercel serves the React build as static files and sends `/api/*` to an Express function on the same domain. PostgreSQL keeps accounts, catalog data, and bookings. Vercel Hobby supports personal, non-commercial projects. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Neon plans](https://neon.com/pricing)

### 1. Prepare the database

Create a Neon project or use your existing PostgreSQL database. In Neon, copy the pooled and direct connection strings from **Connect** and put them in your local `server/.env`. Set a fresh JWT secret. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app)

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Pooled PostgreSQL URL, with the `-pooler` hostname |
| `DIRECT_DATABASE_URL` | Direct PostgreSQL URL for local migrations |
| `JWT_SECRET` | A fresh random secret from `openssl rand -hex 32` |
| `JWT_EXPIRES_IN` | `1d` |

Apply the existing migrations and load the restaurant catalog if needed.

```bash
npm ci
npm run prisma:generate --workspace server
npm run prisma:deploy --workspace server
npm run catalog:import --workspace server
```

If you need a new admin, set `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, and `ADMIN_PASSWORD` temporarily in your local `server/.env` and run `npm run admin:create --workspace server`. Use a unique password of at least 12 characters and remove the temporary settings after setup.

### 2. Deploy the repository root

1. Import the Git repository into one Vercel project and leave **Root Directory** at the repository root. Vercel picks up the Vite preset and build settings from the root `vercel.json`.
2. Add `DATABASE_URL`, `JWT_SECRET`, and optionally `JWT_EXPIRES_IN` in Vercel. The same-domain setup works with the default relative `/api` URL. If upgrading from the old two-project setup, remove `VITE_API_URL` from the Vercel environment and update the project's root directory.
3. Deploy and check `/`, `/food`, `/api/health`, and `/api/restaurants` on your deployment domain.

Use COD by default. For online payment, configure the server settings and confirm the deployed webhook receives the original signed bytes before enabling checkout. [Payment configuration](docs/payment.md#configure-a-test-checkout)

The API stores uploaded catalog photos in PostgreSQL. Keep images small and monitor storage on Neon Free. Apply future schema migrations before deploying API code that uses them.

On Vercel, booking and dashboard API requests trigger expiration checks. During idle periods, expired rows can remain until the next eligible request. [Booking expiration](docs/architecture.md#booking-expiration)

## Pondicherry University catalog

The snapshot was taken on December 7, 2026 after selecting **PU** on Pumato’s public food page. It records restaurant names, cuisines, menu categories, listed prices in rupees, and publicly displayed prices for menu options where available. Each restaurant links to its source menu. Ordering on puukie is available once a restaurant has an owner account, and owners can confirm prices and availability in their dashboard. [Pumato’s public food catalog](https://pumato.online/delivery/)

For an existing puukie database, apply migrations and run the catalog import. This archives the sample café from the student catalog while retaining its order records. Re-running the import preserves existing listings and owner edits.

```bash
npm run prisma:generate --workspace server
npm run prisma:deploy --workspace server
npm run catalog:import --workspace server
```

To enable ordering for an imported menu, sign in as an admin. Under **Set up a restaurant**, select the catalog listing, fill in the owner’s contact and sign-in details, and choose **Connect owner**. Verify menu prices, options and stock with the restaurant before connecting its account. Menus, stock, and prices can then be maintained from the **Kitchen Dashboard**.

To remove a listing, open **Admin Dashboard → Manage Restaurants**, choose **Remove**, and type `DELETE` followed by a space and the exact restaurant name. This archives the listing, closes it to new orders, and keeps existing orders accessible.

## Move an existing SQLite database

Back up the old database and `server/uploads`. Apply the PostgreSQL migration to an empty target with no seed data, then run this command from the repository root.

```bash
npm run prisma:import-sqlite --workspace server -- /absolute/path/to/dev.db /absolute/path/to/uploads
```

The importer reads the old database without modifying it, preserves IDs and relationships, and copies local JPG, PNG and WebP catalog uploads. Run the campus catalog import after transferring the old data. Imported orders and rides remain visible to staff. Guest tracking uses tokens issued for new bookings. The historical SQLite migrations are in `server/prisma/sqlite-migrations`.

# Learn puukie from your first order

puukie lets students at Pondicherry University browse nearby restaurant menus, order food to a campus location, and request rides around campus. This guide takes you through a local order first. Then you’ll follow the same order through the code, the API, and the database. You’ll need a copy of the project, a terminal, and a browser. Start with Docker Desktop if you’re setting up your first local copy.

- [What people do in puukie](#what-people-do-in-puukie)
- [Get the app running](#get-the-app-running)
- [Complete your first food order](#complete-your-first-food-order)
- [Try a campus ride](#try-a-campus-ride)
- [Follow a request through the app](#follow-a-request-through-the-app)
- [Read the catalog and orders in PostgreSQL](#read-the-catalog-and-orders-in-postgresql)
- [Read the source code in this order](#read-the-source-code-in-this-order)
- [Troubleshooting](#troubleshooting)

## What people do in puukie

| Who | What they do | Where to look |
| --- | --- | --- |
| **Student or guest** | Browse menus, order food, track a delivery, request a ride, or chat with an assigned ride captain. Guests can do this without creating an account. | **Food delivery** (`/food`) and **Campus rides** (`/ride`) |
| **Restaurant owner** | Manage dishes, prices, and availability. Accept orders, start preparation, and mark them ready. | **Kitchen Dashboard** after signing in as `RESTAURANT` |
| **Rider** | Go online, claim a ready food delivery or accept a ride request, then complete the job. | **Rider Dashboard** after signing in as an approved `RIDER` |
| **Admin** | Connect restaurant owners, manage listings, approve rider applications, and oversee bookings. | **Admin Dashboard** after signing in as `ADMIN` |

The **catalog** is the list of restaurants and their menus. Imported Pondicherry University menus came from a snapshot of Pumato’s public listings. You can browse those menus immediately. Ordering becomes available when an admin connects a restaurant owner. The local seed creates an orderable **puukie Test Kitchen** for practice. puukie records bookings and tracks fulfillment. Food checkout defaults to cash on delivery (COD). Razorpay checkout appears when the server has the required settings. [Catalog setup](../README.md#pondicherry-university-catalog) · [Payments](payment.md)

## Get the app running

1. Open a terminal in the project folder. Run `pwd` to see your current folder and `ls` to list its contents. The repository root contains `README.md`, `compose.yaml`, `client/`, and `server/`.
2. Follow the [Docker Compose quick start](../README.md#run-with-docker-compose), including the command that seeds the demo accounts. A **seed** adds practice records to a database. In puukie that includes the Test Kitchen and its dishes.
3. Open the [local website](http://localhost:8080). The address `localhost` points to your own computer and `8080` is the port where Compose makes the site available. Open [API health](http://localhost:8080/api/health), [database readiness](http://localhost:8080/api/ready) and the [restaurant list](http://localhost:8080/api/restaurants). The first confirms Express is responding. The second checks access to the migrated payment table. The third should return restaurant data from PostgreSQL as JSON, a text format for structured data.

If you already have Node.js and PostgreSQL installed and want to edit the code as you follow along, use the [native setup](../README.md#run-locally). In that setup the website runs at `http://localhost:5173`. Use the address for the setup you started throughout the walkthrough. Docker and native development ordinarily use separate databases. An order is visible only within the environment that saved it.

With a fresh local seed, **18** restaurants should appear, including the Test Kitchen. Older or edited databases may have a different count. Click the Test Kitchen card to get its ID from the URL. In the verified Docker run the kitchen had ID 52, even though the restaurant count was 18. If you already expose the Docker database for pgAdmin, use the [two-file Compose commands](docker-manual.md#view-docker-postgresql-in-pgadmin) for startup and rebuilds.

When you finish, run `docker compose down` from the repository root. Your data stays in the Docker volume, which is storage that survives replacing a container. If you used `npm run dev`, press `Ctrl+C` in that terminal to stop Vite and Express. PostgreSQL runs separately in the native setup. [Docker startup, logs, and database checks](docker-manual.md#build-and-start-puukie-step-by-step)

### Set up a native development database

Use this path if you are starting puukie with `npm run dev` against PostgreSQL installed on your computer. Start PostgreSQL using the instructions for your installation. In pgAdmin, connect to that running PostgreSQL server with the database role and password you set up when you installed it. Expand the server, right-click **Databases**, choose **Create → Database**, and create a practice database named `puukie_dev`. Your connected role needs permission to create the database and should own it for local development.

In `server/.env`, set `DATABASE_URL` and `DIRECT_DATABASE_URL` to the same local database URL. Follow the pattern `postgresql://USER:PASSWORD@localhost:5432/puukie_dev`, replacing the user, password, and port with the values for your PostgreSQL instance. URL-encode special characters in credentials. `localhost:5432` is a common local database address. Check your server’s connection settings in pgAdmin if it uses another port. A database URL tells Prisma which PostgreSQL instance and database to open and how to sign in. Keep your credentials in the local `.env` file. Then return to the README to apply migrations, seed the demo, and start the app. [Native commands](../README.md#run-locally) · [Example settings](../server/.env.example)

## Complete your first food order

Keep the student’s menu open in a private browser window or a separate browser profile. Use your regular window for the work dashboards. Sign out of the Kitchen Dashboard before signing in as the rider. The account session is shared by tabs in one browser profile on the same app address.

The demo kitchen email is `kitchen@puukie.local` and the rider email is `rider@puukie.local`. Both use `password123` when first created by the seed. The [demo account list](../README.md#run-locally) also includes an admin login. Use these accounts and made-up booking details for local practice.

1. **Place the order as a student.** Open **Food delivery**, enable **Accepting orders only**, and open **puukie Test Kitchen**. Set the quantity of **Masala Dosa** to two and click **Add 2 to bag**. The quantity plus button is beside the dish name. On a phone-sized screen, tap **View bag** to jump to checkout. With the original seed price, `2 × ₹65` gives a ₹130 subtotal, plus a ₹35 delivery fee, for a **₹165 total**. Enter `Demo Student`, `9000000004`, and `University Library`. Keep **Cash on delivery** selected and click **Place order**. **Online payment unavailable** means the optional gateway is off. The tracker shows **Pending** and an order number. Write that number down for the database exercise.
2. **Prepare it as the kitchen.** In the regular window, use **Sign in** with the kitchen account. In **Kitchen Dashboard**, find the same order number. Click **Accept order**, **Start preparing**, and **Mark ready** in that order. The student sees **Accepted**, **Preparing**, and **Ready** as the app checks for updates. At **Ready**, the kitchen can see that it is waiting for a rider.
3. **Deliver it as the rider.** Sign out in the regular window and sign in with the rider account. Set the availability toggle to **Available** if needed. Under **Food deliveries**, find your order and click **Claim delivery**. It moves to **My food deliveries** with **Awaiting pickup**. The student sees the rider’s name while the order is still **Ready**. Click **Mark picked up**. The tracker shows **Out for delivery**. Simulate receiving the cash, tick **I collected ₹165 in cash**, then choose **Mark delivered**. The student should see **Delivered** and **Cash · Paid · ₹165**.

To see every individual status, wait for the student tracker to change or refresh it before clicking the next staff action. A fast handoff can skip intermediate labels between polls. They **poll**, meaning they ask the API for updates at intervals. You can sign back in as the kitchen to see the delivered order there. For a fourth view, sign in as `admin@puukie.local` with the same demo password. Find the order under **Manage Orders**. Verify the delivered status and paid amount. Sign back in as the rider before the ride exercise.

The API allows 1–20 units per dish and up to 50 distinct dishes from one restaurant in each order. It checks current menu prices and stock at checkout, and saves the item name, price, quantity, and delivery fee for that order. If a kitchen changes a price later, the old order keeps its original amount. The cleanup process removes unassigned pending COD orders and rides older than three hours. Online records follow separate expiration and refund rules. [Food workflow](architecture.md#how-a-food-order-moves-through-the-system) · [Booking expiration](architecture.md#booking-expiration)

## Try a campus ride

1. Finish the food delivery first. One rider can have one active assignment across food and rides.
2. In the student window, open **Campus rides**. Enter `Main Gate` for pickup, `University Library` for drop-off, and `Demo Student` for the name. Click **Request a ride**.
3. In **Rider Dashboard**, keep the rider available and find the request under **Ride Requests**. Click **Accept**. In the student window, check the rider details and send a message such as “I’m at the main gate.” Reply in the rider dashboard under **Ride History**.
4. Under **Ride History**, click **Complete Ride**. The student sees **Completed**. If you test with a new ride, you can also try **Cancel request** from the student page while it is pending.

The kitchen is involved in food delivery. A campus ride goes directly from guest to rider. Both flows use the same rider availability rules. [Passenger ride requests in Postman](api.md#send-requests-in-postman)

## Follow a request through the app

Open **Food delivery** again and picture the steps needed to display the restaurant cards.

```mermaid
flowchart LR
    Browser["Student browser<br/>React food page"] -->|"GET /api/restaurants"| API["Express API<br/>Public restaurant route"]
    API -->|"Read active listings with Prisma"| Database[("PostgreSQL<br/>Restaurant table")]
    Database -->|"Matching rows"| API
    API -->|"JSON response"| Browser
```

1. The browser loads the **frontend**, the pages and controls the student sees. React’s food page calls the request function in `client/src/services/api.js`. [Food page](../client/src/pages/Food.jsx) · [Browser API client](../client/src/services/api.js)
2. That function sends an **HTTP request** to `GET /api/restaurants`. `GET` asks for data. The **API endpoint** is the combination of an HTTP method and a path. Express receives the request and runs the catalog handler in the public routes. [Express entry point](../server/src/index.js) · [Public routes](../server/src/routes/student.routes.js)
3. The handler uses **Prisma**, the database library that connects JavaScript to PostgreSQL. PostgreSQL reads the restaurant records and returns them. The API sends JSON and React turns it into cards. [Prisma connection](../server/src/prisma.js) · [Database schema](../server/prisma/schema.prisma)

Try seeing the requests yourself. Open your browser’s developer tools, choose **Network**, reload `/food`, and click the request whose path ends in `/api/restaurants`. Look at its method, status (`200` for a successful read), and response. Now open a restaurant and find `GET /api/restaurants/<id>/menu`. An **ID** is a value that identifies one record. The number in the menu URL identifies which restaurant to read. You can repeat the catalog request in [Postman](api.md#send-requests-in-postman), which is a tool for sending HTTP requests without going through the website’s buttons.

Checkout uses `POST /api/orders` to create an order. The browser sends the restaurant ID, selected dishes, quantities, and delivery details. The API validates the information, looks up prices, and saves the order and item lines in one **transaction**. A transaction commits those changes together. The kitchen and rider use their own API endpoints to read the order or advance its status. Every view reads the same saved order through Express.

### How the app decides who can do what

**Authentication** checks who is making the request. At staff sign-in, Express compares the submitted password with the saved password hash using bcrypt. If the account can sign in, Express signs a **JWT** (JSON Web Token) with its server secret and returns the token with the staff profile. The web app keeps the token in browser local storage and sends it with protected requests in the `Authorization: Bearer …` header. The API verifies the signature and expiration and looks up the account again. [Sign-in code](../server/src/routes/auth.routes.js) · [Staff auth middleware](../server/src/middleware/auth.js)

**Authorization** checks what that person can do. For example, a kitchen account can update its own orders, and a rider can mark an order as picked up once assigned to it. Guest tracking works at the booking level. The client sends the order or ride’s private booking token as `X-Booking-Token`. The API checks it against the saved hash. The browser saves the active tracking details in the tab’s session storage so they survive a refresh in that tab. [Role and endpoint reference](api.md#endpoint-reference)

### Where the pieces run

| Setup | Where your browser goes | What runs behind that address |
| --- | --- | --- |
| Docker Compose | `http://localhost:8080` by default | Express in the `app` container serves the built website and `/api`. It connects to PostgreSQL in the `db` container at `db:5432`. |
| Native development | `http://localhost:5173` by default | Vite serves the frontend and forwards `/api` to Express on port `5001`. Express uses the database configured in `server/.env`. |
| Vercel | Your deployment’s domain | Vercel serves the built website and runs Express for `/api`. Express uses the configured external PostgreSQL database. |

The browser is the **client** and Express is the **server** even when one local address serves both the website and the API. Express keeps database credentials on the server and applies the same rules to requests from the website and Postman. puukie’s backend is a **modular monolith**. Catalog, orders, rides, and admin functions have separate files and responsibilities within one deployed backend. [Architecture and growth plan](architecture.md) · [Vercel setup](../README.md#deploy-a-free-personal-demo-on-vercel)

## Read the catalog and orders in PostgreSQL

PostgreSQL stores durable app data in **tables**. A row holds one record and a column holds one field. `Restaurant` contains one row per restaurant. Each `MenuItem` row has a `restaurantId` pointing to the restaurant it belongs to. A **foreign key** is a database reference that joins records like these. `FoodOrderItem.orderId` connects each purchased dish to its order. [Prisma schema](../server/prisma/schema.prisma)

Open the PostgreSQL command prompt from the repository root while Docker is running.

```bash
docker compose exec db psql -U puukie -d puukie
```

`psql` is a terminal for sending SQL to PostgreSQL. Run `\dt` there to list tables, then paste this read-only query. A `JOIN` combines a menu item with its restaurant using their matching IDs. Keep the double quotes around names such as `"MenuItem"` and `"restaurantId"` because the names have capital letters.

```sql
SELECT r.name AS restaurant, m.name AS dish, m.price, m."inStock"
FROM "Restaurant" AS r
JOIN "MenuItem" AS m ON m."restaurantId" = r.id
WHERE r.name = 'puukie Test Kitchen'
ORDER BY m.name;
```

To see the order you placed, replace `123` with the order number from the tracker before running the next query. You should see your order’s saved status, its ₹35 delivery fee, and the quantity and unit price for each line.

```sql
SELECT o.id, o.status, o."deliveryFee", i."itemName", i.quantity, i.price,
       p.method, p.status AS payment, p."amountPaise", p."collectedBy"
FROM "FoodOrder" AS o
JOIN "FoodOrderItem" AS i ON i."orderId" = o.id
LEFT JOIN "Payment" AS p ON p."orderId" = o.id
WHERE o.id = 123;
```

The verified example showed `DELIVERED`, `Masala Dosa`, quantity `2`, price `65`, fee `35`, `COD`, `PAID` and `16500` paise. The value in `collectedBy` is the confirming user’s ID. The order-level fee and payment repeat on each line of a multi-dish result. Add them once per order. `LEFT JOIN` also lets you inspect older orders that predate payments.

Check your ride using its own number in place of `123`. Expect `COMPLETED` and two messages if you sent one each way.

```sql
SELECT r.id, r.status, COUNT(m.id) AS messages
FROM "RideRequest" r
LEFT JOIN "RideMessage" m ON m."rideId" = r.id
WHERE r.id = 123
GROUP BY r.id;
```

Type `\q` to leave `psql`. For a graphical view, use the [pgAdmin connection instructions](docker-manual.md#view-docker-postgresql-in-pgadmin). Run the same `SELECT` queries in pgAdmin’s **Query Tool**. For native development, use the host, port, database, and credentials from `server/.env` to connect pgAdmin. PostgreSQL’s data directory holds internal storage files. Use pgAdmin or SQL to view tables. Docker’s persistent database and the database used for native development can contain different rows even when both databases are named `puukie`.

## Read the source code in this order

You can follow a feature by starting at the screen you recognize and tracing each function it calls.

| Start with | What to look for |
| --- | --- |
| [client/src/App.jsx](../client/src/App.jsx) | How `/food`, `/food/:id`, `/ride`, `/login`, and `/dashboard` map to React pages. React Router matches a URL to a component. |
| [Food.jsx](../client/src/pages/Food.jsx) and [RestaurantMenu.jsx](../client/src/pages/RestaurantMenu.jsx) | Where the restaurant list loads, how changing a quantity updates the bag, and what checkout sends to the API. |
| [client/src/services/api.js](../client/src/services/api.js) and [server/src/index.js](../server/src/index.js) | Where the browser builds an `/api` request and where Express decides which router handles it. |
| [student.routes.js](../server/src/routes/student.routes.js), [schemas.js](../server/src/validation/schemas.js), and [food-orders.js](../server/src/services/food-orders.js) | How `POST /api/orders` validates the request, calculates amounts, and saves an order. |
| [schema.prisma](../server/prisma/schema.prisma), [migrations](../server/prisma/migrations/), and [seed.js](../server/prisma/seed.js) | The models and relationships, the saved history of schema changes, and the sample data added for local practice. A **migration** changes the structure of an existing database. |
| [Kitchen Dashboard](../client/src/pages/dashboards/RestaurantDashboard.jsx), [Rider Dashboard](../client/src/pages/dashboards/RiderDashboard.jsx), and [Admin Dashboard](../client/src/pages/dashboards/AdminDashboard.jsx) | How each role sees the same booking and which buttons send its next update. The matching Express handlers are in [server/src/routes](../server/src/routes/). |
| [Dockerfile](../Dockerfile), [compose.yaml](../compose.yaml), and [vercel.json](../vercel.json) | How the project builds and starts in Docker, and how its paths are served on Vercel. [Line-by-line Docker manual](docker-manual.md#dockerfile-line-by-line) |

For a first exercise with a live-reloading development server, open `Food.jsx`, find the `Search restaurants` input placeholder, and change **only** the `placeholder` text to `Find a campus restaurant`. Save the file and check `/food`. The placeholder should change while the catalog API response stays the same. Next, use `GET /api/restaurants` in [Postman](api.md#send-requests-in-postman) and compare the restaurant names with the page and the database. This exercise shows which text lives in React and which data comes from PostgreSQL.

## Try a failure and explain it

At pickup, try **Mark delivered** with the cash box empty. The order should stay out for delivery. The API also checks confirmation if someone bypasses the web form. Tick the box for your simulated cash and finish. At higher volume, a supervisor would also compare shift cash deposits against the saved receipts. [Payment failure exercises](payment.md#when-a-payment-goes-wrong)

## Troubleshooting

| What you see | What to check |
| --- | --- |
| The local website will not open | Check that you are using the port for your setup. In Docker, run `docker compose ps` and `docker compose logs --tail=50 app setup db`. In native development, read the outputs from both processes in the `npm run dev` terminal. |
| An exited `setup` container | Exit code `0` means it finished migrations and catalog import. Read `docker compose logs setup` to inspect its output. |
| API health works but the restaurant endpoint fails | The health response checks Express. Check the PostgreSQL connection and the setup logs or migration output for the environment you are using. |
| No Test Kitchen or quantity controls | Check that you ran the demo seed against the database for the app you opened. Open **puukie Test Kitchen** from **Accepting orders only**. A dish also needs a price and must be in stock. |
| The rider has no delivery to claim | Check that the kitchen marked the order **Ready** and the approved rider is **Available** with no other active booking. Check the rider and kitchen are using the same app address. |
| The order is missing in pgAdmin | Check that you connected to the app’s PostgreSQL instance and searched for the order number displayed on the student page. |
| Staff login or guest tracking is missing in a different window | Sign in again for staff actions. Keep guest tracking in the tab you ordered from. For an order created in Postman, you can enter its ID and booking token under **Track an existing order** in the appropriate menu. |

## Choose your next lesson

Follow a click with [React and JavaScript](react-working.md), then inspect [cash, online payments and refunds](payment.md). To operate a busier platform, work through [capacity and recovery](system-design.md), the [AWS deployment manual](aws-deployment.md) and [CI/CD](ci-cd.md) in that order.

Once you can follow an order across the three views, use the [Postman walkthrough](api.md#follow-one-postman-order-in-the-browser) to repeat the same booking one request at a time. The [system design guide](architecture.md) explains the checks that keep simultaneous claims consistent and the changes we would make as usage grows.

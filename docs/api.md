# puukie API and local testing

New to puukie? Complete the [browser walkthrough](beginner-guide.md#complete-your-first-food-order) to see what each button does before sending the equivalent requests here.

Use Postman Desktop with `http://127.0.0.1:5001` as the base URL for native development. In the browser, Vite forwards the same `/api` paths from port 5173 to Express. With Docker Compose, set `baseUrl` to `http://localhost:8080` so the browser and Postman use the same origin. [Docker Compose setup](../README.md#run-with-docker-compose)

## Roles

| Role | Signs in | Responsibility |
| --- | --- | --- |
| Student or guest | No | Browse menus, select quantities, place an order, track it with a booking token, or request a campus ride |
| Restaurant | Yes, `RESTAURANT` JWT | Manage its own listings and menu, read its incoming orders, accept and prepare an order, and mark it ready |
| Rider | Yes, approved `RIDER` JWT | Go online, claim one ready food delivery or passenger ride at a time, and complete the job |
| Administrator | Yes, `ADMIN` JWT | Onboard restaurants and owners, approve riders, and manage orders and rides across the platform |

### Local accounts

The local demo seed adds an orderable **puukie Test Kitchen** alongside the imported reference menus. Use `password123` with these local accounts.

| Role | Email |
| --- | --- |
| Administrator | `admin@puukie.local` |
| Restaurant | `kitchen@puukie.local` |
| Approved rider | `rider@puukie.local` |

Use the demo seed command for the environment you are testing. For Docker, follow the [Compose quick start](../README.md#run-with-docker-compose), including its seed step. For native development, follow the [local setup](../README.md#run-locally), then run these commands with your PostgreSQL instance running.

```bash
npm run prisma:generate --workspace server
npm run prisma:deploy --workspace server
SEED_DEMO=true npm run prisma:seed --workspace server
npm run dev
```

## Send requests in Postman

For a first request, open a new HTTP request in Postman Desktop, choose **GET**, and enter `http://localhost:8080/api/restaurants` if you started Docker or `http://127.0.0.1:5001/api/restaurants` for native development. Click **Send**. A `200 OK` response with a list of restaurant records confirms you reached the API and it read PostgreSQL. You can compare the response with the cards on the **Food delivery** page.

### Run the provided collection

1. Open the **puukie Local API** collection in Postman Desktop. Its local folder is `docs/puukie Local API`. The collection defaults to `http://127.0.0.1:5001`. Set the collection’s `baseUrl` variable if you run Express on another port. [Postman local collection format](https://learning.postman.com/docs/use/use-collections/collections-schemas/)
2. Run **Food delivery walkthrough** in order, using **Send** on each request or running only that folder with the local Collection Runner. The folder creates a real order in your local test database. It stores JWTs, restaurant and item IDs, and the booking token in collection variables. [Postman local collection runs](https://learning.postman.com/docs/tests-and-scripts/running-collections/intro-to-collection-runs/configure-collection-run/)
3. Open **Test Results** after each request. For manual testing in **API reference**, use a **Bearer Token** for staff calls, and send the order or ride booking token in `X-Booking-Token` for private guest calls. Use **Body → raw → JSON** for ordinary writes and **form-data** with the optional `image` field for image uploads. [Postman response tests](https://learning.postman.com/docs/tests-and-scripts/write-scripts/test-scripts/)
4. Use **Passenger ride walkthrough** for a separate ride. Finish any food delivery already assigned to the demo rider before testing a passenger ride. To send a request from **API reference** on its own, first run the matching **Sign in as** request from **Food delivery walkthrough** for a staff token. Populate variables such as `restaurantId`, `orderId`, or `rideMessage` when the request uses them.

### Order example

Place the order with `POST /api/orders`. Replace the example IDs with numeric IDs from the restaurant list and menu response. The Test Kitchen had ID 52 and Masala Dosa ID 2352 in the verified Docker database. IDs can differ after a fresh import.

```json
{
  "requestToken": "dd6d85a8-348a-409f-bd61-c5bf96d8ded9",
  "restaurantId": 1,
  "paymentMethod": "COD",
  "studentName": "Local Test Student",
  "studentPhone": "9000000004",
  "deliveryLocation": "University Library",
  "instructions": "Meet at the main entrance",
  "items": [{ "menuItemId": 2, "quantity": 3 }]
}
```

The server accepts **1–20 units per dish** and up to **50 distinct dishes** from the same restaurant. It stores the current dish name, unit price, and quantity and adds a flat **₹35 delivery fee per new food order**. `GET /api/restaurants/:id/menu` includes the current `deliveryFee` for the cart preview. The order response includes `id`, `status`, `itemCount`, `subtotal`, `deliveryFee`, `total`, and `bookingToken`. The tracker returns the stored fee and calculated totals. All amounts are in rupees. Three dishes at ₹65 each return the following amounts.

```json
{
  "itemCount": 3,
  "subtotal": 195,
  "deliveryFee": 35,
  "total": 230
}
```

`paymentMethod` accepts `COD` (the default when omitted) or `ONLINE`. COD returns `payment.status = DUE`. A configured online order starts at `AWAITING_PAYMENT` with payment pending. Request its hosted link using the booking token. A verified capture releases the order to the kitchen. With the gateway off, online creation returns 503. Earlier orders can have `payment: null`. [Gateway and refund examples](payment.md#follow-the-code-and-api)

Supply your own UUID and reuse it with the same payload after a timeout. A new order returns `201`, a replay returns `200`, and reuse with a changed payload returns `409` while the original order is retained.

To inspect the order, call `GET /api/orders/{orderId}` with `X-Booking-Token: {{orderBookingToken}}`. Try the same request with a different token and expect `404`. Try quantity `0`, `21`, or a repeated dish ID and expect `400`. Try checkout using an unavailable or foreign dish and expect `409`. Try jumping directly from `PENDING` to `READY`, or delivering before pickup, and expect `409`.

### Follow one Postman order in the browser

In a guest window, open `/food?orderable=1` and choose **puukie Test Kitchen**. Open `/login` for the restaurant and rider in two separate browser profiles and use the local accounts above. Separate profiles keep the two dashboard sessions independent. Use `http://localhost:8080` as the browser address with Docker or `http://localhost:5173` in native development.

Open **Food delivery walkthrough** in Postman and send the requests by name. Follow the same order ID in each browser window. To see a status change immediately, refresh the page. The dashboards and guest tracker also poll for updates.

| Step | Send in Postman | What appears in the app |
| --- | --- | --- |
| 1. Set up | **Check API health**, **Sign in as RESTAURANT**, **Sign in as RIDER**, **Go online**, **Find test kitchen**, **Find a purchasable dish** | The guest menu has quantity controls and an **Add 1 to bag** button. **Kitchen Dashboard** shows its orders and **Rider Dashboard** shows **Available**. |
| 2. Place the order | **Order three units** runs `POST /api/orders` and returns `201 PENDING`. Copy `id` and `bookingToken` from the response. | In the guest menu, open **Track an existing order**, enter both values, and click **Track order**. The student sees **Pending**, the item subtotal, ₹35 delivery fee, total, and campus drop-off. The kitchen receives a row with **Accept order**. |
| 3. Prepare | **Accept order** sets `ACCEPTED`, then **Start preparing** sets `PREPARING`. | The student tracker shows **Accepted** then **Preparing**. The kitchen advances from **Start preparing** to **Mark ready**. This order is still outside the rider queue. |
| 4. Dispatch | **Mark ready** sets `READY`. Then send **Find the ready order as the rider** and **Claim delivery**. | The student sees **Ready**. Before claim, the kitchen shows **Waiting for a rider** and the rider sees the pickup listing. After claim, the kitchen and the student see the rider name. The rider sees **Awaiting pickup** and the drop-off details. |
| 5. Pick up | **Mark picked up** sets `OUT_FOR_DELIVERY`. | The student and kitchen see **Out for delivery**. The rider sees the cash amount, confirmation checkbox and **Mark delivered**. |
| 6. Deliver | **Mark delivered** sends `{"status":"DELIVERED","cashCollected":true}` for this COD test. It writes `DELIVERED` and `PAID`. **Verify the student sees delivery** confirms it using the booking token. | All three views show **Delivered**. The rider can take another job. |

Use Postman for the status changes while following the walkthrough. The matching buttons in each dashboard send those same changes. Orders placed from the guest page appear in the tracker automatically.

### Expired bookings

The API deletes an unassigned unpaid COD order, legacy order or ride when it is still `PENDING` more than three hours after creation. Online orders have a 30-minute checkout window. A late capture or an accepted payment left in the pending kitchen queue beyond three hours produces a retained cancelled order awaiting refund. Once an eligible unpaid booking is deleted, it disappears from the relevant dashboards and its tracking endpoint returns `404`. The local API runs a check at startup and every minute while it runs. On Vercel, eligible API requests trigger the check. [Expiration rules](architecture.md#booking-expiration)

### Remove a listing from the catalog

1. Send **Food delivery walkthrough → Sign in as ADMIN** to populate `adminToken`.
2. Create a disposable **Local test restaurant** using **API reference → Administrator → POST /api/admin/restaurants**. Set `catalogRemovalRestaurantId` to the ID from the response.
3. Send **DELETE /api/admin/restaurants/:id** from the **Administrator** folder. It sends the admin bearer token and `{ "confirmation": "DELETE Local test restaurant" }`. For another listing, use its exact current name, including capitalization.
4. Expect `200` with `{ "message": "Restaurant removed from the catalog." }`. The listing disappears from **Manage Restaurants** and `GET /api/restaurants`. Its public menu returns `404`. Existing orders remain available to staff and to guests who already have their booking tokens.

A confirmation that differs from the expected phrase returns `400`. A missing listing or one that is already archived returns `404`. If a concurrent edit changes the listing between verification and update, the API returns `409`. A verified staff account without the admin role receives `403`.

## Endpoint reference

Paths below are relative to the base URL. A token returned by login belongs to that staff role. The guest token belongs to one order or ride.

### Public and guest

| Method | Path | Function |
| --- | --- | --- |
| GET | `/health`, `/api/health` | API process health. The API also responds at `/` in native development. Docker Compose and Vercel serve the website at `/` |
| GET | `/api/ready` | Read the migrated payment table. Returns 200 ready or 503 unavailable |
| POST | `/api/login` | Sign in with `email` and `password`. Returns a JWT and safe user fields |
| POST | `/api/logout` | Acknowledge logout. The caller discards the JWT |
| POST | `/api/riders/register` | Submit a student rider profile for approval |
| GET | `/api/restaurants` | List published restaurants and whether they accept orders |
| GET | `/api/restaurants/:id/menu` | Fetch one restaurant, its menu, delivery fee and `onlinePaymentMode` (null, test or live) |
| GET | `/api/media/restaurants/:id` | Fetch an uploaded restaurant image |
| GET | `/api/media/menu-items/:id` | Fetch an uploaded menu item image |
| GET | `/uploads/*` | Serve legacy files on the direct local Express server, when present |
| POST | `/api/orders` | Place a guest food order. Returns the item subtotal, saved delivery fee, total, and booking token |
| GET | `/api/orders/:id` | Track a food order and read its totals using the booking token |
| POST | `/api/orders/:id/checkout` | With `X-Booking-Token`, get the hosted URL for this pending online order |
| POST | `/api/orders/:id/payment/sync` | With the same token, check the gateway state and return the payment status |
| POST | `/api/payments/razorpay/webhook` | Provider only. Requires a signed raw JSON body and `X-Razorpay-Signature` |
| GET | `/api/available-riders` | List approved online riders without an active assignment |
| POST | `/api/rides` | Request a passenger ride and receive a booking token |
| GET | `/api/rides/:id` | Track a ride with its booking token |
| GET | `/api/rides/:id/messages` | Read ride chat messages using the ride booking token |
| POST | `/api/rides/:id/messages` | Send a message as the guest on an accepted ride |
| DELETE | `/api/rides/:id` | Cancel a pending ride using its booking token |

### Restaurant owner and administrator

An owner can access its own restaurants. Administrators can access all restaurants under this group.

| Method | Path | Function |
| --- | --- | --- |
| GET | `/api/restaurant` | List restaurants the caller manages, with menus |
| POST | `/api/restaurant` | Create a restaurant. An administrator supplies `ownerId` |
| PUT | `/api/restaurant/:id` | Update restaurant profile and optionally upload a photo |
| DELETE | `/api/restaurant/:id` | Hard delete a disposable restaurant without active orders or protected payment history. Archive through the admin route to preserve history |
| GET | `/api/restaurant/:id/orders` | Get up to 100 recent orders with quantities, totals, and assigned rider |
| PATCH | `/api/restaurant/orders/:id/status` | Change kitchen status with `{ "status": "ACCEPTED" }` or the next valid status |
| POST | `/api/restaurant/:id/menu` | Add a dish with name, description, price, category and stock, plus optional image |
| PUT | `/api/restaurant/menu/:id` | Update an existing dish and optionally replace its image |
| DELETE | `/api/restaurant/menu/:id` | Delete an unused dish. Referenced dishes can be marked out of stock |

### Approved rider

| Method | Path | Function |
| --- | --- | --- |
| GET | `/api/rider/me` | Read the signed-in rider’s profile |
| PUT | `/api/rider/availability` | Set `{ "availability": true }` or `false` |
| GET | `/api/rider/deliveries` | Read the ready queue and the rider’s own food deliveries |
| POST | `/api/rider/deliveries/:id/claim` | Claim a ready unassigned food order |
| PATCH | `/api/rider/deliveries/:id/status` | Set `OUT_FOR_DELIVERY` at pickup. On `DELIVERED`, COD requires `cashCollected: true` |
| GET | `/api/rider/ride-requests` | List pending passenger ride requests |
| GET | `/api/rider/ride-history` | Read assigned rides and chat history |
| POST | `/api/rider/rides/:id/accept` | Claim a passenger ride |
| POST | `/api/rider/rides/:id/reject` | Acknowledge skipping a passenger request. It stays available to other riders |
| POST | `/api/rider/rides/:id/messages` | Send a rider message on an assigned, accepted ride |
| POST | `/api/rider/rides/:id/complete` | Complete the caller’s assigned passenger ride |

### Administrator

| Method | Path | Function |
| --- | --- | --- |
| GET | `/api/admin/stats` | Aggregate dashboard counts |
| POST | `/api/admin/users` | Create an admin or restaurant account |
| GET | `/api/admin/riders` | List rider profiles and approval status |
| PATCH | `/api/admin/riders/:id/approve` | Approve a rider profile |
| PATCH | `/api/admin/riders/:id/reject` | Revoke rider approval and release uncollected food deliveries |
| DELETE | `/api/admin/riders/:id` | Delete a rider and associated account |
| GET | `/api/admin/restaurants` | List restaurants and ownership. Use `?summary=1` to omit menu details |
| POST | `/api/admin/restaurants` | Create a restaurant and its owner. An optional `catalogId` connects an imported listing |
| DELETE | `/api/admin/restaurants/:id` | Remove a listing from the public catalog. Send `{ "confirmation": "DELETE Restaurant Name" }` with the exact current name. Existing orders remain accessible. |
| GET | `/api/admin/orders` | Read up to 200 recent orders. Use `?refunds=1` to filter pending refunds and reviews before the limit |
| PATCH | `/api/admin/orders/:id/status` | Apply kitchen transitions or confirm a verified handoff after pickup. COD requires `cashCollected: true` |
| POST | `/api/admin/orders/:id/payment/sync` | Reconcile an online order or check a stored refund |
| POST | `/api/admin/orders/:id/refund` | Initiate a full refund for a cancelled, captured online order or check its existing refund |
| DELETE | `/api/admin/orders/:id` | Delete an eligible unpaid or legacy test order. Pickup, collected cash and online history block deletion |
| GET | `/api/admin/rides` | Read up to 200 recent passenger rides |
| PATCH | `/api/admin/rides/:id/status` | Update passenger ride status. Reopening an accepted ride requires an available assigned rider |
| DELETE | `/api/admin/rides/:id` | Delete a ride and its chat. Use a disposable test ride |

Typical errors are `400` for invalid input, `401` for absent or invalid staff credentials, `403` for a role or ownership denial, `404` for a missing resource or private booking token mismatch, and `409` for conflicts or illegal state transitions. API errors include a `message` field.

## Failure exercise

Simulate a missing cash acknowledgement after pickup by sending `{"status":"DELIVERED"}` for a COD test order. Expect 409 and reread the order. After simulating collection, resend with `cashCollected` set to true and verify payment `PAID`. Retry once and check `paidAt` stays the same. A gateway verification problem may return 502. Inspect the existing payment before retrying. A 429 means a rate limit was reached. Back off and check whether shared campus addresses or polling frequency contribute to the limit.

At larger scale add shared rate limiting, per-route error alerts and a scheduled payment check. [Payment manual](payment.md) · [System design](system-design.md) · [Automated tests](ci-cd.md)

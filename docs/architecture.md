# puukie system design

If this is your first time using the project, place a demo order and follow it into PostgreSQL. [Beginner’s guide](beginner-guide.md)

puukie uses a modular monolith for the campus pilot. [Design trade-offs and scaling exercises](system-design.md) React serves the guest, restaurant, rider, and admin interfaces. One Express API owns validation, auth, and workflow rules. PostgreSQL owns durable orders, stock flags, rider assignment, and chat. On Vercel, static React assets and the API share a domain. In development, Vite proxies API calls to Express.

Docker Compose packages the built React site and Express API in one `app` container. PostgreSQL runs in `db` with a persistent named volume. A one-shot `setup` container waits for database readiness, applies the Prisma migrations, and imports the campus catalog before `app` starts. Prisma's development tools are in the setup image. The app listens on port 5001 inside Compose and publishes port 8080 on the local machine by default. Client-side routes such as `/food` and `/dashboard` load React directly, and `/api/*` routes go to Express. [Dockerfile](../Dockerfile) · [Compose configuration](../compose.yaml)

```mermaid
flowchart LR
  Guest["Student or guest"] --> Web["React"]
  Restaurant["Restaurant staff"] --> Web
  Rider["Approved rider"] --> Web
  Admin["Administrator"] --> Web
  Web --> Api["Express API"]
  PM["Postman"] --> Api
  Api --> Access["Role and booking-token checks"]
  Access --> Catalog["Catalog"]
  Access --> Food["Food orders and delivery"]
  Access --> Ride["Passenger rides and chat"]
  Catalog --> DB[("PostgreSQL")]
  Food --> DB
  Ride --> DB
```

## Dashboard layout

React uses a shared layout for guest pages and the protected `/dashboard` route. On the dashboard, the signed-in role determines the header, page heading, and browser title. The roles `ADMIN`, `RESTAURANT`, and `RIDER` map to **Admin Dashboard**, **Kitchen Dashboard**, and **Rider Dashboard**. Food delivery, Campus rides, and Become a rider are hidden on the dashboard. The public browser title is **puukie · Pondicherry University**. The top header holds the theme toggle, which saves the light/dark choice to browser local storage. [Layout](../client/src/layouts/PublicLayout.jsx)

## Catalog removal

The **Manage Restaurants** action sends an admin-authenticated request to archive the selected listing. The API checks `DELETE <restaurant name>` against the saved name and guards the update against a concurrent rename or removal. It marks the restaurant as archived so it disappears from public listings and the admin’s active catalog, and checkout rejects new orders for it. Existing orders, menus, and the owner record remain linked. This lets staff fulfill orders that were placed before removal. Catalog imports match on the saved source URL and preserve the archived listing. [Admin route](../server/src/routes/admin.routes.js) · [Catalog import](../server/prisma/catalog/import.js)

## How a food order moves through the system

1. The browser keeps the bag in React state, keyed by menu item ID. It previews the subtotal, delivery fee from the menu response, and total. At checkout, it sends the restaurant ID and item quantities. The API checks that the restaurant accepts orders and that each item is priced, in stock, and belongs to that restaurant.
2. The food-order service writes the order, lines and payment in one transaction. COD creates a pending order with cash due. Online checkout waits for a verified capture before entering the kitchen queue. It snapshots the item name and unit price and sets `FoodOrder.deliveryFee` to ₹35. It calculates totals in paise and returns amounts in rupees with the guest booking token. The saved fee is used for future tracking and checkout retries. The migration gives older orders a fee of ₹0 so their totals remain accurate. A unique hash of the booking token and a payload fingerprint guard against duplicate orders and changes to a retried checkout while the original order exists. [Order service](../server/src/services/food-orders.js) · [Delivery fee migration](../server/prisma/migrations/20261214000000_food_delivery_fee/migration.sql)
3. The restaurant dashboard polls for its orders. Its staff accept the order, start preparation, and mark it ready. Each update checks the previous state in PostgreSQL so a stale dashboard cannot skip a step.
4. Approved online riders poll for ready orders. The available list shows pickup and item count. The claim transaction checks that the rider is free and that the order is still unclaimed. The transaction also checks for an active passenger ride. The rider who claims the order can see the drop-off and customer contact details.
5. The assigned rider marks pickup and delivery. For COD, the rider confirms the collected amount. The final transaction records delivery, receipt time and confirming user ID together. The guest browser polls the order using its booking token, and the kitchen can see the same status from its dashboard. An administrator can resolve a picked-up order by confirming delivery after checking the handoff.

```mermaid
stateDiagram-v2
  [*] --> PENDING: Cash on delivery
  [*] --> AWAITING_PAYMENT: Online checkout
  AWAITING_PAYMENT --> PENDING: Verified capture
  AWAITING_PAYMENT --> CANCELLED: Checkout expired
  PENDING --> ACCEPTED: Kitchen accepts
  ACCEPTED --> PREPARING: Kitchen starts preparation
  PREPARING --> READY: Kitchen marks ready
  READY --> READY: Rider claims
  READY --> OUT_FOR_DELIVERY: Assigned rider picks up
  OUT_FOR_DELIVERY --> DELIVERED: Assigned rider delivers
  PENDING --> CANCELLED: Kitchen cancels
  ACCEPTED --> CANCELLED: Kitchen cancels
  PREPARING --> CANCELLED: Kitchen cancels
  READY --> CANCELLED: Kitchen cancels before pickup
```

Passenger rides keep their own state and chat in `RideRequest` and `RideMessage`. A guest creates a ride and gets a ride-specific booking token. An online rider accepts it, both parties can chat, and the assigned rider completes it. Food and ride claims share the rider availability check. The online switch controls new assignments. An existing assignment can be completed after going offline.

## Booking expiration

A ride, unpaid COD order or legacy order qualifies for deletion when its status is `PENDING`, `assignedRiderId` is null, and its `createdAt` is strictly more than three hours old. For a paid online order matching this cutoff, the API preserves the order, cancels fulfillment and flags a refund. Unpaid online checkout expires after 30 minutes. A late capture also requires a refund. The sweep runs in one transaction. PostgreSQL cascades the deletion to the corresponding food order items or ride messages. Accepted rides, orders in preparation, and completed work are outside the cleanup filter. A guest booking token for a deleted record returns `404`.

The standalone Express server checks at startup and every minute while running. Requests under `/api/orders`, `/api/rides`, `/api/restaurant`, `/api/rider`, and `/api/admin` also trigger checks. The API shares an in-progress check and limits checks to once per minute per process. On Vercel, this runs during eligible requests, so deletion can occur later than the three-hour cutoff when the site is idle. [Cleanup service](../server/src/services/pending-bookings.js) · [API entry point](../server/src/index.js)

## What to improve as usage grows

| Priority | Change | Why |
| --- | --- | --- |
| 1 | Add order status and assignment events in the same transaction as each update | Preserve a clear operator timeline and make it possible to investigate delays, cancellations, and handoffs |
| 2 | Store all money amounts as integer paise and add inventory counts if kitchens need reservations | Define exact money storage and support atomic inventory reservations when quantities matter |
| 3 | Add a transactional outbox and a worker when dispatch needs notifications | PostgreSQL can commit the order and its notification event together. A retryable worker can send notifications and use the event ID to deduplicate them |
| 4 | Add cursor pagination for history and a shared rate-limit store when traffic justifies it | Bound history queries and make limits consistent across serverless instances |
| 5 | Measure order-to-accept, ready-to-claim, overdue deliveries, and API latency before changing infrastructure | These metrics indicate whether the main bottleneck is dispatch, kitchen workflow, database access, or polling |

Keep the current dashboards on polling for the campus pilot. Introduce push notifications when the data shows staff or riders miss updates. Keep the order and assignment transactions in PostgreSQL even if notification delivery moves into a worker.

The Express application keeps all backend modules in one deployable unit. A microservice is a piece of the system that can be deployed independently and communicates through a defined interface. A notification worker is a reasonable first candidate for a separate deployment if message volume or retries need dedicated capacity. Splitting orders and dispatch across services would also require coordinating updates across network calls. Measure peak request rates and booking delays to identify when a rush happens and which part of the workflow is overloaded before choosing where to split.

## Payment and failure handling

A guest who loses connectivity after submitting may retry with the original token and bag. The server compares a fingerprint, returns the same saved order on a match and rejects changed inputs. The Razorpay reference separately identifies the hosted payment link. A signed notification triggers a read of the gateway’s current state. A stored capture ID prevents duplicate release to the kitchen. Admins can reconcile orders, review exceptions and submit full refunds for cancelled paid orders. [Payment implementation and exercises](payment.md)

If notifications arrive late during a rush, compare the gateway record with the local payment before asking the student to act. At higher volume move this check into a scheduled reconciliation worker and measure unmatched receipts. Keep the protected status changes in the API. [System design](system-design.md) · [AWS incidents](aws-deployment.md#9-recover-from-a-production-incident) · [Release failures](ci-cd.md#5-recover-when-a-stage-fails)

# Designing puukie for one campus and beyond

Start with a single question. When two riders tap **Claim delivery** at the same time, which rider should the student see? Both phones may have seen the same available job a second earlier. The person who wins the database update gets the delivery. The other phone should refresh. That rule must hold even when many copies of the app are running.

Read the [beginner walkthrough](beginner-guide.md) first. [Architecture](architecture.md) records the current routes and transitions. This chapter explains the design choices and gives **hypothetical** capacity and failure exercises. The numbers below are teaching assumptions, independent of measured traffic.

## The running system

```mermaid
flowchart TB
  U["Student, kitchen, rider, admin"] --> B["React in browser"]
  B -->|Pages and JSON| A["One Express application"]
  P["Postman"] -->|HTTP| A
  subgraph Modules["Inside the application"]
    C["Catalog and menus"]
    F["Orders, kitchen and dispatch"]
    R["Rides and chat"]
    M["Payments and refunds"]
  end
  A --> C
  A --> F
  A --> R
  A --> M
  C --> D[("PostgreSQL")]
  F --> D
  R --> D
  M --> D
  M -->|Create link or fetch status| G["Razorpay when enabled"]
  G -->|Signed webhook| A
```

**Client and server** describe where work happens. React runs on the visitor’s device. Express validates requests and decides which changes are allowed. PostgreSQL stores records that must survive closing the browser or replacing a container. Postman is another client. Both the browser and Postman must follow the same rules.

**Modular monolith** describes how we package the backend. Catalog, bookings, dispatch and payments have distinct responsibilities in one Express deployment. Prisma connects the modules to one relational database. One team can trace a request through functions and keep related writes in one transaction. A deployment affects the whole backend and a busy endpoint can consume resources other modules need.

**Microservices** are independently deployed programs communicating through network interfaces or messages. A service can scale or release independently, at the cost of network timeouts, versioned contracts, distributed tracing and additional on-call work. Splitting food and rides immediately would make a shared rider’s availability harder to coordinate. Keep one authority for rider assignments until a replacement has a tested concurrency model.

## Which records belong together?

```mermaid
erDiagram
    User ||--o| RiderProfile : has
    User o|--o{ Restaurant : manages
    Restaurant ||--o{ MenuItem : lists
    Restaurant ||--o{ FoodOrder : receives
    FoodOrder ||--|{ FoodOrderItem : contains
    MenuItem ||--o{ FoodOrderItem : identifies
    FoodOrder ||--o| Payment : tracks
    RiderProfile o|--o{ FoodOrder : delivers
    RiderProfile o|--o{ RideRequest : accepts
    RideRequest ||--o{ RideMessage : contains
```

Read the forks as “many” and a small circle as “optional.” An imported restaurant can lack an owner. An order can lack a rider until assignment. Historical orders can lack a payment. The order line stores its purchase-time name, quantity and price. The receipt records the amount in paise. A later menu edit cannot rewrite yesterday’s receipt. [Database schema](../server/prisma/schema.prisma)

| Rule to protect | Current mechanism | What a failure would look like |
| --- | --- | --- |
| One checkout despite a network retry | Unique booking token hash and comparison of the original request fingerprint | Two tickets for one meal after a timeout |
| Exactly one rider wins | Conditional update of an unassigned ready order in a serializable transaction. The availability check includes passenger rides | Two riders travel to one pickup |
| Staff cannot skip kitchen steps | Role, restaurant ownership and expected previous status checks | The rider sees food as ready before cooking |
| Online food enters the queue after capture | Confirm gateway reference, amount and currency, then update payment and order together | Unpaid food is prepared or one payment triggers duplicate preparation |
| COD completion records collection | Require a cash acknowledgement and write collection plus delivery together | A delivered order still shows cash due |

A **transaction** commits its database writes together. **Serializable** transactions can abort when concurrent work would produce a result impossible in a one-at-a-time execution. Treat a conflict as a reason to read the latest state before retrying. **Idempotency** means repeating the same logical operation can produce the same final result. It matters when a network timeout hides a successful write. [Order logic](../server/src/services/food-orders.js) · [Ride claims](../server/src/routes/rider.routes.js) · [Payments](payment.md)

## Estimate demand before buying capacity

See the [local load test](load-testing.md) for measured read latency and the separate order-submission failure rate. The examples below are planning exercises.

A daily user is someone who visited during a day. A concurrent user is active now. Requests per second (RPS) count calls reaching the server. One active student can make multiple calls. Start by recording requests by endpoint, concurrent sessions, order writes, database query duration and time waiting for a connection.

| Hypothesis | Calculation | Interpretation |
| --- | --- | --- |
| 1,000 students track dinner simultaneously | 1,000 ÷ 10 seconds = 100 status reads/s | The tracker alone can dominate reads |
| 200 riders each load four resources every eight seconds | 200 × 4 ÷ 8 = 100 RPS | A dashboard refresh contains several HTTP calls |
| 1 million daily visitors average 20 API calls each | 20 million ÷ 86,400 ≈ 231 RPS averaged over the day | A daily average hides the after-class rush |
| 15% of those calls arrive in ten minutes | 3 million ÷ 600 = 5,000 RPS during the rush | This replaces the average for that interval. Avoid double counting the same polling traffic |
| At that peak a request takes 0.2 seconds on average | 5,000 × 0.2 ≈ 1,000 in flight in steady state | Slow requests occupy capacity for longer |

A response time percentile such as **p95** means 95 of every 100 requests finish within that duration. Suppose the team sets a target that 95% of catalog requests finish within 400 ms at lunch. Test against a representative catalog, realistic phones, realistic request mixes and a test gateway. Gradually raise traffic in staging. Record the first point where latency, errors, connection waits or queue age rise sharply. Repeat after changing one thing.

The current Prisma adapter permits up to five connections per process. With 20 app tasks, the app alone can open 100 connections. During deployment, old and new tasks may overlap. Budget for the maximum overlap, workers, migrations and emergency access before raising the task limit. Monitor database CPU, locks and waits alongside that connection count. [Connection settings](../server/src/prisma.js)

## Evolve in measured steps

### Campus pilot

Start with one codebase, one database, a repeatable build, backups and a working restore drill. The current catalog uses a snapshot, stock is a flag, and the dashboards poll. Use logs and timing measurements to separate a slow query from a kitchen that has more tickets than cooks. If restaurants need exact portions, reserve stock atomically with checkout and release it on cancellation or expiry.

### Thousands of concurrent visitors

1. Put multiple stateless Express tasks behind an Application Load Balancer (ALB). A task can handle the next request because the booking is in PostgreSQL. Track limits across instances in a shared store when needed. The current per-process rate limits can also affect many students sharing one campus network address.
2. Inspect slow queries with query statistics and read-only query plans. Add an index only after confirming the access pattern. Paginate history using a cursor such as creation time plus ID. Cap result sizes and retain a dedicated way to find old open cases.
3. Move images to object storage and a content delivery network (CDN) if media takes most bandwidth. Keep object references in the database. For public menus, evaluate a short cache lifetime and invalidate on price, archive and stock changes. The API currently sends `no-store` for these JSON routes. Change caching deliberately and exclude private trackers, staff data and payment requests.
4. Start read replicas with delay-tolerant reports. A replica can lag after a write. Keep read-after-write tracking, assignment, payment checks and checkout on the primary database. If the cache fails, limit simultaneous cache fills so a flood of identical reads does not overwhelm the primary.
5. Replace per-process cleanup with a scheduled worker if duplicate sweeps become costly. Alert on the age of expired-but-unprocessed records. Add durable scheduled checks for missing payment confirmations and unprocessed refunds.

### Multiple campuses and millions of daily visitors

This is a possible future layout. Add components when measurements show which problem they solve.

```mermaid
flowchart LR
  Web["Browsers"] --> Edge["CDN and web firewall"]
  Edge --> Static["Object storage"]
  Edge --> LB["Load balancer"]
  LB --> API["Stateless API tasks"]
  API --> Cache["Public menu cache"]
  API --> Primary[("Primary DB and outbox")]
  Primary --> Replica[("Reporting replica")]
  Primary --> Relay["Event publisher"]
  Relay --> Queue["Durable queue"]
  Queue --> Workers["Notification and reconciliation workers"]
  Queue --> Failed["Dead-letter queue"]
  Workers --> Provider["Messaging or payment provider"]
```

- **Outbox and queue.** Save an `OrderReady` event and the ready status in the same database transaction. A publisher sends committed events to a queue. A worker sends the notification and records the event ID. If the publisher restarts after sending, the worker recognises the duplicate. After bounded retries with increasing delays, move repeated failures to a dead-letter queue for investigation and controlled replay.
- **Backpressure and circuit breakers.** If a provider slows down, cap in-flight calls and queue optional work. After repeated failures temporarily stop calls, then try a few probes. Show payment pending while verification is uncertain. Offer COD for new orders when online checkout is disabled. Reconcile outstanding debits before arranging another collection.
- **Events and consistency.** Notifications may arrive seconds after a committed order. That delay is eventual consistency. Rider assignment and payment amounts require stronger checks. A saga coordinates separate committed operations when one transaction cannot cover them. An example is refunding a captured payment after the kitchen cancels. The refund is a new, traceable action.
- **Partitioning and sharding.** First add an explicit campus identity and tenant authorization to every related query. Partition large history tables by date when retention and query plans justify it. If a single writer becomes the measured bottleneck, route whole campuses to database shards. Keep a rider’s active assignments in one authoritative partition. Design a move procedure for unusually busy campuses before splitting them.
- **Service boundaries.** Extract notifications first if their retry load interferes with checkout. Give the new service its own storage and versioned events. Use request IDs and traces across the boundary. Consider independent payment infrastructure when auditing, uptime or ownership require it. Keep an explicit owner for each write.
- **Regional failure.** Start with multiple availability zones. Add cross-region backups or a warm standby when the required recovery time justifies it. Rehearse blocking writes to the old primary before switching traffic. Reconcile gateway transactions after any recovery window in which data could be missing.

## Incident practice

For each exercise, identify how many people are affected, when symptoms started and what changed. Assign one person to coordinate. Preserve timestamps, release ID and affected order IDs. Remove tokens, phone numbers, payment URLs and credentials from shared reports.

| Symptom | Check first | Contain and recover | Verify and improve |
| --- | --- | --- | --- |
| Menus load but orders fail | Compare HTTP status and the API readiness check. Look at stock, migration and DB errors | Pause new writes if integrity is uncertain. Restore database access or roll back incompatible app code | Place one staging order and count its lines. Add a write-path synthetic test |
| Food is ready for 25 minutes | Compare the ready queue, number of free approved riders and claim conflicts | Dispatch operations can coordinate pickup. Restore availability or fix a stale assignment | Measure ready-to-claim time separately from API latency |
| Two students report duplicate charges | Compare request IDs, gateway capture IDs and local order references | Stop repeat payment attempts. Reconcile each receipt, then refund confirmed duplicates under review | Add alerts on unmatched captures and duplicate references |
| Chat is delayed during class change | Compare polling volume, database waits and message query time | Reduce optional refreshes and protect checkout. Restore shared capacity | Test a push channel with reconnection and message replay |
| A release produces errors | Compare old and new task logs and target health | Halt rollout and restore a compatible previous task revision | Replay smoke checks, document the cause and add a regression test |
| A table was accidentally changed | Identify the last good timestamp and stop harmful writes | Recover to a separate database, compare data, reconcile newer orders and switch after validation | Practise restoration and tighten write permissions |

**RPO** is the maximum data loss measured in time. **RTO** is the target time to restore service. For example, a team proposing five minutes of data loss and thirty minutes of downtime must time an actual recovery, including DNS, secrets and reconciling cash and gateway activity. A backup that takes two hours to restore misses that recovery target. Record actual results, decide which gap to close, and repeat the drill.

Continue with the [AWS deployment and recovery manual](aws-deployment.md) and [release pipeline](ci-cd.md).

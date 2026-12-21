# Load testing puukie locally with Docker

**Baseline on 19 December 2026.** The unchanged application passed **30,000 of 30,000 reads** across three local trials. At 50 concurrent request slots it reached a median **1,891 successful reads/second** with a median **39.4 ms p95**. The simultaneous checkout test exposed a serious reliability problem. **113 of 240 intended food orders were saved**. All 120 ride submissions succeeded.

These are short, local API bursts. The read rate applies only to the five GET endpoints below. It cannot predict daily users, sustained production throughput, payment speed or the number of orders a kitchen can fulfil. The existing app, database, rate limits and deployment pipelines were left unchanged.

[Measured trial reports](load-testing-results.json) · [Docker overlay](../compose.load.yaml) · [Test launcher](../scripts/load-test.sh) · [Coordinator and SQL checks](../scripts/load-test.mjs) · [HTTP client](../scripts/load-client.mjs)

## 1. Reproduce one trial

Start Docker Desktop. Use a recent Docker Compose version that supports `dockerfile_inline`, `!reset` and `--wait`. Use Node.js 24 or newer for the coordinator, plus Bash and OpenSSL. The application and HTTP clients run inside Docker. The host coordinates the test through the Docker CLI.

```bash
cd ~/Documents/Projects/puukie
docker version
docker compose version
node --version
openssl version
bash scripts/load-test.sh
```

Use your own clone path if necessary. No npm install on the host, database password, Razorpay account, ngrok or AWS access is needed. Docker may need internet access to build missing images. Run the launcher from this project. Avoid pointing a load generator at the everyday app.

1. The launcher creates a random `puukie-load-…` Compose project with fresh secrets. It ignores the root `.env`, disables Razorpay, publishes no app port and keeps test traffic on an internal Docker network. The named database volume belongs only to this run.
2. Compose builds the standard application and migration images, starts PostgreSQL, applies migrations and imports the campus catalog. A separate setup command seeds the Test Kitchen, demo accounts and rider. The coordinator checks that the order and ride tables start empty.
3. Ten client containers discover the kitchen. Each creates one practice order and one ride in sequence to use for tracking. Each then makes 20 warm-up reads. These 240 setup requests per run are excluded from reported performance.
4. Clients run three read phases and one booking phase. The coordinator reads PostgreSQL directly to count the saved orders, lines, payment rows and rides. It prints a JSON report and runs correctness assertions.
5. The shell removes only that project's containers, local images, network and volume on exit. Timing samples and the report remain on your computer under `output/load-testing/<project>/`. The regular app on port 8080 and the pgAdmin database on port 55480 are separate.

**How to recognise a failed test.** All three baseline runs exited with code 1 after writing results because the checkout assertions failed. This is intentional. A healthy container can still return failed bookings. If you see `Check failed samples`, inspect the `book` row and status codes. If failure occurs before a report appears, check Docker availability, image builds, setup logs and memory first.

## 2. Repeat and inspect results

For three fresh trials, run the following from the repository root. This example records each exit code so a failure does not hide the later runs.

```bash
results="$(mktemp -d)"
echo "$results"
for trial in 1 2 3; do
  status=0
  bash scripts/load-test.sh > "$results/trial-$trial.log" 2>&1 || status=$?
  echo "Trial $trial exited with $status"
  grep -E '^Isolated project|^read[0-9]|^book |^Timing samples' "$results/trial-$trial.log"
done
```

Copy the project name printed by the launcher into the following command. It displays the summary without requiring pgAdmin.

```bash
PROJECT=puukie-load-REPLACE_WITH_THE_RUN_ID
node -e '
  const report = require("./output/load-testing/" + process.argv[1] + "/report.json")
  console.table(report.phases.map(({ byRoute, ...summary }) => summary))
  console.table(report.phases.find(p => p.phase === "book").byRoute)
  console.log(report.saved)
' "$PROJECT"
```

In each phase file, a sample is `[route, HTTP status, validation passed, duration in microseconds]`. The harness avoids recording tokens or request bodies. A status of zero means no HTTP response was received. Wrong status codes, network errors and unexpected JSON all count as failures. A client times out a request after ten seconds.

For an interrupted run, check `docker compose ls -a`. If cleanup did not finish, use the **exact random project name** printed for that test. Verify ownership before removing any resources. Never use a volume-removal command on the ordinary `puukie` project to clean a test.

## 3. What the numbers measure

| Test setting | Recorded value |
| --- | --- |
| Docker environment | Docker Desktop on an ARM64 Mac, Engine 29.10.1, Compose 5.8.1, 8 vCPUs and about 3.82 GiB of Docker memory shared across services |
| App and database | One Node.js 24.24.0 Express app, Prisma pool limit 5, one PostgreSQL 18.7 database |
| Dataset | 18 active restaurants, 2,353 menu items, 10 initial food orders and 10 rides after fixture setup |
| Load generation | Ten Node.js containers on the same Docker network. Each runs 1, 3 or 5 sequential request loops in parallel |
| Request pacing | Each loop sends the next request once the previous response has been checked. No artificial delay. Faster responses let clients send more requests |
| Rate limits | Each container sends 1,044 requests, including 22 booking POSTs. The app limits remained at 1,200 API calls and 24 booking submissions per source per 15 minutes |
| Exclusions | UI rendering, image downloads, mobile networks, internet latency, TLS termination, real payments, staff dashboards and AWS infrastructure |

**Concurrency** means the upper bound on requests in flight. At the highest level, ten containers each run five loops. Finishing loops reduce concurrency toward the end of a phase. These are simulated requests, not 50 real students.

**Successful requests per second (RPS)** equals validated responses divided by elapsed seconds from the earliest client start to the last client finish. It excludes Docker startup and teardown. **p95** means at least 95% of recorded requests completed within that duration. The client times the HTTP call, reading and parsing JSON, and response checks. Percentiles include failures, which can return quickly. Each run pools individual timings from all clients and uses the nearest-rank percentile. Each summary column below takes the median of the three per-run values.

Two early diagnostic runs put bookings before reads. One client failed to obtain a tracking fixture. The final protocol creates fixtures separately before read measurements. Only the three full trials using this final protocol contribute to the baseline. The [saved results](load-testing-results.json) identify each run, app image and fixture count.

## 4. Read results

Each route receives 20% of the requests. Clients rotate through the available menus and use their own private guest tokens for tracking. Each route received 6,000 measured reads over three trials.

| API route | Validated behavior | Median p95 at 50 slots |
| --- | --- | ---: |
| `GET /api/restaurants` | Expected number of restaurants | 24.79 ms |
| `GET /api/restaurants/:id/menu` | Restaurant ID and menu length match the catalog | 46.41 ms |
| `GET /api/available-riders` | Rider available | 25.57 ms |
| `GET /api/orders/:id` | Correct order, ₹165 total and cash due | 36.98 ms |
| `GET /api/rides/:id` | Correct pending ride | 35.53 ms |

| Concurrent request slots | Reads per trial | Successful RPS, trials 1 / 2 / 3 | Median RPS | Median p50 | Median p95 | Median p99 | Failures across trials |
| ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 10 | 2,000 | 1,570.24 / 1,526.80 / 1,351.48 | 1,526.80 | 6.05 ms | 10.84 ms | 13.83 ms | 0 / 6,000 |
| 30 | 3,000 | 1,714.45 / 1,701.37 / 1,524.23 | 1,701.37 | 16.42 ms | 29.34 ms | 36.41 ms | 0 / 9,000 |
| 50 | 5,000 | 1,938.12 / 1,891.05 / 1,632.58 | 1,891.05 | 25.77 ms | 39.40 ms | 51.19 ms | 0 / 15,000 |

The 50-slot phases lasted **2.58–3.06 seconds** each. Their p95 values were 38.48, 39.40 and 50.33 ms. In trial 2, 5,000 successful reads divided by about 2.644 seconds gives 1,891 reads/second. With five times as many request slots as the first phase, median throughput increased about 24% and p95 more than tripled. This indicates increasing wait time. Profiling is needed to locate the bottleneck. The busiest phase was a burst, and the highest sustainable rate remains unknown.

## 5. Checkout and ride results

Imagine a student double-taps **Place order** while the campus network is slow. Both requests carry the same UUID and identical order contents. We expect one HTTP 201 response that creates the order and one HTTP 200 replay that returns the same order ID. A retry should not create a second food ticket.

Each of the ten clients submits eight such pairs to the same kitchen, with at most two concurrent POSTs per client. Each order contains two ₹65 dosas plus ₹35 delivery. Each client then submits four independent ride bookings. This creates up to 20 simultaneous requests, **160 food POSTs plus 40 ride POSTs per run**. The workload deliberately stresses duplicate submissions. It does not establish a failure rate for ordinary single-click orders.

| Baseline trial | Food HTTP 201 | HTTP 200 replays | HTTP 409 | HTTP 500 | Successful pairs / 80 | New orders saved / 80 | Rides saved / 40 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 38 | 34 | 82 | 6 | 34 | 38 | 40 |
| 2 | 38 | 35 | 80 | 7 | 35 | 38 | 40 |
| 3 | 37 | 36 | 78 | 9 | 36 | 37 | 40 |
| **Total** | **113** | **105** | **240** | **22** | **105 / 240** | **113 / 240** | **120 / 120** |

- **HTTP outcome.** 262 of 480 food requests failed (54.58%). There were 240 conflicts and 22 internal server errors. All 120 ride POSTs returned HTTP 201.
- **Student outcome.** 105 pairs returned the expected two responses, 8 more saved an order with only one successful response, and 127 intended orders had no saved order. Counting successful requests alone would hide this distinction.
- **Database outcome.** After subtracting the ten setup orders per run, PostgreSQL held 113 new orders, 113 matching COD payment records and 113 order lines. The SQL check required pending orders, two items at ₹65, ₹35 delivery and a COD payment of 16,500 paise marked `DUE`. This checks the integrity of saved orders. Missing orders still count as failures.

The report's `saved` object **includes** the ten initial orders and rides per trial. For example, trial 1 recorded 48 orders, so 38 came from the booking burst. A passing trial requires 80 successful pairs, 90 total orders, 90 correct order lines and payments, and 50 rides including the fixtures.

## 6. Why checkout failed and what to change

PostgreSQL logged `could not serialize access due to read/write dependencies among transactions` during all three trials. The app also logged `DriverAdapterError` without a top-level error code. These are strong signs of concurrent transaction conflicts. The logs do not correlate every failed HTTP request with a database error, so the exact cause of each 500 remains unconfirmed.

The [order service](../server/src/services/food-orders.js) already protects each booking token with a unique hash and checks the payload fingerprint. It reads prices and creates the order, line and payment inside a serializable transaction. If Prisma reports a unique-key or write conflict, it looks once for an existing order. When another transaction has already committed the matching order, the service can replay it. When no committed match is visible, the current code rethrows the error. The [Express error handler](../server/src/index.js) returns 409 for several known database errors and 500 for unrecognised errors.

### Proposed fix, left out of the application

1. **Identify conflicts precisely.** Log a request ID, Prisma code, nested adapter error kind, SQLSTATE, attempt and elapsed time. Avoid logging tokens, payment secrets and personal details. Separate transaction conflicts from validation failures, changed order contents and actual duplicate records.
2. **Recover a matching order first.** Keep the original idempotency key. Read by its unique hash after a conflict. Return the existing order only when the payload fingerprint matches. A changed bag using the same token must still fail.
3. **Retry the whole transaction only for known transient conflicts.** Handle PostgreSQL serialization failures (`40001`) and the appropriate Prisma or adapter equivalents. Re-read restaurant availability, prices and stock each time. Apply bounded exponential backoff with random jitter and an overall time limit. Do not repeat payment or external side effects. [PostgreSQL transaction retry guidance](https://www.postgresql.org/docs/18/mvcc-serialization-failure-handling.html)
4. **Reduce contention.** Inspect the SQL issued by Prisma and time spent waiting for a connection. Test moving response-only queries outside the transaction while keeping the price snapshot, order and payment atomic. Compare distinct order tokens with duplicate pairs, then compare one busy kitchen with multiple kitchens.
5. **Prove recovery.** Require every pair to return one 201 and one 200 for the same ID, with one correct payment and line. Test changed payloads, unavailable dishes and exhausted retries. Track completed orders, errors and p95 together before enabling the change.

### Isolated retry experiment

A temporary copy tested up to five retries after the first attempt with a random 5–15 ms starting delay that doubled on each retry. The same three-trial workload saved **238 of 240** intended orders with **4 failed food requests out of 480**. Median food POST p95 increased from **39.61 ms to 205.25 ms**. The baseline includes many fast failures. This trade-off and two missing orders make the experiment a starting point for further work. No retry code was applied to puukie. These figures are recorded separately under `isolatedExperimentBookingOnly` and excluded from the résumé.

## 7. Résumé wording

- Built Node.js, Express.js and PostgreSQL REST APIs that handled a median **1,891 reads/s at 39.4 ms p95** in local Docker bursts with 50 concurrent request slots.
- Investigated PostgreSQL serialization conflicts across **240 paired checkout attempts**, reconciling saved orders with payment records and proposing bounded, idempotent retries.
- Built Jenkins and GitHub Actions CI/CD pipelines targeting AWS ECS and developed a separate Docker load test that validated **30,000 reads across five endpoints with zero failures**.

For a production estimate, run a longer test in a staging environment with a realistic database size, user think time, varied write patterns, network latency, monitored resource usage and independent load generators. See [system design](system-design.md#estimate-demand-before-buying-capacity) and [delivery checks](ci-cd.md).

# Food payments in puukie

Start with the [two-dosa walkthrough](beginner-guide.md#complete-your-first-food-order). A ₹130 bag plus ₹35 delivery costs ₹165, or **16,500 paise**. This chapter uses that one order throughout. Campus rides currently have no fare calculation or checkout.

## Two questions for every order

**Where is the food?** Read `FoodOrder.status`. **Who has received the money?** Read `Payment.status`. Someone can pay online before anyone starts cooking. A rider can also pick up a COD order while the student still owes ₹165.

| Moment | Food status | Payment status | Who should act |
| --- | --- | --- | --- |
| Student chooses cash on delivery (COD) | `PENDING` | `DUE` | Kitchen can accept immediately |
| Student chooses online | `AWAITING_PAYMENT` | `PENDING` | Student opens the hosted link. The kitchen queue excludes this order |
| API verifies a full captured payment | `PENDING` | `PAID` | Kitchen can accept. The rider should collect ₹0 |
| Kitchen prepares food | `ACCEPTED` → `PREPARING` → `READY` | `DUE` or `PAID` | Available rider claims it and confirms pickup |
| Rider reaches the guest | `OUT_FOR_DELIVERY` | `DUE` or `PAID` | Read the payment label and amount |
| Successful handoff | `DELIVERED` | `PAID` | Guest can refresh the tracker |
| Kitchen cancels before pickup | `CANCELLED` | COD becomes `CANCELLED`. Captured online funds become `REFUND_PENDING` | Admin reviews and initiates the online refund |

An older order can show **Payment unrecorded**. The migration preserves that history. A payment is a receipt or collection record. It does not calculate restaurant payouts, reconcile physical cash deposits or transfer rider earnings.

## Try COD with no keys

1. Start [Docker and seed the local demo](../README.md#run-with-docker-compose). Go to **Food delivery → Accepting orders only → puukie Test Kitchen**. Add two Masala Dosas. Choose **Cash on delivery** and place the order. Keep the student tab open.
2. Use the kitchen account in a separate profile. Accept, prepare and mark ready. Switch that window to the rider account. Claim the delivery and mark it picked up.
3. Click **Mark delivered** with the cash box empty. The browser asks for confirmation. The API also rejects a direct completion request without `cashCollected: true` with HTTP 409. In the local simulation, tick **I collected ₹165 in cash** and mark delivered. For a real handoff, confirm only after counting the cash.
4. In pgAdmin, open **Query Tool** for the same database. Replace `123` with the order number shown in the tracker. [Connection instructions](docker-manual.md#view-docker-postgresql-in-pgadmin)

```sql
SELECT o.id, o.status AS food, p.method, p.status AS payment,
       p."amountPaise", p."amountPaise" / 100.0 AS rupees,
       p."paidAt", p."collectedBy"
FROM "FoodOrder" o
LEFT JOIN "Payment" p ON p."orderId" = o.id
WHERE o.id = 123;
```

Expect `DELIVERED / COD / PAID / 16500`. The collection time and confirming staff user ID should be populated. The server writes both changes in one transaction. Repeating confirmation returns the existing receipt. A manager can use the admin status API for a verified exception with the same cash confirmation. The saved ID identifies the confirming account.

## How online payment works

A **gateway** provides the hosted payment page. **Capture** means the gateway has confirmed collection. **Reconciliation** means checking puukie’s records against the gateway. A **webhook** is an HTTP request sent by the provider when an event occurs.

```mermaid
sequenceDiagram
    participant S as Student
    participant A as Express
    participant D as PostgreSQL
    participant R as Razorpay
    participant K as Kitchen
    S->>A: Create ONLINE order with request token
    A->>D: Save order, prices, reference and pending payment
    A-->>S: Order ID and private booking token
    S->>A: Get payment link with booking token
    A->>R: Find or create link for reference and 16500 paise
    A-->>S: HTTPS checkout URL
    S->>R: Pay on hosted page
    alt Manual verification
        S->>A: Check payment status
    else Public webhook configured
        R->>A: Signed payment link event
    end
    A->>R: Read current payment link and capture
    A->>D: Verify and commit PAID plus PENDING
    K->>A: Poll incoming orders
    A-->>K: Paid order ready for acceptance
```

The server reads menu prices, rounds each unit to paise, multiplies by quantity and adds the fee once. The browser supplies IDs and quantities. A single `Payment` row per order stores the integer amount and a unique reference. The gateway gets that reference and amount. Payment credentials and card details belong on the provider’s hosted page.

### Configure a test checkout

**Goal** — use one online Test Kitchen order to see a simulated ₹165 payment become a full refund. Allow about 15 minutes, keep Docker Desktop running and stay connected to the internet. Your browser and PostgreSQL run locally. The API calls Razorpay’s test environment over HTTPS. Test-mode payments simulate the transaction without moving real money. [Razorpay test mode](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/)

Choose one way to verify this order. For a manual exercise, follow steps 1–8 using **Check payment status** and **Check payment**. For automatic updates, finish steps 1–4, then follow [Local webhooks with Docker and ngrok](#local-webhooks-with-docker-and-ngrok) **before placing the order**. Both paths use the same test keys, staff accounts and SQL query.

#### 1. Get the two Razorpay test credentials

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/) or create an account. Select the merchant account for this exercise. Use the mode switch to select **Test Mode**. You can generate test keys before adding a website.
2. Open **Account & Settings**. Under **Website and app settings**, choose **API Keys**.
3. If you see **Generate Key**, click it and save both the **Key ID** and **Key Secret** securely while the dialog is open. If your account already has a saved test key pair, you can reuse it. The dashboard may only show the ID later. Regenerating an existing key can affect other integrations using it. [Razorpay API keys](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/)
4. If you see separate **Public keys** and **Secrets** sections, use **Secrets → Generate secret**. Name it `puukie-local`, generate it and save the public key ID and new secret from the dialog. [Razorpay accounts with multiple secrets](https://razorpay.com/docs/payments/dashboard/account-settings/api-key-secrets)
5. Confirm that the ID begins with `rzp_test_`. Stop if you see `rzp_live_` and switch the dashboard to Test Mode. Store the values privately. Keep secrets out of chat, screenshots, Git and frontend code.

#### 2. Configure the Docker environment

On this Mac, open Terminal and run the commands below. If your checkout is elsewhere, use the directory containing `compose.yaml`. For a fresh copy, first create the root `.env` using the [Docker quick start](../README.md#run-with-docker-compose).

```bash
cd ~/Documents/Projects/puukie
openssl rand -hex 32
```

The OpenSSL command prints a fresh random value. Copy it privately for `RAZORPAY_WEBHOOK_SECRET`. You choose this secret yourself. puukie requires a nonempty webhook secret even when you use manual checks on localhost.

Now open the configuration file in Terminal.

```bash
nano .env
```

In the project root `.env`, preserve `PUUKIE_DB_PASSWORD` and `PUUKIE_JWT_SECRET`. Add or update each of these four settings once. Replace the entire example value on each of the last three lines. Docker reads the root file. The native Node setup uses `server/.env` instead.

```dotenv
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_REPLACE_WITH_YOUR_FULL_TEST_KEY_ID
RAZORPAY_KEY_SECRET=REPLACE_WITH_THE_TEST_KEY_SECRET_FROM_RAZORPAY
RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_THE_RANDOM_VALUE_YOU_GENERATED
```

In nano, press **Control+O**, **Enter**, then **Control+X**. Keep the existing file if Razorpay also offers a downloadable environment file. Copy just the required values into the project file. The API key pair authenticates outgoing calls. The webhook secret lets the server verify incoming notifications when enabled.

#### 3. Start Docker and check the configuration

Run these from the same terminal. The second Compose file exposes PostgreSQL on your computer’s loopback address for pgAdmin. Compose applies updated environment values when it recreates the app.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml config --quiet
docker compose -f compose.yaml -f compose.pgadmin.yaml up --build -d --wait
docker compose -f compose.yaml -f compose.pgadmin.yaml ps -a
docker compose -f compose.yaml -f compose.pgadmin.yaml port db 5432
curl -fsS http://localhost:8080/api/ready
```

Expect `app` and `db` to be healthy, `setup` to exit with code 0, the database port to show `127.0.0.1:55480` and the API to return `{"status":"ready"}`. Use your configured ports if you changed them. The readiness check confirms the API can read the payment table. Razorpay checks the credentials when the app contacts it.

Open [restaurants taking orders](http://localhost:8080/food?orderable=1). If **puukie Test Kitchen** or the demo logins are missing, run the following command once on your local practice database and refresh. Skip this command if you already have the demo accounts.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml run --rm -e SEED_DEMO=true setup npm run prisma:seed --workspace server
```

Open the Test Kitchen menu. For example, the verified local menu URL was `/food/52`. For that ID, open [the menu JSON](http://localhost:8080/api/restaurants/52/menu) and look for `"onlinePaymentMode":"test"`. Substitute the ID from your own menu URL if it differs. A value of `null` means online checkout is disabled. Check the four root settings, ensure the key prefix matches the mode, then repeat the Compose `up` command. Avoid sharing unredacted configuration output.

#### 4. Connect pgAdmin before placing the order

1. Open pgAdmin Desktop. If **puukie Docker** is already registered, connect to it. Otherwise, right-click **Servers → Register → Server**. Under **General**, enter `puukie Docker`.
2. Under **Connection**, enter host `127.0.0.1`, port `55480` or the port reported above, maintenance database `puukie`, username `puukie` and the `PUUKIE_DB_PASSWORD` value from the root `.env`. Save. [Detailed pgAdmin instructions](docker-manual.md#view-docker-postgresql-in-pgadmin)
3. Expand **Servers → puukie Docker → Databases**. Right-click **puukie → Query Tool**. Paste the query below. After the next step, replace `123` with the numeric **puukie order number** from the student tracker. Omit the `#`. Click **Execute** or press **F5**. Run the same query again after each step to see the saved changes.

```sql
SELECT o.id AS order_id, o.status AS food_status,
       p.method, p."gatewayMode" AS mode, p.status AS payment_status,
       p."amountPaise", round(p."amountPaise" / 100.0, 2) AS rupees,
       p.reference, p."linkId", p."gatewayPaymentId", p."refundId",
       p."paidAt", p."updatedAt"
FROM public."FoodOrder" AS o
JOIN public."Payment" AS p ON p."orderId" = o.id
WHERE o.id = 123;
```

A `JOIN` matches the receipt to its food order. The numeric order ID belongs to puukie. Razorpay uses separate identifiers for the checkout link (`plink_…`), payment (`pay_…`) and refund (`rfnd_…`). A blank or `NULL` field means the app has yet to record that value. Use the query for inspection. Changing the row yourself would bypass the payment checks.

#### 5. Create one online order as the student

1. Use a private browser window for the student and a regular window for staff. Keep the student tab open so it retains the booking token.
2. In the student window, open **Food delivery → Accepting orders only → puukie Test Kitchen**. Set **Masala Dosa** to two, then click **Add 2 to bag**. Expect ₹130 plus ₹35 delivery on the original menu. Use **View bag** on mobile.
3. Enter `Demo Student`, `9000000004` and `University Library` in the puukie form. Choose **Pay online with Razorpay (test)**, then **Continue to payment**. Record your order number and run the pgAdmin query. Expect food `AWAITING_PAYMENT`, payment `PENDING`, method `ONLINE` and mode `test`. The kitchen receives the order after the API verifies capture.
4. Click **Get payment link**. Re-run the query and check that `linkId` is populated. Click **Pay ₹165 on Razorpay** to open the hosted page in a new tab. Complete payment and check its status in puukie within 30 minutes of order creation. [How Razorpay Payment Links work](https://razorpay.com/docs/payments/payment-links/)

#### 6. Simulate payment and confirm capture

**Do I need my own UPI ID or QR code?** No. puukie creates a hosted Payment Link for your test merchant account. The student can use a simulated payment method. No personal UPI ID, UPI PIN, QR upload, bank app or real transfer is needed for the order or refund.

If checkout offers a UPI ID field in **Test Mode**, enter `success@razorpay` to simulate payment or `failure@razorpay` for a separate failure exercise. Razorpay documents UPI Intent and QR flows for Live Mode. The methods shown may vary. If the UPI ID field is missing, use the test card below or a mock netbanking success. Stay in Test Mode. A failed attempt alone should never release the order to the kitchen. [Razorpay test payment methods](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)

On Razorpay’s hosted **test** page, confirm the amount. Enter any required test contact details and choose **Card** if available. Use this published Indian test card only in Test Mode. [Razorpay test cards and mock bank instructions](https://razorpay.com/docs/payments/payments/test-card-details/)

| Field | Test value |
| --- | --- |
| Visa debit card | `4100 2800 0000 1007` |
| Cardholder if requested | `Demo Student` |
| Expiry | Any future month and year |
| CVV | Any three digits, for example `123` |
| Mock bank | Select **Success** if shown. If the simulated bank asks for a test OTP, use a value such as `123456` and submit |

The sample OTP applies only to the simulated payment screen. Use your own authentication method for dashboard sign-in. If Card is unavailable, use a test payment method enabled for your merchant account.

1. In the Razorpay Dashboard, keep **Test Mode** selected. Open **Transactions → Payments** and inspect the ₹165 payment. Look for **Captured** and its `pay_…` ID. An authorised-only payment still needs capture. [Razorpay payment details](https://razorpay.com/docs/payments/payments/dashboard/)
2. Return to the original student tab and click **Check payment status**. This makes Express fetch the current link and check its reference, INR amount and capture. The student should see **Online (test) · Paid · ₹165**. The food status now reads **Pending**, meaning the kitchen can accept it.
3. Press **F5** in pgAdmin. Check that `gatewayPaymentId` matches the Razorpay payment ID, `paidAt` has a timestamp, `amountPaise` is `16500` and `refundId` is still empty. Keep this same order for the refund.

#### 7. Cancel in the kitchen and refund as admin

1. In the staff window, open [partner sign-in](http://localhost:8080/login). Use `kitchen@puukie.local` and `password123` on the seeded local database. Locate the student’s order in **Kitchen Dashboard**. Click **Cancel order** while the food is still pending. Cancellation is available until pickup. This exercise needs no rider.
2. Execute the query again. Food is `CANCELLED` and payment is `REFUND_PENDING`. An empty `refundId` at this stage means puukie has recorded the need for a refund. An administrator still needs to request it.
3. Sign out of the kitchen. Sign in as `admin@puukie.local` with the same local demo password. Under **Manage Orders**, enable **Refunds and payment reviews only**. Match the order number, **Online (test)** label, ₹165 amount and `pay_…` ID.
4. Click **Refund order** once and confirm the full amount. Start the refund through puukie so it receives the refund ID. Use the Razorpay Dashboard to inspect this same refund. Issuing a second refund from the provider dashboard would bypass this exercise.
5. In pgAdmin, look for `refundId` beginning with `rfnd_`. For manual verification, use **Check payment** if the payment still reads `REFUND_PENDING` after a short wait. For webhook verification, leave the button alone. A processed refund can disappear from the filtered list automatically. Clear **Refunds and payment reviews only** to see it again.
6. In Razorpay Test Mode, open **Transactions → Refunds** and select **View All** if needed. Match the refund ID, original payment ID, full amount and **Processed** status. [View refunds in Razorpay](https://razorpay.com/docs/payments/refunds/view) · [Razorpay refund API](https://razorpay.com/docs/api/refunds/fetch-with-id/)
7. Re-run the query and refresh the student tracker. The final result is **CANCELLED / ONLINE / test / REFUNDED**. The original amount, payment ID and `paidAt` stay on the row alongside the refund ID. They describe the original simulated capture and its reversal.

#### 8. Compare your results

| When you execute the query | Food status | Payment status | What changed |
| --- | --- | --- | --- |
| After **Continue to payment** | `AWAITING_PAYMENT` | `PENDING` | One payment record and a unique reference |
| After **Get payment link** | `AWAITING_PAYMENT` | `PENDING` | `plink_…` recorded |
| After successful payment and status check | `PENDING` | `PAID` | `pay_…` recorded. `paidAt` shows when puukie verified the capture |
| After kitchen cancellation | `CANCELLED` | `REFUND_PENDING` | Refund required, no refund ID yet |
| After admin submits a pending refund | `CANCELLED` | `REFUND_PENDING` | `rfnd_…` recorded. A fast refund can skip this intermediate result |
| After Razorpay reports processed | `CANCELLED` | `REFUNDED` | Full refund verified |

If you lose the order number, find recent test orders with this read-only query, then match the ID and creation time before taking action.

```sql
SELECT o.id, o."createdAt", o.status AS food_status, p.status AS payment_status,
       p."amountPaise", p."gatewayPaymentId", p."refundId"
FROM public."FoodOrder" o
JOIN public."Payment" p ON p."orderId" = o.id
WHERE p.method = 'ONLINE' AND p."gatewayMode" = 'test'
ORDER BY o."createdAt" DESC, o.id DESC
LIMIT 10;
```

#### If a checkpoint fails

- **Online payment unavailable.** Re-check the root `.env` values, especially `RAZORPAY_MODE=test` and the `rzp_test_` prefix. Recreate the app with step 3 and refresh the menu. A visible test option only confirms the local configuration check passed.
- **Payment link fails to open.** Check that the ID and secret belong to the same test account, Payment Links are available and Docker has internet access. Use the existing order’s link action after checking its status. If Razorpay already shows a payment, reconcile it before considering another checkout.
- **Razorpay shows success but the kitchen has no order.** Check the provider’s captured amount, return to the original student tab and use **Check payment status**. If the 30-minute window expired before verification, a late capture enters the refund path.
- **Refund pending with a refund ID.** Use **Check payment** in puukie. If the request timed out without an ID, inspect the provider’s refund history against the original payment before retrying. A failed or partial refund shows `REVIEW` and needs staff investigation.
- **The SQL query returns no row.** Check the port, database, order number and Docker setup logs. The test-only query excludes COD. A new installation can have different IDs.

When finished, you can keep Test Mode enabled for practice. To return to COD only, finish pending test payments and refunds first, set `RAZORPAY_MODE=off` in the root `.env` and repeat step 3. The database volume retains the history.

### Local webhooks with Docker and ngrok

A webhook lets Razorpay tell your running app that something changed. After you submit a refund once, the provider can report the final result while you are away. **The admin still decides whether to issue the refund.** The two status buttons remain recovery tools.

**Check the domain first.** Razorpay [blocks `ngrok.io`, localhost and several other domains](https://razorpay.com/docs/webhooks/validate-test/). ngrok now supplies an [assigned dev domain](https://ngrok.com/docs/universal-gateway/domains) such as `your-assigned-name.ngrok-free.dev`. Use the public HTTPS address shown for your account only if the Razorpay Test dashboard accepts it. Acceptance and delivery are separate checks. If the domain is refused, follow the [supported localhost alternative](#if-razorpay-rejects-the-domain) below.

```mermaid
sequenceDiagram
    participant R as Razorpay Test Mode
    participant T as ngrok HTTPS
    participant P as Nginx webhook proxy
    participant A as Express
    participant DB as PostgreSQL
    participant UI as Student or admin
    R->>T: Signed POST for payment or refund
    T->>P: Forward through the tunnel
    P->>A: Only POST /api/payments/razorpay/webhook
    A->>A: Verify signature against the raw bytes
    A->>DB: Match the local reference or payment ID
    A->>R: Read latest link or refund using test keys
    A->>DB: Save verified state
    A-->>P: HTTP 200
    P-->>T: HTTP 200
    T-->>R: HTTP 200
    UI->>A: Read current orders on a timer
    A-->>UI: Show saved payment status
```

The browser can be closed during delivery. Keep Docker, the tunnel and your internet connection running. The local web app stays at [localhost:8080](http://localhost:8080). The [optional Compose file](../compose.webhook.yaml) adds a small [Nginx reverse proxy](../scripts/webhook.nginx.conf) that forwards one POST route to `app:5001`. Inside Compose, `webhook` and `app` are service names. Each container has its own `localhost`. Forwarding port 8080 on the Mac directly would expose the whole demo website, including staff logins.

#### 1. Prepare two accounts and four separate credentials

1. Complete steps 1–4 of [Configure a test checkout](#configure-a-test-checkout). Use only a practice database, dummy customer details and a Razorpay **Test Mode** account. Check that the menu API shows `"onlinePaymentMode":"test"`.
2. Sign in to [ngrok](https://dashboard.ngrok.com/), complete account verification and open [Your Authtoken](https://dashboard.ngrok.com/get-started/your-authtoken). Copy the token privately. Docker runs the agent so you can skip the native installation. [ngrok Docker guide](https://ngrok.com/docs/using-ngrok-with/docker)
3. In Terminal, run `cd ~/Documents/Projects/puukie` and `nano .env`. Check the lines below. Keep the existing database and JWT settings. Replace placeholders and avoid duplicate lines. Generate the webhook secret once using `openssl rand -hex 32` if you haven't already saved one. Save with **Control+O**, **Enter**, **Control+X**.

```dotenv
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_REPLACE_WITH_YOUR_FULL_TEST_KEY_ID
RAZORPAY_KEY_SECRET=REPLACE_WITH_THE_PAIRED_TEST_SECRET
RAZORPAY_WEBHOOK_SECRET=REPLACE_WITH_YOUR_RANDOM_SECRET
NGROK_AUTHTOKEN=REPLACE_WITH_YOUR_NGROK_AGENT_TOKEN
```

The API uses the Razorpay key pair for outbound requests. Razorpay and the API share the webhook secret to authenticate incoming events. Only the ngrok container needs the ngrok token. Keep secrets out of URLs, terminal history, screenshots and source control. Avoid printing `docker compose config` without `--quiet` because it expands environment variables.

#### 2. Start the local proxy and prove its boundaries

From the project root, run these commands with Docker Desktop running. The first command checks the configuration. The second starts the local services, including the pgAdmin connection, and leaves the public tunnel off.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml -f compose.webhook.yaml --profile tunnel config --quiet
docker compose -f compose.yaml -f compose.pgadmin.yaml -f compose.webhook.yaml up --build -d --wait webhook
curl -fsS http://localhost:8080/api/ready
curl -i http://127.0.0.1:18081/api/ready
curl -i -H 'Content-Type: application/json' --data '{}' http://127.0.0.1:18081/api/payments/razorpay/webhook
```

Expect **200** with `ready` on the app, **404** for the same route on the proxy and **400** with `Invalid payment notification.` for the unsigned POST. This last rejection is intentional. It proves Express received the request and refused it without a valid signature. It does not prove your secrets match. A browser address-bar visit uses GET and should return **405** at the webhook path. If port 18081 is occupied, set `PUUKIE_WEBHOOK_PORT` in the root file, repeat the startup command and adjust the local probes.

#### 3. Open the tunnel in the foreground

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml -f compose.webhook.yaml run --rm --no-deps ngrok
```

Leave this terminal open. Look for a line containing `started tunnel` and `url=https://...`, or check [ngrok Endpoints](https://dashboard.ngrok.com/endpoints). The destination should be `http://webhook:8080`. The agent runs with inspection disabled. Keep test traffic free of personal data. Copy only the HTTPS origin, then append the route exactly once.

```text
https://YOUR-ASSIGNED-HOST/api/payments/razorpay/webhook
```

Do not include a port, a query token, a trailing slash or the local address. To test routing in another terminal, substitute your actual HTTPS origin below. Expect 404 then 400, as above.

```bash
PUBLIC_URL='https://YOUR-ASSIGNED-HOST'
curl -i "$PUBLIC_URL/api/ready"
curl -i -H 'Content-Type: application/json' --data '{}' "$PUBLIC_URL/api/payments/razorpay/webhook"
```

#### 4. Register one Razorpay Test Mode webhook

1. In the [Razorpay Dashboard](https://dashboard.razorpay.com/) select the account that issued the test keys. Check **Test Mode** again.
2. Choose **Account & Settings → Website and app settings → Webhooks → Add New Webhook**. Edit the existing practice webhook if you already created one.
3. Paste the complete HTTPS URL. For **Secret**, paste the exact value of `RAZORPAY_WEBHOOK_SECRET` without the variable name, surrounding quotes or spaces. Supply an alert email you monitor.
4. Enable the six events below, choose **Create Webhook** and complete the dashboard verification. Confirm the endpoint is enabled. [Razorpay setup](https://razorpay.com/docs/webhooks/setup-edit-payments/)

| Event | What puukie checks and saves |
| --- | --- |
| `payment_link.paid` | Find the local reference and verify the full INR capture. Mark the payment `PAID` and release a timely order to the kitchen |
| `payment_link.expired`, `payment_link.cancelled` | Recheck the link. Close a still-unpaid order if the link is closed |
| `refund.created` | Read the refund from Razorpay. It may already have finished |
| `refund.processed` | A verified full refund becomes `REFUNDED` |
| `refund.failed` | Flag a failed refund for staff action as `REVIEW` |

puukie uses standard Payment Links. Selecting only `payment.captured` or `order.paid` will leave these orders waiting. The [Express route](../server/src/index.js) keeps the raw JSON bytes. The [payment service](../server/src/services/payments.js) checks `X-Razorpay-Signature`, then fetches the latest provider state. This handles repeated notifications and many out-of-order deliveries. [Payment Link events](https://razorpay.com/docs/webhooks/payment-links/) · [Refund events](https://razorpay.com/docs/webhooks/refunds/)

#### 5. Prove automatic capture and refund in pgAdmin

In another terminal at the project root, watch the proxy. It logs response codes without printing payment bodies or signatures.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml -f compose.webhook.yaml logs -f --tail=15 webhook
```

1. Create a **new** ₹165 test order as in [step 5](#5-create-one-online-order-as-the-student). Save its numeric order ID. Click **Get payment link**, open the hosted link and complete the simulated payment in [step 6](#6-simulate-payment-and-confirm-capture). Skip the manual status checks throughout this exercise.
2. Watch for `webhook 200 upstream=200`. Open the original tracker tab. It reads the order about every ten seconds while payment is pending. The kitchen reads its queue about every twelve seconds. Expect **Paid** on the tracker and a new pending kitchen order after the API confirms capture.
3. In pgAdmin, execute the [step 4 query](#4-connect-pgadmin-before-placing-the-order) with the same order number. Press **F5** after each transition. Look for `PENDING / PAID`, `16500` paise and the matching `pay_…`. A 200 can also acknowledge an unrelated event, so check the record itself.
4. In the staff window, use the [kitchen and admin logins from step 7](#7-cancel-in-the-kitchen-and-refund-as-admin). Cancel the paid order before pickup. Expect `CANCELLED / REFUND_PENDING` and initially no refund ID. As admin, choose **Refund order** once and confirm. No status check is required.
5. Compare the `rfnd_…` value with **Transactions → Refunds** in Razorpay. A pending refund normally remains visible in the filtered admin list until processed. The admin order list reads PostgreSQL through the API about every twelve seconds. Clear the refunds-only filter if the row disappears. The student tracker continues reading while a cancelled order awaits a refund.
6. Verify `CANCELLED / REFUNDED` with the original ₹165, `pay_…` and `rfnd_…`. A quick refund can finish in the original API response. Confirm a corresponding successful notification in the proxy logs to prove delivery. The read intervals start after requests complete and browsers can slow background tabs. There is no guaranteed ten-second gateway deadline.

#### If Razorpay rejects the domain

Razorpay recommends [zrok for local webhook testing](https://razorpay.com/docs/webhooks/validate-test/). Stop ngrok with **Control+C**. Keep the same Docker proxy. Follow the [zrok installation and account setup](https://netfoundry.io/docs/zrok/getting-started/) on your Mac, then run the [public share command](https://netfoundry.io/docs/zrok/get-started/create-share/) against the proxy port.

```bash
zrok2 share public 18081
```

Repeat the HTTPS probes and dashboard setup with that share’s accepted URL. Keep the same webhook path. Another option is a public test deployment with its own database. A webhook sent to staging updates staging orders only.

#### Troubleshoot and close the tunnel

| Observation | What to check |
| --- | --- |
| No incoming POST | Check the exact public hostname, Test Mode, enabled events, link created by this app and whether the foreground tunnel is still connected |
| 404 or 405 on a provider request | Check the exact route and method. Send a POST to the webhook path |
| 400 from a real delivery | Compare the webhook secret, preserve the exact body and signature header, then repeat step 2 after changing the root file. Older retries can still use the earlier secret |
| 502 or timeout | Check app readiness, Docker network and the API’s outbound connection to Razorpay. Look at the proxy’s upstream code and app logs. Reconcile the existing order before retrying a charge |
| 200 but row unchanged | Check reference, account, database, method, specific event, amount, capture and IDs. Unknown references are acknowledged and ignored |
| Still pending after cancellation | An empty refund ID can mean the admin has yet to submit the refund. After an ambiguous timeout check the provider history before resubmitting. Use **Check payment** to recover an already recorded refund if delivery failed |

Razorpay expects a 2xx acknowledgement within five seconds and retries failed deliveries for up to 24 hours. Persistent failure can disable a webhook. Fix the cause and re-enable it. The current handler calls Razorpay synchronously, so a slow provider can cause a retry even if PostgreSQL eventually commits. At higher volume, verify the signature, durably record each event ID, then acknowledge and let a worker reconcile it. [Razorpay delivery practices](https://razorpay.com/docs/webhooks/best-practices/)

Finish outstanding test transactions. Disable the practice webhook **in Test Mode** before stopping the tunnel. Press **Control+C** in the foreground tunnel and log terminals. Stop just the proxy with the command below. The app, pgAdmin connection and database volume remain available.

```bash
docker compose -f compose.yaml -f compose.pgadmin.yaml -f compose.webhook.yaml stop webhook
```

When you resume, check the active origin and re-enable the matching webhook. The ngrok profile is opt-in. Keep the public tunnel out of everyday development, CI and production. For staging, use the deployed HTTPS origin and its environment-specific secret.

### Staging webhooks

For a deployed test environment, register `https://YOUR-STAGING-HOST/api/payments/razorpay/webhook` in Razorpay Test Mode with staging’s own webhook secret and the same six events. Preserve the signed body and header through the load balancer. Place the test order on that staging site and check its own database. For release checks, see [Jenkins](jenkins.md) or [GitHub Actions](ci-cd.md).

### Before live rollout

For a live rollout, first repeat success, failure, timeout, replay and refund cases in staging with real test credentials. Verify provider activation, enabled methods, settlement details and support ownership. Configure a separate production database, live webhook, secret and `rzp_live_` credentials with `RAZORPAY_MODE=live`. Keep test orders isolated. Switching the mode of a running database prevents reconciliation for orders from the other mode. A key prefix only identifies the requested environment. Confirm connectivity with a real test checkout.

## Follow the code and API

- [Checkout screen](../client/src/pages/RestaurantMenu.jsx) and [payment controls](../client/src/components/Payment.jsx) show the selected method, amount and recovery actions.
- [Food order service](../server/src/services/food-orders.js) writes the price snapshot, food lines and payment together. The [data model](../server/prisma/schema.prisma) enforces one payment per order. [Migration](../server/prisma/migrations/20261219000000_food_payments/migration.sql)
- [Gateway service](../server/src/services/payments.js) uses server-side HTTPS to find or create a link. The API verifies the original webhook signature with the webhook secret, checks the reference, link ID, INR amount and captured payment, and re-reads provider state. A success screen alone has no authority to release the order. [Fetch by reference](https://razorpay.com/docs/api/payments/payment-links/fetch-all-standard/) · [Read a link](https://razorpay.com/docs/api/payments/payment-links/fetch-id-standard/)
- [Booking cleanup](../server/src/services/pending-bookings.js) closes unpaid online orders after 30 minutes. A late capture, an archived restaurant at capture or an unaccepted paid order older than three hours creates a refund obligation. Online records and collected COD receipts are protected from ordinary admin deletion. [Booking rules](architecture.md#booking-expiration)

In Postman, use the [order example](api.md#order-example) with `paymentMethod` set to `ONLINE` and a new UUID. Save `id` as `orderId` and `bookingToken` as `orderBookingToken`. Send `POST /api/orders/:id/checkout` with the private token in `X-Booking-Token`. Open the returned link, then send `POST /api/orders/:id/payment/sync` and read `GET /api/orders/:id` with the same header. The admin endpoints require an admin bearer token. Keep the provider webhook out of routine manual requests because it requires the exact signed body.

## Practice without a merchant account

Run from the project root with Docker running and Node dependencies installed. The script creates a disposable PostgreSQL container on a random loopback port, applies migrations, seeds practice users, runs API tests with simulated gateway responses and stops the test container. It uses its own database. [Test script](../scripts/test-payments.sh) · [Assertions](../server/test/payments.test.js)

```bash
npm ci
bash scripts/test-payments.sh
```

Expect three passing test groups. These exercise server behavior against PostgreSQL. A provider sandbox checkout is the next independent test for key permissions, the actual payment page and webhook delivery.

## When a payment goes wrong

| Hypothetical incident | First response | Upgrade to prevent recurrence |
| --- | --- | --- |
| Hostel Wi-Fi drops after the student submits | Retry with the same request token and identical bag. A replay returns the existing order. If the tab lost the token, have support check the order before creating another | Persist a recoverable attempt across tab crashes with a short expiry |
| Link creation times out | Use the existing order’s link action. The gateway lookup uses the stored reference. Compare the reference in the admin API with the provider if it persists | Add retry scheduling with increasing delays and random jitter |
| Student sees a debit but kitchen sees nothing | Check payment status and compare provider capture, amount and reference. Never ask for a second payment while investigating. If the order expired, handle the refund | Alert on old pending payments and run a periodic reconciliation worker |
| Gateway sends duplicates or delivers out of order | Look up the current order and receipt. A stored payment ID and guarded transition prevent releasing it twice. A conflicting simultaneous update can return 409, then recheck | Persist a deduplicated webhook inbox and process it asynchronously |
| Refund request times out | Compare the gateway payment and refund history before retrying. The app reuses its refund key and checks any stored refund ID. Escalate partial or failed refunds for manual review | Add an immutable audit trail, provider settlement imports and a daily mismatch report |
| Rider reports missing cash | Compare the receipt amount, staff ID, time and handoff record. Escalate the difference to operations | Add shift settlement, counted deposits and supervisor sign-off |

Continue with [system design](system-design.md), [AWS operations](aws-deployment.md) and [CI/CD](ci-cd.md).

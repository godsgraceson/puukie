import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { once } from "node:events";
import app from "../src/index.js";
import { prisma } from "../src/prisma.js";
import { deleteExpiredPendingBookings } from "../src/services/pending-bookings.js";

const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.pathname, "/puukie_test");
const http = globalThis.fetch;
let server, base, kitchen, rider, admin, bag;
const links = new Map();
let refund;
let refundCount = 0;

async function request(path, { method = "GET", body, token, booking, headers = {}, expected = 200 } = {}) {
  const response = await http(base + path, {
    method, headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
      ...(booking && { "X-Booking-Token": booking }), ...headers
    }, body: body && JSON.stringify(body)
  });
  const result = await response.text();
  assert.equal(response.status, expected, method + " " + path);
  return result === "OK" ? result : JSON.parse(result);
}

before(async () => {
  Object.assign(process.env, {
    RAZORPAY_MODE: "test", RAZORPAY_KEY_ID: "rzp_test_local",
    RAZORPAY_KEY_SECRET: "local", RAZORPAY_WEBHOOK_SECRET: "local-hook"
  });
  // Only the provider is simulated. HTTP, role checks, transactions and SQL are real.
  globalThis.fetch = async (url, options) => {
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://api.razorpay.com");
    if (pathname === "/v1/payment_links" && options.method === "GET") {
      const matches = [...links.values()].filter(link => link.reference_id === searchParams.get("reference_id"));
      return Response.json({ payment_links: matches });
    }
    if (pathname === "/v1/payment_links" && options.method === "POST") {
      const body = JSON.parse(options.body);
      const link = { ...body, status: "created", id: "plink_" + links.size, short_url: "https://rzp.io/i/demo" };
      links.set(link.id, link);
      return Response.json(link);
    }
    if (pathname.startsWith("/v1/payment_links/")) return Response.json(links.get(pathname.split("/").pop()));
    if (pathname.endsWith("/refund")) {
      refundCount++;
      assert.equal(options.headers["X-Refund-Idempotency"], links.get("plink_0").reference_id);
      refund = { id: "rfnd_1", status: "pending", payment_id: "pay_0", currency: "INR", amount: 16500 };
      return Response.json(refund);
    }
    if (pathname === "/v1/refunds/rfnd_1") return Response.json(refund);
    throw new Error("Unexpected provider request");
  };
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port + "/api";
  const login = async role => (await request("/login", {
    method: "POST", body: { email: role + "@puukie.local", password: "password123" }
  })).token;
  kitchen = await login("kitchen");
  rider = await login("rider");
  admin = await login("admin");
  const restaurant = (await request("/restaurants")).find(r => r.name === "puukie Test Kitchen");
  const { menu } = await request("/restaurants/" + restaurant.id + "/menu");
  const dish = menu.find(item => item.name === "Masala Dosa");
  bag = {
    restaurantId: restaurant.id, studentName: "Demo Student", studentPhone: "9000000004",
    deliveryLocation: "University Library", items: [{ menuItemId: dish.id, quantity: 2 }]
  };
});

after(async () => {
  globalThis.fetch = http;
  server?.close();
  await prisma.$disconnect();
});

const post = (path, body, options) => request(path, { method: "POST", body, ...options });
const kitchenStep = (id, status, expected = 200) => request(`/restaurant/orders/${id}/status`, {
  method: "PATCH", token: kitchen, body: { status }, expected
});
const create = (paymentMethod) => post("/orders", { ...bag, paymentMethod, requestToken: randomUUID() }, { expected: 201 });

test("COD requires confirmation at handoff and retains a single cash receipt", async () => {
  const order = await create();
  assert.equal(order.payment.status, "DUE");
  assert.equal(order.total, 165);
  for (const stage of ["ACCEPTED", "PREPARING", "READY"]) await kitchenStep(order.id, stage);
  const path = "/rider/deliveries/" + order.id;
  await post(path + "/claim", {}, { token: rider });
  const step = (status, cashCollected, expected = 200) => request(path + "/status", {
    method: "PATCH", body: { status, cashCollected }, token: rider, expected
  });
  await step("OUT_FOR_DELIVERY");
  await step("DELIVERED", false, 409);
  const result = await step("DELIVERED", true);
  assert.equal(result.payment.status, "PAID");
  assert.equal((await step("DELIVERED", true)).payment.paidAt, result.payment.paidAt);
  await request("/admin/orders/" + order.id, { method: "DELETE", token: admin, expected: 409 });
});

test("online checkout verifies capture, rejects tampering and reconciles one full refund", async () => {
  const order = await create("ONLINE");
  assert.equal(order.status, "AWAITING_PAYMENT");
  const path = "/orders/" + order.id;
  const booking = order.bookingToken;
  const list = await request("/restaurant/" + bag.restaurantId + "/orders", { token: kitchen });
  assert(!list.some(row => row.id === order.id));
  await kitchenStep(order.id, "ACCEPTED", 409);
  await post("/orders", { ...bag, requestToken: booking }, { expected: 409 });
  await post(path + "/checkout", {}, { expected: 404 });
  await post(path + "/checkout", {}, { booking });
  await post(path + "/checkout", {}, { booking });
  assert.equal(links.size, 1);
  const link = links.get("plink_0");
  assert.equal(link.amount, 16500);
  const body = { event: "payment_link.paid", payload: { payment_link: { entity: { ...link } } } };
  const webhook = "/payments/razorpay/webhook";
  await post(webhook, body, { headers: { "X-Razorpay-Signature": "0".repeat(64) }, expected: 400 });
  const signature = createHmac("sha256", "local-hook").update(JSON.stringify(body)).digest("hex");
  const signed = { headers: { "X-Razorpay-Signature": signature } };
  link.status = "paid";
  link.amount_paid = 16500;
  link.payments = [{ status: "captured", amount: 100, payment_id: "pay_0" }];
  await post(path + "/payment/sync", {}, { booking, expected: 502 });
  link.payments[0].amount = 16500;
  await post(webhook, body, signed);
  assert.equal((await request(path, { booking })).payment.status, "PAID");
  await kitchenStep(order.id, "ACCEPTED");
  await post(webhook, body, signed);
  assert.equal((await request(path, { booking })).status, "ACCEPTED");
  await kitchenStep(order.id, "CANCELLED");
  const refundPath = "/admin" + path + "/refund";
  await post(refundPath, {}, { token: rider, expected: 403 });
  assert.equal((await post(refundPath, {}, { token: admin })).status, "REFUND_PENDING");
  const deliverRefund = async event => {
    const message = { event, payload: { refund: { entity: { ...refund } } } };
    const signature = createHmac("sha256", "local-hook").update(JSON.stringify(message)).digest("hex");
    await post(webhook, message, { headers: { "X-Razorpay-Signature": signature } });
  };
  await deliverRefund("refund.created");
  assert.equal((await request(path, { booking })).payment.status, "REFUND_PENDING");
  refund.status = "processed";
  await deliverRefund("refund.processed");
  await deliverRefund("refund.processed");
  // An ordinary tracker read must see the refund before any manual sync.
  assert.equal((await request(path, { booking })).payment.status, "REFUNDED");
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } })).refundId, refund.id);
  assert.equal((await post(refundPath, {}, { token: admin })).status, "REFUNDED");
  await post(webhook, body, signed);
  assert.equal((await request(path, { booking })).payment.status, "REFUNDED");
  assert.equal(refundCount, 1);
});

test("late capture stays cancelled, unpaid COD expires and missing config fails closed", async () => {
  const order = await create("ONLINE");
  const guest = { booking: order.bookingToken };
  const path = "/orders/" + order.id;
  await post(path + "/checkout", {}, guest);
  const link = [...links.values()].at(-1);
  const cash = await create("COD");
  await prisma.foodOrder.updateMany({
    where: { id: { in: [order.id, cash.id] } }, data: { createdAt: new Date(Date.now() - 4 * 3600000) }
  });
  await deleteExpiredPendingBookings();
  await request("/orders/" + cash.id, { booking: cash.bookingToken, expected: 404 });
  assert.equal((await request(path, guest)).payment.status, "EXPIRED");
  Object.assign(link, {
    status: "paid", amount_paid: 16500, payments: [{ amount: 16500, status: "captured", payment_id: "pay_1" }]
  });
  assert.equal((await post(path + "/payment/sync", {}, guest)).status, "REFUND_PENDING");
  assert.equal((await request(path, guest)).status, "CANCELLED");
  const paid = await create("ONLINE");
  const paidPath = "/orders/" + paid.id;
  const paidGuest = { booking: paid.bookingToken };
  await post(paidPath + "/checkout", {}, paidGuest);
  const other = [...links.values()].at(-1);
  Object.assign(other, {
    status: "paid", amount_paid: 16500, payments: [{ amount: 16500, status: "captured", payment_id: "pay_2" }]
  });
  await post(paidPath + "/payment/sync", {}, paidGuest);
  await prisma.foodOrder.update({ where: { id: paid.id }, data: { createdAt: new Date(Date.now() - 4 * 3600000) } });
  await deleteExpiredPendingBookings();
  const pending = await request("/admin/orders?refunds=1", { token: admin });
  assert.equal(pending.length, 2);
  assert(pending.every(row => row.status === "CANCELLED" && row.payment.status === "REFUND_PENDING"));
  process.env.RAZORPAY_MODE = "off";
  await post("/orders", { ...bag, paymentMethod: "ONLINE" }, { expected: 503 });
});

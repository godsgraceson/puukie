import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

// This client can only address the app service on the private Compose network.
const root = "http://app:5001/api";
const guest = { studentName: "Load Test", studentPhone: "9000000004" };
let restaurants, kitchen, dish;
const orders = [], rides = [];
let samples = [];

async function request(route, path, valid, { body, token } = {}) {
  const options = {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: body ? { "Content-Type": "application/json" } : token ? { "X-Booking-Token": token } : {},
    body: body && JSON.stringify(body)
  };
  const start = performance.now();
  let status = 0, ok = false;
  try {
    const response = await fetch(root + path, options);
    status = response.status;
    const data = await response.json();
    ok = Boolean(valid(data, status));
    if (ok) return { data, status };
  } catch {
    // Count transport errors, unreadable JSON and invalid response shapes as failures.
  } finally {
    samples.push([route, status, ok, Math.round((performance.now() - start) * 1000)]);
  }
}

async function discover() {
  const catalog = await request("catalog", "/restaurants", (r, s) => s === 200 && r.length > 1);
  restaurants = catalog?.data;
  kitchen = restaurants?.find(r => r.name === "puukie Test Kitchen" && r.acceptsOrders);
  assert(kitchen, "Missing test kitchen");
  const menu = await request("menu", "/restaurants/" + kitchen.id + "/menu",
    (r, s) => s === 200 && r.onlinePaymentMode === null && r.deliveryFee === 35);
  dish = menu?.data.menu.find(d => d.name === "Masala Dosa" && d.inStock && d.price === 65);
  assert(dish, "Check fixture and COD configuration");
}

async function book(fixture = false) {
  let matchedPairs = 0;
  for (let i = 0; i < (fixture ? 1 : 8); i++) {
    const body = { ...guest, restaurantId: kitchen.id, deliveryLocation: "Library", paymentMethod: "COD",
      items: [{ menuItemId: dish.id, quantity: 2 }], requestToken: randomUUID() };
    const submit = () => request("order", "/orders", (o, s) =>
      [200, 201].includes(s) && o.id > 0 && o.bookingToken === body.requestToken && o.status === "PENDING"
      && o.total === 165 && o.payment.method === "COD" && o.payment.status === "DUE", { body });
    const [a, b] = fixture ? [await submit()] : await Promise.all([submit(), submit()]);
    if (a && b && a.status !== b.status && a.data.id === b.data.id) matchedPairs++;
    if (a || b) orders.push((a || b).data);
  }
  for (let i = 0; i < (fixture ? 1 : 4); i++) {
    const body = { ...guest, pickupLocation: "Main Gate", destination: "Library", requestToken: randomUUID() };
    const ride = await request("ride", "/rides", (r, s) =>
      s === 201 && r.id > 0 && r.bookingToken === body.requestToken && r.status === "PENDING", { body });
    if (ride) rides.push(ride.data);
  }
  return matchedPairs;
}

async function browse(index, count, lanes) {
  assert(orders.length && rides.length, "Missing tracker fixtures");
  let next = 0;
  async function lane() {
    while (next < count) {
      const i = next++;
      const slot = Math.floor(i / 5) + index;
      const item = restaurants[slot % restaurants.length];
      const order = orders[slot % orders.length], ride = rides[slot % rides.length];
      switch ((i + index) % 5) {
        case 0:
          await request("catalog", "/restaurants", (r, s) => s === 200 && r.length === restaurants.length);
          break;
        case 1:
          await request("menu", "/restaurants/" + item.id + "/menu", (r, s) =>
            s === 200 && r.restaurant.id === item.id && r.menu.length === item._count.menuItems);
          break;
        case 2:
          await request("riders", "/available-riders", (r, s) => s === 200 && r[0].id > 0);
          break;
        case 3:
          await request("trackOrder", "/orders/" + order.id, (r, s) =>
            s === 200 && r.id === order.id && r.total === 165 && r.payment.status === "DUE",
            { token: order.bookingToken });
          break;
        case 4:
          await request("trackRide", "/rides/" + ride.id, (r, s) =>
            s === 200 && r.id === ride.id && r.status === "PENDING", { token: ride.bookingToken });
      }
    }
  }
  await Promise.all(Array.from({ length: lanes }, lane));
}

// Keep sockets and private tracker tokens in this process across the phases.
for await (const line of createInterface({ input: process.stdin })) {
  const { phase, index, count, lanes } = JSON.parse(line);
  samples = [];
  const start = performance.timeOrigin + performance.now();
  let matchedPairs;
  if (phase === "discover") await discover();
  else if (phase === "fixture") await book(true);
  else if (phase === "book") matchedPairs = await book();
  else await browse(index, count, lanes);
  const end = performance.timeOrigin + performance.now();
  console.log(JSON.stringify({ start, end, matchedPairs, samples }));
}

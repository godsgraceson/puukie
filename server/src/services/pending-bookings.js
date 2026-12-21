import { prisma } from "../prisma.js";
import { checkoutLifetimeMs } from "./payments.js";

const pendingLifetimeMs = 3 * 60 * 60 * 1000;
export const pendingSweepIntervalMs = 60_000;

export function expiredPendingBookings(now = Date.now()) {
  return {
    status: "PENDING",
    assignedRiderId: null,
    createdAt: { lt: new Date(now - pendingLifetimeMs) }
  };
}

export async function deleteExpiredPendingBookings() {
  const where = expiredPendingBookings();
  return prisma.$transaction(async (tx) => {
    const orders = await tx.foodOrder.deleteMany({
      where: { ...where, OR: [{ payment: null }, { payment: { is: { method: "COD", status: "DUE" } } }] }
    });
    // Keep online orders for reconciliation, even if the gateway is late.
    const expired = await tx.foodOrder.updateManyAndReturn({
      where: { status: "AWAITING_PAYMENT", createdAt: { lte: new Date(Date.now() - checkoutLifetimeMs) } },
      data: { status: "CANCELLED" }, select: { id: true }
    });
    const stalePaid = await tx.foodOrder.updateManyAndReturn({
      where: { ...where, payment: { is: { method: "ONLINE", status: "PAID" } } },
      data: { status: "CANCELLED" }, select: { id: true }
    });
    if (expired.length) await tx.payment.updateMany({
      where: { orderId: { in: expired.map((order) => order.id) }, status: "PENDING" }, data: { status: "EXPIRED" }
    });
    if (stalePaid.length) await tx.payment.updateMany({
      where: { orderId: { in: stalePaid.map((order) => order.id) }, status: "PAID" }, data: { status: "REFUND_PENDING" }
    });
    const rides = await tx.rideRequest.deleteMany({ where });
    return { orders: orders.count, rides: rides.count };
  });
}

let nextSweepAt = 0;
let sweepInFlight;

export async function sweepExpiredPendingBookings() {
  if (sweepInFlight) return sweepInFlight;
  const now = Date.now();
  if (now < nextSweepAt) return;
  nextSweepAt = now + pendingSweepIntervalMs;
  sweepInFlight = deleteExpiredPendingBookings()
    .catch((error) => console.error("Pending booking cleanup failed", { name: error.name, code: error.code }))
    .finally(() => { sweepInFlight = undefined; });
  return sweepInFlight;
}

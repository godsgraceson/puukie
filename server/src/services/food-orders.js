import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";

import { FoodOrderError } from "./food-order-error.js";
import { gatewayMode, paymentSummary } from "./payments.js";
export { FoodOrderError };

const activeDeliveryStatuses = ["READY", "OUT_FOR_DELIVERY"];
export const FOOD_DELIVERY_FEE = 35;

export const availableRider = {
  approvalStatus: "APPROVED",
  availability: true,
  rides: { none: { status: "ACCEPTED" } },
  deliveries: { none: { status: { in: activeDeliveryStatuses } } }
};

export const privateOrderFields = { accessHash: true, requestFingerprint: true };

export const guestOrderSelect = {
  payment: paymentSummary,
  id: true, status: true, createdAt: true, deliveryLocation: true, deliveryFee: true,
  restaurant: { select: { id: true, name: true } },
  assignedRider: { select: { user: { select: { name: true } } } },
  items: { select: { quantity: true, price: true, itemName: true, menuItem: { select: { name: true } } } }
};

const deliverySelect = {
  id: true, status: true, createdAt: true,
  restaurant: { select: { id: true, name: true } },
  items: { select: { quantity: true } }
};

const assignedSelect = {
  payment: paymentSummary,
  ...deliverySelect, deliveryLocation: true, deliveryFee: true, studentName: true, studentPhone: true, instructions: true,
  items: guestOrderSelect.items
};

function itemsInPaise(items) {
  return items.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0);
}

export function orderTotals(order) {
  const subtotalPaise = itemsInPaise(order.items);
  return {
    ...order,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: subtotalPaise / 100,
    total: (subtotalPaise + order.deliveryFee * 100) / 100
  };
}

export async function placeFoodOrder({ requestToken = randomUUID(), paymentMethod = "COD", items, ...details }) {
  const accessHash = createHash("sha256").update(requestToken).digest("hex");
  const normalizedDetails = { ...details, instructions: details.instructions || null };
  const sortedItems = [...items].sort((first, second) => first.menuItemId - second.menuItemId);
  // Preserve fingerprints from clients that predate payment selection.
  const fingerprint = [normalizedDetails, sortedItems];
  const online = paymentMethod === "ONLINE";
  if (online) fingerprint.push(paymentMethod);
  const requestFingerprint = createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex");
  const findExisting = () => prisma.foodOrder.findUnique({
    where: { accessHash },
    select: { ...guestOrderSelect, requestFingerprint: true }
  });
  const replay = (existing) => {
    const { requestFingerprint: storedFingerprint, ...order } = existing;
    if (storedFingerprint && storedFingerprint !== requestFingerprint) {
      throw new FoodOrderError(409, "This request token belongs to a different order. Use a new token for the changed order.");
    }
    return { status: 200, order: { ...orderTotals(order), bookingToken: requestToken } };
  };
  const existing = await findExisting();
  if (existing) return replay(existing);
  const mode = online ? gatewayMode() : null;
  if (online && !mode) throw new FoodOrderError(503, "Online checkout is unavailable. Choose cash on delivery.");

  try {
    const order = await prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.findUnique({
        where: { id: details.restaurantId }, select: { ownerId: true, archived: true }
      });
      if (!restaurant || restaurant.archived || restaurant.ownerId === null) {
        throw new FoodOrderError(409, "This restaurant is currently available for menu browsing only.");
      }
      const menu = await tx.menuItem.findMany({
        where: {
          id: { in: items.map((item) => item.menuItemId) },
          restaurantId: details.restaurantId, inStock: true, price: { not: null }
        },
        select: { id: true, name: true, price: true }
      });
      if (menu.length !== items.length) {
        throw new FoodOrderError(409, "An item is unavailable. Refresh the menu and update your bag.");
      }
      const dishes = new Map(menu.map((item) => [item.id, item]));
      const lines = items.map((item) => {
        const dish = dishes.get(item.menuItemId);
        return { ...item, price: dish.price, itemName: dish.name };
      });
      const amountPaise = itemsInPaise(lines) + FOOD_DELIVERY_FEE * 100;
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new FoodOrderError(400, "Invalid order total.");
      return tx.foodOrder.create({
        data: {
          ...normalizedDetails, accessHash, requestFingerprint, deliveryFee: FOOD_DELIVERY_FEE,
          status: online ? "AWAITING_PAYMENT" : "PENDING",
          payment: { create: {
            method: paymentMethod, amountPaise, gatewayMode: mode, status: online ? "PENDING" : "DUE"
          } },
          items: { create: lines }
        },
        select: guestOrderSelect
      });
    }, { isolationLevel: "Serializable" });
    return { status: 201, order: { ...orderTotals(order), bookingToken: requestToken } };
  } catch (error) {
    if (["P2002", "P2034"].includes(error.code)) {
      const existing = await findExisting();
      if (existing) return replay(existing);
    }
    throw error;
  }
}

const kitchenTransitions = {
  PENDING: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["CANCELLED"]
};

export async function changeKitchenStatus(id, nextStatus, actor, cashCollected) {
  const order = await prisma.foodOrder.findUnique({
    where: { id },
    omit: privateOrderFields,
    include: { restaurant: { select: { ownerId: true } }, payment: paymentSummary }
  });
  if (!order) throw new FoodOrderError(404, "Order not found.");
  if (actor.role !== "ADMIN" && order.restaurant.ownerId !== actor.id) {
    throw new FoodOrderError(403, "You do not manage this restaurant.");
  }
  const { restaurant, ...current } = order;
  if (current.status === nextStatus) return current;
  const isAdminHandoff = actor.role === "ADMIN" && current.status === "OUT_FOR_DELIVERY" && nextStatus === "DELIVERED";
  if (isAdminHandoff) return completeDelivery({ id }, actor.id, cashCollected);
  if (!kitchenTransitions[current.status]?.includes(nextStatus)) {
    throw new FoodOrderError(409, "This status change is unavailable. Refresh the order to see its current stage.");
  }
  const cancel = nextStatus === "CANCELLED";
  const payment = current.payment;
  const paymentFilter = payment ? { payment: { is: { status: payment.status } } } : {};
  const cancelPayment = cancel && ["DUE", "PAID"].includes(payment?.status);
  if (payment?.method === "ONLINE" && payment.status !== "PAID" && !cancel) {
    throw new FoodOrderError(409, "Check the payment before continuing.");
  }
  return prisma.foodOrder.update({
    where: { id, status: current.status, ...paymentFilter },
    data: {
      status: nextStatus, ...(cancel ? { assignedRiderId: null } : {}),
      ...(cancelPayment && { payment: { update: {
        status: payment.method === "COD" ? "CANCELLED" : "REFUND_PENDING"
      } } })
    },
    omit: privateOrderFields, include: { payment: paymentSummary }
  }).catch((error) => {
    if (error.code === "P2025") throw new FoodOrderError(409, "The order changed. Refresh and try again.");
    throw error;
  });
}

export async function listDeliveries(riderId) {
  const [rider, assigned] = await Promise.all([
    prisma.riderProfile.findFirst({ where: { id: riderId, ...availableRider }, select: { id: true } }),
    prisma.foodOrder.findMany({
      where: { assignedRiderId: riderId },
      select: assignedSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100
    })
  ]);
  const available = rider ? await prisma.foodOrder.findMany({
    where: { status: "READY", assignedRiderId: null },
    select: deliverySelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 100
  }) : [];
  return {
    available: available.map(({ items, ...delivery }) => ({
      ...delivery, itemCount: items.reduce((sum, item) => sum + item.quantity, 0)
    })),
    assigned: assigned.map((order) => {
      const { studentName, studentPhone, instructions, ...history } = orderTotals(order);
      if (order.status === "DELIVERED") return history;
      return { ...history, studentName, studentPhone, instructions };
    })
  };
}

export async function claimDelivery(id, riderId) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.foodOrder.findUnique({ where: { id }, select: { status: true, assignedRiderId: true } });
    if (!current) throw new FoodOrderError(404, "Order not found.");
    if (current.assignedRiderId === riderId && activeDeliveryStatuses.includes(current.status)) {
      return { id, status: current.status };
    }
    const rider = await tx.riderProfile.findFirst({ where: { id: riderId, ...availableRider }, select: { id: true } });
    if (!rider) throw new FoodOrderError(409, "Go online and finish your active job before claiming a delivery.");
    const { count } = await tx.foodOrder.updateMany({
      where: { id, status: "READY", assignedRiderId: null },
      data: { assignedRiderId: riderId }
    });
    if (!count) throw new FoodOrderError(409, "This order is no longer available to claim.");
    return { id, status: "READY" };
  }, { isolationLevel: "Serializable" });
}

async function completeDelivery(where, userId, cashCollected) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.foodOrder.findFirst({ where, select: { id: true, status: true, payment: paymentSummary } });
    if (!order) throw new FoodOrderError(404, "Assigned delivery not found.");
    if (order.status === "DELIVERED") return order;
    if (order.status !== "OUT_FOR_DELIVERY") throw new FoodOrderError(409, "Pick up the order first.");
    const cash = order.payment?.method === "COD";
    if (cash && !cashCollected) throw new FoodOrderError(409, "Confirm cash collection before completing this delivery.");
    if (!cash && order.payment && order.payment.status !== "PAID") throw new FoodOrderError(409, "Check the online payment.");
    return tx.foodOrder.update({
      where: { ...where, status: "OUT_FOR_DELIVERY" },
      data: {
        status: "DELIVERED",
        ...(cash && { payment: { update: { status: "PAID", paidAt: new Date(), collectedBy: userId } } })
      },
      select: { id: true, status: true, payment: paymentSummary }
    });
  }, { isolationLevel: "Serializable" });
}

export async function changeDeliveryStatus(id, riderId, status, userId, cashCollected) {
  const where = { id, assignedRiderId: riderId };
  if (status === "DELIVERED") return completeDelivery(where, userId, cashCollected);
  const { count } = await prisma.foodOrder.updateMany({ where: { ...where, status: "READY" }, data: { status } });
  if (count) return { id, status };
  const current = await prisma.foodOrder.findFirst({ where, select: { status: true } });
  if (!current) throw new FoodOrderError(404, "Assigned delivery not found.");
  if (current.status === status) return { id, status };
  throw new FoodOrderError(409, "The order must be picked up before it can be delivered.");
}

// Called inside the same transaction that revokes the rider's account or approval.
export async function releaseUncollectedDeliveries(tx, assignedRiderId) {
  const pickedUp = await tx.foodOrder.findFirst({
    where: { assignedRiderId, status: "OUT_FOR_DELIVERY" }, select: { id: true }
  });
  if (pickedUp) throw new FoodOrderError(409, "Resolve the rider’s picked-up delivery before removing access.");
  await tx.foodOrder.updateMany({
    where: { assignedRiderId, status: "READY" }, data: { assignedRiderId: null }
  });
}

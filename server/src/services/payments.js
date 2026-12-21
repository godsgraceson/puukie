import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "../prisma.js";
import { FoodOrderError } from "./food-order-error.js";

export const paymentSummary = { select: { method: true, status: true, paidAt: true, gatewayMode: true } };
export const checkoutLifetimeMs = 30 * 60_000;

export function gatewayMode() {
  const { RAZORPAY_MODE: mode, RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET } = process.env;
  if (!["test", "live"].includes(mode) || !id?.startsWith(`rzp_${mode}_`)) return null;
  return RAZORPAY_KEY_SECRET && RAZORPAY_WEBHOOK_SECRET ? mode : null;
}

function mismatch() {
  throw new FoodOrderError(502, "Payment details could not be verified. Contact support with your order number.");
}

async function razorpay(path, body, headers = {}) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  try {
    const response = await fetch("https://api.razorpay.com/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Basic " + auth, "Content-Type": "application/json", ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
      redirect: "error"
    });
    if (!response.ok) throw new Error("Gateway request failed");
    return await response.json();
  } catch {
    throw new FoodOrderError(502, "Payment service unavailable. Check this order again before retrying.");
  }
}

async function onlineOrder(orderId, accessHash) {
  const order = await prisma.foodOrder.findUnique({
    where: { id: orderId, accessHash },
    select: { id: true, status: true, createdAt: true, payment: true }
  });
  if (!order) throw new FoodOrderError(404, "Order not found.");
  if (order.payment?.method !== "ONLINE") throw new FoodOrderError(409, "This order has no online checkout.");
  if (!gatewayMode() || order.payment.gatewayMode !== gatewayMode()) {
    throw new FoodOrderError(503, "This payment environment is unavailable.");
  }
  return order;
}

// The same reference is used even when a previous create response was lost.
async function findLink(payment) {
  if (payment.linkId) return razorpay("payment_links/" + payment.linkId);
  const result = await razorpay("payment_links?reference_id=" + payment.reference);
  return result.payment_links?.find((link) => link.reference_id === payment.reference);
}

function verifyLink(link, payment) {
  if (!/^plink_[a-zA-Z0-9]+$/.test(link.id) || (payment.linkId && link.id !== payment.linkId) ||
      link.reference_id !== payment.reference || link.amount !== Number(payment.amountPaise) ||
      link.currency !== "INR") mismatch();
}

export async function checkoutLink(orderId, accessHash) {
  const order = await onlineOrder(orderId, accessHash);
  const { payment } = order;
  const expires = order.createdAt.getTime() + checkoutLifetimeMs;
  if (order.status !== "AWAITING_PAYMENT" || expires <= Date.now()) {
    throw new FoodOrderError(409, "Checkout has closed. Refresh your order.");
  }
  let link = await findLink(payment);
  if (!link) {
    link = await razorpay("payment_links", {
      amount: Number(payment.amountPaise), currency: "INR", accept_partial: false,
      reference_id: payment.reference, expire_by: Math.floor(expires / 1000),
      description: "puukie food order #" + orderId,
      notify: { sms: false, email: false }, reminder_enable: false
    });
  }
  verifyLink(link, payment);
  if (link.status !== "created") {
    await reconcilePayment(orderId, accessHash);
    throw new FoodOrderError(409, "This checkout has closed. Check the order status.");
  }
  if (!/^https:\/\/(?:[a-z0-9-]+\.)*(?:rzp\.io|razorpay\.com)\//i.test(link.short_url)) mismatch();
  await prisma.payment.update({
    where: { orderId, status: "PENDING", OR: [{ linkId: null }, { linkId: link.id }] },
    data: { linkId: link.id }
  });
  return { url: link.short_url };
}

async function recordCapture(payment, link, capture) {
  if (capture.amount !== Number(payment.amountPaise) || capture.status !== "captured" ||
      !/^pay_[a-zA-Z0-9]+$/.test(capture.payment_id) || link.amount_paid !== link.amount) mismatch();
  // Only the first confirmed capture can release food to the kitchen. A late
  // capture on an expired order creates a refund obligation instead.
  return prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { orderId: payment.orderId } });
    if (current.gatewayPaymentId) {
      if (current.gatewayPaymentId !== capture.payment_id) mismatch();
      return current.status;
    }
    const released = await tx.foodOrder.updateMany({
      where: { id: payment.orderId, status: "AWAITING_PAYMENT",
        createdAt: { gt: new Date(Date.now() - checkoutLifetimeMs) },
        restaurant: { archived: false } },
      data: { status: "PENDING" }
    });
    if (!released.count) {
      await tx.foodOrder.updateMany({
        where: { id: payment.orderId, status: "AWAITING_PAYMENT" }, data: { status: "CANCELLED" }
      });
    }
    const status = released.count ? "PAID" : "REFUND_PENDING";
    const applied = await tx.payment.updateMany({
      where: { orderId: payment.orderId, gatewayPaymentId: null },
      data: { linkId: link.id, gatewayPaymentId: capture.payment_id, status, paidAt: new Date() }
    });
    if (!applied.count) throw new FoodOrderError(409, "Payment changed. Check this order again.");
    return status;
  }, { isolationLevel: "Serializable" });
}

async function recordRefund(payment, refund) {
  if (!/^rfnd_[a-zA-Z0-9]+$/.test(refund.id) || refund.payment_id !== payment.gatewayPaymentId ||
      (payment.refundId && payment.refundId !== refund.id) || refund.currency !== "INR") mismatch();
  const full = refund.amount === Number(payment.amountPaise);
  let status = "REVIEW";
  if (full && refund.status === "processed") status = "REFUNDED";
  if (full && refund.status === "pending") status = "REFUND_PENDING";
  const result = await prisma.payment.updateMany({
    where: { orderId: payment.orderId, status: { not: "REFUNDED" },
      OR: [{ refundId: null }, { refundId: refund.id }] },
    data: { refundId: refund.id, status }
  });
  if (result.count) return status;
  const saved = await prisma.payment.findUnique({ where: { orderId: payment.orderId } });
  if (saved.refundId !== refund.id) mismatch();
  return saved.status;
}

export async function reconcilePayment(orderId, accessHash) {
  const { payment } = await onlineOrder(orderId, accessHash);
  if (payment.refundId) return recordRefund(payment, await razorpay("refunds/" + payment.refundId));
  if (payment.gatewayPaymentId) return payment.status;
  const link = await findLink(payment);
  if (!link) return payment.status;
  verifyLink(link, payment);
  if (link.status === "paid") {
    if (link.payments?.length !== 1) mismatch();
    return recordCapture(payment, link, link.payments[0]);
  }
  if (["expired", "cancelled"].includes(link.status)) {
    await prisma.$transaction([
      prisma.foodOrder.updateMany({
        where: { id: orderId, status: "AWAITING_PAYMENT" }, data: { status: "CANCELLED" }
      }),
      prisma.payment.updateMany({ where: { orderId, status: "PENDING" }, data: { status: "EXPIRED" } })
    ]);
    return "EXPIRED";
  }
  return payment.status;
}

export async function issueRefund(orderId) {
  const { payment, status } = await onlineOrder(orderId);
  if (payment.refundId) return reconcilePayment(orderId);
  if (status !== "CANCELLED" || payment.status !== "REFUND_PENDING" || !payment.gatewayPaymentId) {
    throw new FoodOrderError(409, "Only a cancelled, captured online order can be refunded.");
  }
  const result = await razorpay("payments/" + payment.gatewayPaymentId + "/refund", {
    amount: Number(payment.amountPaise), speed: "normal"
  }, { "X-Refund-Idempotency": payment.reference });
  return recordRefund(payment, result);
}

export async function receiveWebhook(raw, signature) {
  if (!gatewayMode() || !Buffer.isBuffer(raw) || !/^[a-f0-9]{64}$/i.test(signature || "")) {
    throw new FoodOrderError(400, "Invalid payment notification.");
  }
  const expected = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
    throw new FoodOrderError(400, "Invalid payment notification.");
  }
  const { event, payload } = JSON.parse(raw.toString("utf8"));
  if (["payment_link.paid", "payment_link.expired", "payment_link.cancelled"].includes(event)) {
    const link = payload.payment_link.entity;
    if (!link.reference_id) return;
    const payment = await prisma.payment.findUnique({ where: { reference: link.reference_id } });
    if (!payment || payment.gatewayMode !== gatewayMode()) return;
    verifyLink(link, payment);
    // Re-read Razorpay so reordered notifications cannot restore old state.
    await reconcilePayment(payment.orderId);
  } else if (["refund.processed", "refund.failed", "refund.created"].includes(event)) {
    const refund = payload.refund.entity;
    if (!refund.payment_id || !/^rfnd_[a-zA-Z0-9]+$/.test(refund.id)) return;
    const payment = await prisma.payment.findUnique({ where: { gatewayPaymentId: refund.payment_id } });
    if (!payment || payment.gatewayMode !== gatewayMode()) return;
    await recordRefund(payment, await razorpay("refunds/" + refund.id));
  }
}

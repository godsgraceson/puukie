import React, { useState } from "react";
import { api } from "../services/api.js";

const format = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0 });
const labels = {
  DUE: "Due on delivery", PENDING: "Awaiting payment", PAID: "Paid",
  CANCELLED: "Cancelled", EXPIRED: "Checkout expired", REFUND_PENDING: "Refund pending",
  REVIEW: "Under review", REFUNDED: "Refunded"
};

export function PaymentStatus({ order }) {
  const { payment } = order;
  if (!payment) return <span>Payment unrecorded</span>;
  const method = payment.method === "COD" ? "Cash" : "Online";
  return <span className="payment-status">
    {method}{payment.gatewayMode === "test" && " (test)"} · {labels[payment.status]} · {format.format(order.total)}
  </span>;
}

export function OnlineCheckout({ order, booking, refresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const waiting = order.status === "AWAITING_PAYMENT";
  if (!waiting && !["REFUND_PENDING", "EXPIRED"].includes(order.payment?.status)) return null;

  async function check(action) {
    setBusy(true);
    setError("");
    try {
      const result = await api.post(`/orders/${order.id}/${action}`, {}, { bookingToken: booking.token });
      if (result.url) setUrl(result.url);
      else refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="payment-actions">
    {waiting && <>
      <p>Pay within 30 minutes. This tab refreshes automatically. If your payment is still pending after checkout, check its status below.</p>
      {url
        ? <a className="button" href={url} target="_blank" rel="noopener noreferrer">Pay {format.format(order.total)} on Razorpay ↗</a>
        : <button className="button" disabled={busy} onClick={() => check("checkout")}>Get payment link</button>}
    </>}
    <button className="button button-light" disabled={busy} onClick={() => check("payment/sync")}>
      {busy ? "Checking…" : "Check payment status"}
    </button>
    {error && <p role="alert" className="error">{error}</p>}
  </div>;
}

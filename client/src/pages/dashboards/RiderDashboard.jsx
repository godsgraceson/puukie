import React from "react";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";
import { PaymentStatus } from "../../components/Payment.jsx";

export default function RiderDashboard() {
  const [profile, setProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [history, setHistory] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState("");
  const [deliveries, setDeliveries] = useState({ available: [], assigned: [] });
  const [deliveryBusy, setDeliveryBusy] = useState(false);

  function load(signal) {
    return Promise.all([
      api.get("/rider/me", { signal }), api.get("/rider/ride-requests", { signal }),
      api.get("/rider/ride-history", { signal }), api.get("/rider/deliveries", { signal })
    ])
      .then(([me, rideRequests, rideHistory, foodDeliveries]) => {
        setProfile(me);
        setRequests(rideRequests);
        setHistory(rideHistory);
        setDeliveries(foodDeliveries);
      })
      .catch((err) => { if (!signal?.aborted) setError(err.message); });
  }

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => load(controller.signal);
    refresh();
    const timer = setInterval(refresh, 8000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);

  const visibleRequests = requests.filter((ride) => !skipped.includes(ride.id));
  const hasActiveJob = history.some((ride) => ride.status === "ACCEPTED") ||
    deliveries.assigned.some((order) => ["READY", "OUT_FOR_DELIVERY"].includes(order.status));

  async function setAvailability(availability) {
    setError("");
    try {
      const updated = await api.put("/rider/availability", { availability });
      setProfile((current) => ({ ...current, availability: updated.availability }));
      await load();
    } catch (error) {
      setError(error.message);
    }
  }

  async function deliveryAction(orderId, status, cashCollected) {
    setDeliveryBusy(true);
    setError("");
    try {
      if (status) await api.patch(`/rider/deliveries/${orderId}/status`, { status, cashCollected });
      else await api.post(`/rider/deliveries/${orderId}/claim`);
    } catch (error) {
      setError(error.message);
    } finally {
      await load();
      setDeliveryBusy(false);
    }
  }

  async function action(id, name) {
    setError("");
    try {
      await api.post(`/rider/rides/${id}/${name}`, {});
      if (name === "reject") setSkipped((current) => [...current, id]);
      load();
    } catch (error) {
      setError(error.message);
      load();
    }
  }

  return (
    <section className="page dashboard-page">
      <div className="section-head">
        <h1>Rider Dashboard</h1>
        <p>Manage availability, active requests, and completed ride history.</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {profile && (
        <div className="panel dashboard-panel">
          <div>
            <h2>{profile.user.name}</h2>
            <p>{profile.vehicleName} · {profile.vehicleRegisterNo || "No vehicle number"} · {profile.user.phone}</p>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={profile.availability} onChange={(e) => setAvailability(e.target.checked)} />
            {profile.availability ? "Available" : "Unavailable"}
          </label>
        </div>
      )}
      <h2>Food deliveries</h2>
      {!deliveries.available.length && <p>{!profile?.availability ? "Go online to see ready orders." : hasActiveJob ? "Finish your active job to see more orders." : "No orders are ready to claim."}</p>}
      <div className="grid">
        {deliveries.available.map((order) => <article className="mini-card" key={order.id}>
          <h3>Order #{order.id}</h3>
          <p>Pickup at {order.restaurant.name} · {order.itemCount} items</p>
          <button className="button" disabled={deliveryBusy} onClick={() => deliveryAction(order.id)}>Claim delivery</button>
        </article>)}
      </div>
      <h2>My food deliveries</h2>
      <div className="grid">
        {!deliveries.assigned.length && <p>Your claimed deliveries will appear here.</p>}
        {deliveries.assigned.map((order) => <article className="mini-card" key={order.id}>
          <div className="row-between"><strong>Order #{order.id}</strong><Status>{order.status === "READY" ? "Awaiting pickup" : order.status.toLowerCase().replaceAll("_", " ")}</Status></div>
            <p>{order.restaurant.name} → {order.deliveryLocation}</p>
            <PaymentStatus order={order} />
          <p>{order.items.map((item) => `${item.quantity} × ${item.itemName || item.menuItem.name}`).join(", ")}</p>
          {order.status !== "DELIVERED" && <>
            <p>{order.studentName} · <a href={`tel:${order.studentPhone}`}>Call student</a></p>
            {order.instructions && <p>{order.instructions}</p>}
            {order.status === "READY"
              ? <button className="button" disabled={deliveryBusy} onClick={() => deliveryAction(order.id, "OUT_FOR_DELIVERY")}>Mark picked up</button>
              : <form className="payment-actions" onSubmit={(event) => {
                event.preventDefault();
                deliveryAction(order.id, "DELIVERED", new FormData(event.currentTarget).has("cashCollected"));
              }}>
                {order.payment?.method === "COD" && <label className="toggle">
                  <input type="checkbox" name="cashCollected" required /> I collected ₹{order.total} in cash
                </label>}
                <button className="button" disabled={deliveryBusy}>Mark delivered</button>
              </form>}
          </>}
        </article>)}
      </div>
      <h2>Ride Requests</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Pickup</th><th>Destination</th><th>Actions</th></tr></thead>
          <tbody>
            {!visibleRequests.length && <tr><td colSpan={4}>No pending ride requests.</td></tr>}
            {visibleRequests.map((ride) => (
              <tr key={ride.id}>
                <td>{ride.studentName}</td>
                <td>{ride.pickupLocation}</td>
                <td>{ride.destination}</td>
                <td className="actions">
                  <button disabled={!profile?.availability || hasActiveJob || deliveryBusy} onClick={() => action(ride.id, "accept")}>Accept</button>
                  <button onClick={() => action(ride.id, "reject")}>Skip</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Ride History</h2>
      <div className="grid">
        {!history.length && <p>No rides assigned yet.</p>}
        {history.map((ride) => (
          <article className="mini-card" key={ride.id}>
            <strong>{ride.pickupLocation} to {ride.destination}</strong>
            <p>{ride.studentName} {ride.status === "ACCEPTED" && ride.studentPhone && <a href={`tel:${ride.studentPhone}`}>· Call student</a>}</p>
            <Status>{ride.status}</Status>
            {ride.status === "ACCEPTED" && (
              <div className="chat-box compact-chat">
                <h3>Chat with Student</h3>
                <div className="chat-messages">
                  {(ride.messages || []).length === 0 && <p className="muted">No messages yet.</p>}
                  {(ride.messages || []).map((item) => (
                    <div className={`chat-message ${item.sender === "RIDER" ? "from-rider" : "from-student"}`} key={item.id}>
                      <span>{item.sender === "RIDER" ? "You" : "Student"}</span>
                      <p>{item.message}</p>
                    </div>
                  ))}
                </div>
                <form className="chat-form" onSubmit={async (event) => {
                  event.preventDefault();
                  const value = drafts[ride.id]?.trim();
                  if (!value) return;
                  setError("");
                  try {
                    await api.post(`/rider/rides/${ride.id}/messages`, { message: value });
                    setDrafts((current) => ({ ...current, [ride.id]: "" }));
                    load();
                  } catch (error) {
                    setError(error.message);
                  }
                }}>
                  <input aria-label="Message" maxLength={500} placeholder="Type a message" value={drafts[ride.id] || ""} onChange={(event) => setDrafts({ ...drafts, [ride.id]: event.target.value })} />
                  <button className="button button-green" type="submit">Send</button>
                </form>
              </div>
            )}
            {ride.status === "ACCEPTED" && <button className="button button-green" onClick={() => action(ride.id, "complete")}>Complete Ride</button>}
          </article>
        ))}
      </div>
    </section>
  );
}

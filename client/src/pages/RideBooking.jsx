import React from "react";
import { useEffect, useState } from "react";
import { api } from "../services/api.js";
import { Status } from "../components/Status.jsx";

export default function RideBooking() {
  const [form, setForm] = useState({ pickupLocation: "", destination: "", studentName: "" });
  const [riders, setRiders] = useState([]);
  const [ride, setRide] = useState(null);
  const [chatText, setChatText] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function loadRiders() {
    api.get("/available-riders").then(setRiders).catch((err) => setError(err.message));
  }

  useEffect(loadRiders, []);

  useEffect(() => {
    if (!ride || ["CANCELLED", "COMPLETED"].includes(ride.status)) return undefined;
    const timer = setInterval(() => {
      api.get(`/rides/${ride.id}`).then(setRide).catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [ride]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      const created = await api.post("/rides", form);
      setRide(created);
      setMessage("Waiting for Rider...");
    } catch (err) {
      setError(err.message);
    }
  }

  async function cancelRide() {
    await api.delete(`/rides/${ride.id}`);
    setRide({ ...ride, status: "CANCELLED" });
    setMessage("Ride cancelled.");
  }

  return (
    <section className="page split-page">
      <div>
        <div className="section-head">
          <h1>Book Ride</h1>
          <p>Request a campus ride and communicate directly with the accepted rider.</p>
        </div>
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        {ride && (
          <div className="notice">
            <div className="row-between">
              <strong>Ride #{ride.id}</strong>
              <Status tone={ride.status === "ACCEPTED" ? "success" : "neutral"}>{ride.status}</Status>
            </div>
            {ride.assignedRider && (
              <>
                <p>Rider: {ride.assignedRider.user.name}</p>
                <p className="contact-line">Contact No: <strong>{ride.assignedRider.user.phone}</strong></p>
              </>
            )}
            {ride.status === "PENDING" && <button className="button button-light" onClick={cancelRide}>Cancel Ride</button>}
            {ride.status === "ACCEPTED" && (
              <div className="chat-box">
                <h3>Chat with Rider</h3>
                <div className="chat-messages">
                  {(ride.messages || []).length === 0 && <p className="muted">No messages yet.</p>}
                  {(ride.messages || []).map((item) => (
                    <div className={`chat-message ${item.sender === "STUDENT" ? "from-student" : "from-rider"}`} key={item.id}>
                      <span>{item.sender === "STUDENT" ? "You" : "Rider"}</span>
                      <p>{item.message}</p>
                    </div>
                  ))}
                </div>
                <form className="chat-form" onSubmit={async (event) => {
                  event.preventDefault();
                  if (!chatText.trim()) return;
                  const sent = await api.post(`/rides/${ride.id}/messages`, { sender: "STUDENT", message: chatText.trim() });
                  setRide({ ...ride, messages: [...(ride.messages || []), sent] });
                  setChatText("");
                }}>
                  <input placeholder="Type a message" value={chatText} onChange={(event) => setChatText(event.target.value)} />
                  <button className="button button-green" type="submit">Send</button>
                </form>
              </div>
            )}
          </div>
        )}
        <form className="form card-form" onSubmit={submit}>
          <input required placeholder="Source" value={form.pickupLocation} onChange={(e) => setForm({ ...form, pickupLocation: e.target.value })} />
          <input required placeholder="Destination" value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} />
          <input required placeholder="Name" value={form.studentName} onChange={(e) => setForm({ ...form, studentName: e.target.value })} />
          <button className="button button-green" type="submit">Book Ride</button>
        </form>
      </div>
      <aside className="panel">
        <h2>Available Riders</h2>
        {riders.length === 0 && <p className="muted">No riders are available right now.</p>}
        {riders.map((rider) => (
          <article className="mini-card" key={rider.id}>
            <strong>{rider.user.name}</strong>
            <p>{rider.vehicleName}</p>
            <Status tone="success">Available</Status>
          </article>
        ))}
      </aside>
    </section>
  );
}

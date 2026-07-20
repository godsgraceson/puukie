import React from "react";
import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";

export default function RiderDashboard() {
  const [profile, setProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [history, setHistory] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [error, setError] = useState("");

  function load() {
    Promise.all([api.get("/rider/me"), api.get("/rider/ride-requests"), api.get("/rider/ride-history")])
      .then(([me, rideRequests, rideHistory]) => {
        setProfile(me);
        setRequests(rideRequests);
        setHistory(rideHistory);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(load, []);

  async function setAvailability(availability) {
    const updated = await api.put("/rider/availability", { availability });
    setProfile({ ...profile, availability: updated.availability });
  }

  async function action(id, name) {
    await api.post(`/rider/rides/${id}/${name}`, {});
    load();
  }

  return (
    <section className="page">
      <div className="section-head">
        <h1>Rider Dashboard</h1>
        <p>Manage availability, active requests, and completed ride history.</p>
      </div>
      {error && <p className="error">{error}</p>}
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
      <h2>Ride Requests</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Pickup</th><th>Destination</th><th>Actions</th></tr></thead>
          <tbody>
            {requests.map((ride) => (
              <tr key={ride.id}>
                <td>{ride.studentName}</td>
                <td>{ride.pickupLocation}</td>
                <td>{ride.destination}</td>
                <td className="actions">
                  <button onClick={() => action(ride.id, "accept")}>Accept</button>
                  <button onClick={() => action(ride.id, "reject")}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Ride History</h2>
      <div className="grid">
        {history.map((ride) => (
          <article className="mini-card" key={ride.id}>
            <strong>{ride.pickupLocation} to {ride.destination}</strong>
            <p>{ride.studentName}</p>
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
                  await api.post(`/rides/${ride.id}/messages`, { sender: "RIDER", message: value });
                  setDrafts({ ...drafts, [ride.id]: "" });
                  load();
                }}>
                  <input placeholder="Type a message" value={drafts[ride.id] || ""} onChange={(event) => setDrafts({ ...drafts, [ride.id]: event.target.value })} />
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

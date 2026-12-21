import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, restoredBooking } from "../services/api.js";
import { Icon } from "../components/Icon.jsx";
import { Status } from "../components/Status.jsx";

const storageKey = "puukie_ride";
const stops = ["Main Gate", "University Library", "Health Centre", "Shopping Complex"];
const statusCopy = {
  PENDING: "Waiting for a rider to accept.",
  ACCEPTED: "Your rider has accepted. Use the chat to confirm where to meet.",
  CANCELLED: "This ride was cancelled.",
  COMPLETED: "This ride is complete.",
  REJECTED: "This ride request was closed."
};
const closedStatuses = ["CANCELLED", "COMPLETED", "REJECTED"];

export default function RideBooking() {
  const [form, setForm] = useState({ pickupLocation: "", destination: "", studentName: "", studentPhone: "" });
  const [riders, setRiders] = useState(null);
  const [riderError, setRiderError] = useState("");
  const [booking, setBooking] = useState(() => restoredBooking(storageKey));
  const [ride, setRide] = useState(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestToken, setRequestToken] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get("/available-riders", { signal: controller.signal }).then(setRiders).catch((error) => {
      if (!controller.signal.aborted) setRiderError(error.message);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!booking) return undefined;
    let stopped = false;
    let timer;
    async function refresh() {
      try {
        const latest = await api.get(`/rides/${booking.id}`, { bookingToken: booking.token });
        if (stopped) return;
        setRide(latest);
        if (closedStatuses.includes(latest.status)) return;
      } catch (error) {
        if (stopped) return;
        if (error.status === 404) {
          sessionStorage.removeItem(storageKey);
          setBooking(null);
          setRide(null);
          setError("This ride is no longer available.");
          return;
        }
      }
      if (!stopped) timer = setTimeout(refresh, 6000);
    }
    refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [booking]);

  async function submit(event) {
    event.preventDefault();
    const token = requestToken || crypto.randomUUID();
    setRequestToken(token);
    setError("");
    setBusy(true);
    try {
      const created = await api.post("/rides", { ...form, requestToken: token });
      const next = { id: created.id, token: created.bookingToken };
      sessionStorage.setItem(storageKey, JSON.stringify(next));
      setRide(created);
      setBooking(next);
      setRequestToken(null);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      await api.delete(`/rides/${booking.id}`, { bookingToken: booking.token });
      setRide((current) => ({ ...current, status: "CANCELLED" }));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function send(event) {
    event.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError("");
    try {
      const sent = await api.post(`/rides/${booking.id}/messages`, { message: draft }, { bookingToken: booking.token });
      setRide((current) => current.messages.some((message) => message.id === sent.id)
        ? current : { ...current, messages: [...current.messages, sent] });
      setDraft("");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  const field = (name) => ({ value: form[name], onChange: (event) => setForm({ ...form, [name]: event.target.value }) });
  return (
    <section className="page split-page ride-page">
      <div>
        <div className="section-head">
          <div className="campus-label"><Icon name="pin" size={17} /> Pondicherry University</div>
          <h1>Campus rides</h1>
          <p>Request a ride between campus locations and arrange pickup with an approved student rider.</p>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {booking ? (
          <article className="notice ride-booking">
            <div className="row-between"><h2>Ride #{booking.id}</h2>{ride && <Status tone={ride.status === "ACCEPTED" ? "success" : "neutral"}>{ride.status.toLowerCase()}</Status>}</div>
            <p role="status">{ride ? statusCopy[ride.status] : "Checking your ride…"}</p>
            {ride && <div className="ride-route"><Icon name="pin" size={18} /> {ride.pickupLocation} <Icon name="arrow" size={17} /> {ride.destination}</div>}
            {ride?.assignedRider && <p className="rider-contact">{ride.assignedRider.user.name} · {ride.assignedRider.vehicleName} · <a href={`tel:${ride.assignedRider.user.phone}`}>Call rider</a></p>}
            {ride?.status === "PENDING" && <button className="button button-light" disabled={busy} onClick={cancel}>Cancel request</button>}
            {ride?.status === "ACCEPTED" && (
              <div className="chat-box">
                <h3>Message your rider</h3>
                <div className="chat-messages" role="log" aria-label="Ride messages">
                  {!ride.messages.length && <p className="muted">No messages yet.</p>}
                  {ride.messages.map((item) => <div className={`chat-message from-${item.sender.toLowerCase()}`} key={item.id}><span>{item.sender === "STUDENT" ? "You" : "Rider"}</span><p>{item.message}</p></div>)}
                </div>
                <form className="chat-form" onSubmit={send}>
                  <input aria-label="Message" placeholder="Type a message" maxLength={500} value={draft} onChange={(event) => setDraft(event.target.value)} />
                  <button className="button" disabled={busy || !draft.trim()} type="submit">Send</button>
                </form>
              </div>
            )}
            {closedStatuses.includes(ride?.status) && <button className="button button-light" onClick={() => { sessionStorage.removeItem(storageKey); setBooking(null); setRide(null); }}>Book another ride</button>}
          </article>
        ) : (
          <form className="form card-form" onSubmit={submit}>
            <h2 className="panel-title"><span className="small-icon"><Icon name="ride" /></span> Plan your ride</h2>
            <datalist id="campus-stops">{stops.map((stop) => <option key={stop} value={stop} />)}</datalist>
            <div className="form-pair">
              <label className="field">Pickup location<input list="campus-stops" required minLength={2} maxLength={200} placeholder="e.g. Main Gate" {...field("pickupLocation")} /></label>
              <label className="field">Drop-off location<input list="campus-stops" required minLength={2} maxLength={200} placeholder="e.g. University Library" {...field("destination")} /></label>
            </div>
            <div className="form-pair">
              <label className="field">Your name<input required minLength={2} maxLength={100} autoComplete="name" {...field("studentName")} /></label>
              <label className="field">Phone number (optional)<input type="tel" minLength={7} maxLength={20} autoComplete="tel" {...field("studentPhone")} /></label>
            </div>
            <button className="button" disabled={busy} type="submit">{busy ? "Sending request…" : "Request a ride"} <Icon name="arrow" size={18} /></button>
          </form>
        )}
      </div>
      <aside className="ride-sidebar">
        <img className="ride-sidebar-photo" src="/assets/bicycle.webp" alt="" />
        <div className="panel">
          <h2>Available riders</h2>
          {riderError ? <p className="muted">{riderError}</p> : !riders ? <p role="status" className="muted">Checking availability…</p> : !riders.length && <p className="muted">No riders are available right now. You can still request a ride.</p>}
          {riders?.map((rider) => <div className="rider-row" key={rider.id}><span className="small-icon"><Icon name="user" size={17} /></span><div><strong>{rider.user.name}</strong><p>{rider.vehicleName}</p></div><Status tone="success">Available</Status></div>)}
          <Link className="text-link" to="/rider/register">Become a rider <Icon name="arrow" size={16} /></Link>
        </div>
      </aside>
    </section>
  );
}

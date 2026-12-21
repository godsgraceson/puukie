import React, { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api.js";

export default function RiderRegister() {
  const [registered, setRegistered] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const details = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setBusy(true);
    try {
      await api.post("/riders/register", details);
      setRegistered(true);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page narrow">
      <div className="section-head"><h1>Become a rider</h1><p>Apply to give rides around Pondicherry University. An admin will review your student details before you can accept rides.</p></div>
      {registered ? <div className="notice" role="status"><h2>Application received</h2><p>You can sign in after a campus admin approves your account.</p><Link className="button button-light" to="/ride">Back to campus rides</Link></div> : (
        <form className="form card-form" onSubmit={submit}>
          {error && <p className="error" role="alert">{error}</p>}
          <label className="field">Full name<input required name="fullName" minLength={2} maxLength={100} autoComplete="name" /></label>
          <div className="form-pair">
            <label className="field">Student register number<input required name="registerNumber" minLength={2} maxLength={50} /></label>
            <label className="field">Year of study<input required name="year" maxLength={20} /></label>
          </div>
          <div className="form-pair">
            <label className="field">Department<input required name="department" minLength={2} maxLength={80} /></label>
            <label className="field">Gender<select name="gender" defaultValue="Not specified"><option>Not specified</option><option>Male</option><option>Female</option><option>Other</option></select></label>
          </div>
          <div className="form-pair">
            <label className="field">Vehicle name or model<input required name="vehicleName" minLength={2} maxLength={60} /></label>
            <label className="field">Vehicle registration<input name="vehicleRegisterNo" maxLength={40} placeholder="If applicable" /></label>
          </div>
          <div className="form-pair">
            <label className="field">Phone number<input required type="tel" name="phoneNumber" minLength={7} maxLength={20} autoComplete="tel" /></label>
            <label className="field">Email address<input required type="email" name="emailAddress" maxLength={120} autoComplete="email" /></label>
          </div>
          <label className="field">Create a password<input required type="password" name="password" minLength={8} maxLength={72} autoComplete="new-password" /></label>
          <button className="button" disabled={busy} type="submit">{busy ? "Submitting…" : "Submit application"}</button>
        </form>
      )}
    </section>
  );
}

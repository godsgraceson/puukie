import React from "react";
import { useState } from "react";
import { api } from "../services/api.js";

export default function RiderRegister() {
  const [form, setForm] = useState({
    fullName: "",
    gender: "",
    registerNumber: "",
    department: "",
    year: "",
    phoneNumber: "",
    emailAddress: "",
    password: "",
    vehicleName: "",
    vehicleRegisterNo: ""
    
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");

    try {
      const data = await api.post("/riders/register", form);
      setMessage(data.message);
      setForm({ fullName: "", registerNumber: "", department: "", year: "", phoneNumber: "", emailAddress: "", password: "", vehicleName: "", vehicleRegisterNo: "", gender: "" });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page narrow">
      <div className="section-head">
        <h1>Register as Rider</h1>
        <p>Submit your student details for manual admin approval.</p>
      </div>
      {message && <p className="success">{message}</p>}
      {error && <p className="error">{error}</p>}
      <form className="form card-form" onSubmit={submit}>
        <input required placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        <select
          required
          value={form.gender}
          onChange={(e) => setForm({ ...form, gender: e.target.value })}
          >
          <option value="">Select Gender</option>
          <option value="Male">Male</option>
          <option value="Female">Female</option>
</select>
        <input required placeholder="Register Number" value={form.registerNumber} onChange={(e) => setForm({ ...form, registerNumber: e.target.value })} />
        <input required placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
        <input required placeholder="Year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
        <input required placeholder="Phone Number" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
        <input required type="email" placeholder="Email Address" value={form.emailAddress} onChange={(e) => setForm({ ...form, emailAddress: e.target.value })} />
        <input required type="password" placeholder="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <input required placeholder="Vehicle Name" value={form.vehicleName} onChange={(e) => setForm({ ...form, vehicleName: e.target.value })} />
        <input required placeholder="Vehicle Register No." value={form.vehicleRegisterNo} onChange={(e) => setForm({ ...form, vehicleRegisterNo: e.target.value })} />
        <button className="button button-green" type="submit">Submit Registration</button>
      </form>
    </section>
  );
}

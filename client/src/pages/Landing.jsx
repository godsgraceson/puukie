import React from "react";
import { Link } from "react-router-dom";

export default function Landing() {
  return (
    <section className="hero">
      <div className="hero-copy">
      
        {/* <h2>Food Delivery & Student Rides Inside Campus</h2> */}
        {/* <h2>Safe & Secure for students </h2> */}
      </div>
      <div className="choice-grid">
        <article className="choice-card">
          <img className="choice-image" src="/assets/food-card.svg" alt="Campus food" />
          <h2>Food</h2>
          <p>Browse campus restaurants and place a quick delivery order.</p>
          <Link className="button" to="/food">Order Food</Link>
        </article>
        <article className="choice-card">
          <img className="choice-image" src="/assets/ride-card.svg" alt="Student campus ride" />
          <h2>Ride</h2>
          <p>Book a student ride between campus locations.</p>
          <Link className="button button-green" to="/ride">Book Ride</Link>
        </article>
        {/* <h2>for Students by Students, Safe & secure </h2>
        <h2>Verified Riders only</h2>
        <h2>We encourage women Riders</h2> */}

      </div>
    </section>
  );
}

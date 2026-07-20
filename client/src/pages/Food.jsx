import React from "react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api.js";
import { EmptyState } from "../components/EmptyState.jsx";

export default function Food() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/restaurants")
      .then(setRestaurants)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section className="page">
      <div className="section-head">
        <h1>Restaurants</h1>
        <p>Choose a campus restaurant and order with only your name and phone number.</p>
      </div>
      {loading && <p>Loading restaurants...</p>}
      {error && <p className="error">{error}</p>}
      {!loading && restaurants.length === 0 && <EmptyState title="No restaurants yet" text="Please check again later." />}
      <div className="grid">
        {restaurants.map((restaurant) => (
          <article className="card" key={restaurant.id}>
            <h2>{restaurant.name}</h2>
            <p>{restaurant.description}</p>
            <p className="muted">{restaurant.openingHours}</p>
            <p className="muted">{restaurant._count?.menuItems || 0} menu items</p>
            <Link className="button" to={`/food/${restaurant.id}`}>Open Menu</Link>
          </article>
        ))}
      </div>
    </section>
  );
}

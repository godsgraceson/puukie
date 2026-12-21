import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, assetUrl } from "../services/api.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { Icon } from "../components/Icon.jsx";

export default function Food() {
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useSearchParams();
  const orderableOnly = filters.get("orderable") === "1";

  useEffect(() => {
    const controller = new AbortController();
    api.get("/restaurants", { signal: controller.signal })
      .then(setRestaurants)
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  const term = query.trim().toLowerCase();
  const results = restaurants
    .filter((restaurant) => (!orderableOnly || restaurant.acceptsOrders) &&
      `${restaurant.name} ${restaurant.description}`.toLowerCase().includes(term))
    .sort((first, second) => Number(second.acceptsOrders) - Number(first.acceptsOrders));

  return (
    <section className="page">
      <div className="catalog-head">
        <div className="section-head">
          <div className="campus-label"><Icon name="pin" size={17} /> Pondicherry University</div>
          <h1>Food delivery</h1>
          <p>Browse menus from restaurants serving Pondicherry University.</p>
        </div>
        <label className="search-box">
          <Icon name="search" />
          <input type="search" aria-label="Search restaurants" placeholder="Search restaurants" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      {!loading && !error && restaurants.length > 0 && <label className="catalog-filter">
        <input type="checkbox" checked={orderableOnly} onChange={(event) => {
          const next = new URLSearchParams(filters);
          if (event.target.checked) next.set("orderable", "1");
          else next.delete("orderable");
          setFilters(next);
        }} />
        Accepting orders only
      </label>}
      {loading && <div className="grid" role="status" aria-label="Loading restaurants"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>}
      {error && <div className="notice"><p role="alert">{error}</p><button className="button button-light" onClick={() => { setLoading(true); setError(""); setAttempt(attempt + 1); }}>Try again</button></div>}
      {!loading && !error && !restaurants.length && <EmptyState title="No restaurants listed yet" text="Check back when campus kitchens are added." />}
      {!loading && !error && restaurants.length > 0 && !results.length && <EmptyState title="No matching restaurants"
        text={orderableOnly ? "Show all menus or try a different search." : "Try a different restaurant name or cuisine."} />}
      <div className="restaurant-grid">
        {results.map((restaurant) => (
          <Link className="restaurant-card" to={`/food/${restaurant.id}`} key={restaurant.id}>
            {restaurant.image && <img src={assetUrl(restaurant.image)} alt="" loading="lazy" />}
            <div className="restaurant-copy">
              <h2 className="restaurant-card-title">{!restaurant.image && <span className="small-icon"><Icon name="food" size={18} /></span>}{restaurant.name}</h2>
              <p>{restaurant.description}</p>
              <div className="restaurant-meta">{restaurant.acceptsOrders
                ? <><Icon name="check" size={16} /> Accepting orders</>
                : "Browse-only menu"}</div>
              {restaurant.acceptsOrders && restaurant.openingHours !== "Hours not listed" &&
                <div className="restaurant-meta"><Icon name="clock" size={16} /> {restaurant.openingHours}</div>}
              <div className="row-between"><span className="muted">{restaurant._count.menuItems} menu items</span>
                <span className="text-link">{restaurant.acceptsOrders ? "Start order" : "View menu"} <Icon name="arrow" size={17} /></span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

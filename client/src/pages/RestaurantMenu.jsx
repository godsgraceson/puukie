import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, assetUrl, restoredBooking } from "../services/api.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { Icon } from "../components/Icon.jsx";
import { Status } from "../components/Status.jsx";
import { OnlineCheckout, PaymentStatus } from "../components/Payment.jsx";

const emptyForm = { studentName: "", studentPhone: "", deliveryLocation: "", instructions: "" };
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const maxQuantity = 20;
const maxLines = 50;

function AddDish({ item, disabled, change }) {
  const [draft, setDraft] = useState("1");
  const quantity = Number(draft);
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= maxQuantity;
  return <div className="add-dish">
    <div className="quantity quantity-picker">
      <button type="button" disabled={disabled || !valid || quantity <= 1}
        onClick={() => setDraft(String(quantity - 1))} aria-label={`Decrease quantity for ${item.name}`}>−</button>
      <input type="number" min="1" max={maxQuantity} step="1" inputMode="numeric" value={draft}
        aria-label={`Quantity for ${item.name}`} onChange={(event) => setDraft(event.target.value)} disabled={disabled} />
      <button type="button" disabled={disabled || !valid || quantity >= maxQuantity}
        onClick={() => setDraft(String(quantity + 1))} aria-label={`Increase quantity for ${item.name}`}>+</button>
    </div>
    <button type="button" className="button button-small" disabled={disabled || !valid}
      onClick={() => change(item.id, quantity)} aria-label={valid ? `Add ${quantity} ${item.name} to bag` : `Add ${item.name} to bag`}>
      {valid ? `Add ${quantity} to bag` : "Add to bag"}
    </button>
  </div>;
}

function Quantity({ item, quantity, change, disabled }) {
  return <div className="quantity">
    <button type="button" disabled={disabled} onClick={() => change(item.id, -1)} aria-label={`Remove one ${item.name}`}>−</button>
    <strong>{quantity}</strong>
    <button type="button" disabled={disabled || quantity >= maxQuantity} onClick={() => change(item.id, 1)} aria-label={`Add one ${item.name}`}>+</button>
  </div>;
}

function OrderAmounts({ subtotal, deliveryFee, total }) {
  return <dl className="order-amounts">
    <div className="row-between"><dt>Items subtotal</dt><dd>{rupees.format(subtotal)}</dd></div>
    <div className="row-between"><dt>Delivery fee</dt><dd>{rupees.format(deliveryFee)}</dd></div>
    <div className="row-between total"><dt>Total</dt><dd><strong>{rupees.format(total)}</strong></dd></div>
  </dl>;
}

function TrackExistingOrder({ restaurantId, rememberOrder }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function track(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const id = Number(fields.get("orderId"));
    const token = String(fields.get("bookingToken")).trim();
    setBusy(true);
    setError("");
    try {
      const found = await api.get(`/orders/${id}`, { bookingToken: token });
      if (found.restaurant.id !== Number(restaurantId)) {
        setError(`Open the menu for ${found.restaurant.name} to track this order.`);
        return;
      }
      rememberOrder(found, token);
      form.reset();
    } catch (error) {
      setError(error.status === 404 ? "Check the order ID and booking token." : error.message);
    } finally {
      setBusy(false);
    }
  }

  return <details className="track-existing">
    <summary>Track an existing order</summary>
    <form onSubmit={track} className="form">
      <label className="field">Order ID<input name="orderId" type="number" inputMode="numeric" min={1} max={2147483647} required /></label>
      <label className="field">Booking token<input name="bookingToken" type="password" autoComplete="off" minLength={32} maxLength={80} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="button button-light" disabled={busy}>{busy ? "Looking up order…" : "Track order"}</button>
    </form>
  </details>;
}

function Menu({ id }) {
  const storageKey = `puukie_order_${id}`;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [bag, setBag] = useState({});
  const [form, setForm] = useState(emptyForm);
  const [booking, setBooking] = useState(() => restoredBooking(storageKey));
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [attempt, setAttempt] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("COD");

  function load(signal) {
    setLoading(true);
    setLoadError("");
    api.get(`/restaurants/${id}/menu`, { signal })
      .then(setData)
      .catch((error) => { if (!signal?.aborted) setLoadError(error.message); })
      .finally(() => { if (!signal?.aborted) setLoading(false); });
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!booking) return undefined;
    let stopped = false;
    let timer;
    async function check() {
      try {
        const latest = await api.get(`/orders/${booking.id}`, { bookingToken: booking.token });
        if (stopped) return;
        setOrder(latest);
        if (["DELIVERED", "CANCELLED"].includes(latest.status) && latest.payment?.status !== "REFUND_PENDING") return;
      } catch (error) {
        if (stopped) return;
        if (error.status === 404) {
          setBooking(null);
          sessionStorage.removeItem(storageKey);
          setError("This order is no longer available.");
          return;
        }
      }
      if (!stopped) timer = setTimeout(check, 10000);
    }
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [booking, storageKey]);

  function change(id, delta) {
    setBag((current) => {
      if (!current[id] && Object.keys(current).length >= maxLines) return current;
      const next = { ...current, [id]: Math.max(0, Math.min(maxQuantity, (current[id] || 0) + delta)) };
      if (next[id] === 0) delete next[id];
      return next;
    });
  }

  const menu = data?.menu || [];
  const items = menu.filter((item) => bag[item.id] > 0 && item.inStock && item.price != null);
  const subtotalPaise = items.reduce((sum, item) => sum + Math.round(item.price * 100) * bag[item.id], 0);
  const deliveryFee = data?.deliveryFee ?? 0;
  const count = items.reduce((sum, item) => sum + bag[item.id], 0);
  const categories = [...new Set(menu.map((item) => item.category))];
  const shown = menu.filter((item) => (!category || item.category === category) && item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const acceptsOrders = data?.restaurant.acceptsOrders;

  function rememberOrder(tracked, token) {
    const next = { id: tracked.id, token };
    sessionStorage.setItem(storageKey, JSON.stringify(next));
    setOrder(tracked);
    setBooking(next);
  }

  async function checkout(event) {
    event.preventDefault();
    const payload = {
      restaurantId: Number(id), paymentMethod, ...form,
      items: items.map((item) => ({ menuItemId: item.id, quantity: bag[item.id] }))
    };
    const signature = JSON.stringify(payload);
    if (attempt && attempt.signature !== signature) {
      setError("The previous checkout could still have gone through. Restore that bag and retry, or start a new order.");
      return;
    }
    const token = attempt?.token || crypto.randomUUID();
    setAttempt({ signature, token });
    setError("");
    setSubmitting(true);
    try {
      const created = await api.post("/orders", { ...payload, requestToken: token });
      rememberOrder(created, created.bookingToken);
      setPaymentMethod("COD");
      requestAnimationFrame(() => document.getElementById("order-bag")?.focus());
      setBag({});
      setForm(emptyForm);
      setAttempt(null);
    } catch (error) {
      if (error.status >= 400 && error.status < 500) setAttempt(null);
      setError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  const field = (key) => ({ value: form[key], onChange: (event) => setForm({ ...form, [key]: event.target.value }) });
  return (
    <section className={`page menu-page ${acceptsOrders || booking ? "split-page" : "reference-menu"}`}>
      <div>
        <Link to="/food" className="back-link"><Icon name="back" size={17} /> All restaurants</Link>
        <div className="section-head">
          <h1>{data?.restaurant.name || "Restaurant menu"}</h1>
          {data && <>
            <p>{data.restaurant.description}</p>
            {data.restaurant.openingHours !== "Hours not listed" && <div className="restaurant-meta"><Icon name="clock" size={17} /> {data.restaurant.openingHours}</div>}
          </>}
        </div>
        {data && (!acceptsOrders || data.restaurant.sourceUrl) && <div className="menu-source notice">
          {!acceptsOrders && <>
            <Status>Browse-only menu</Status>
            <p>This restaurant is available for browsing. Choose a restaurant accepting orders to use the bag.</p>
            <Link className="text-link" to="/food?orderable=1">Find restaurants accepting orders <Icon name="arrow" size={16} /></Link>
          </>}
          {data.restaurant.sourceUrl && <p>
            <a className="text-link" href={data.restaurant.sourceUrl} target="_blank" rel="noreferrer">View prices and options on Pumato <Icon name="arrow" size={16} /></a>
          </p>}
        </div>}
        {loading && <div className="skeleton" role="status" aria-label="Loading menu" />}
        {error && <p className="error" role="alert">{error}</p>}
        {loadError && <div className="notice"><p role="alert">{loadError}</p><button className="button button-light" onClick={() => load()}>Try again</button></div>}
        {data && !menu.length && <EmptyState title="Menu coming soon" text="This restaurant has yet to list its dishes." />}
        {menu.length > 0 && <div className="menu-filters">
          <label className="search-box"><Icon name="search" /><input type="search" aria-label="Search dishes" placeholder="Search dishes" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          {categories.length > 1 && <select aria-label="Menu category" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All categories</option>
            {categories.map((name) => <option key={name}>{name}</option>)}
          </select>}
        </div>}
        {menu.length > 0 && !shown.length && <EmptyState title="No matching dishes" text="Try a different search or category." />}
        <div className="menu-list">
          {shown.map((item) => {
            const showDetails = item.description.length > 95;
            return <article className={`menu-item${acceptsOrders ? "" : " reference-dish"}`} key={item.id}>
              {item.image ? <img src={assetUrl(item.image)} alt="" loading="lazy" /> : <div className="image-placeholder"><Icon name="food" size={24} /></div>}
              <div>
                <h2>{item.name}</h2>
                {item.description && !showDetails && <p>{item.description}</p>}
                <span className="muted">{item.category}</span>
              </div>
              <div className="menu-actions">
                {item.price != null && <strong>{rupees.format(item.price)}</strong>}
                {item.price == null && !item.description && <span className="muted">See source</span>}
                {acceptsOrders && (item.price == null || !item.inStock ? <Status tone="neutral">Unavailable</Status> : bag[item.id] > 0
                  ? <Quantity item={item} quantity={bag[item.id]} change={change} disabled={submitting} />
                  : <AddDish item={item} disabled={submitting || Object.keys(bag).length >= maxLines} change={change} />)}
              </div>
              {showDetails && <details className="dish-details">
                <summary>{item.price == null ? "View prices and options" : "View dish details"}</summary>
                <p>{item.description}</p>
              </details>}
            </article>;
          })}
        </div>
      </div>
      {count > 0 && <a className="button mobile-bag" href="#order-bag"><Icon name="bag" size={19} /> View bag · {count} {count === 1 ? "item" : "items"} <Icon name="arrow" size={17} /></a>}
      {(acceptsOrders || booking) && <aside id="order-bag" className="panel checkout-panel" tabIndex={-1}>
        {booking && (
          <div className="order-tracking" aria-live="polite">
            <div className="row-between"><h2>Order #{booking.id}</h2>{order && <Status tone={order.status === "CANCELLED" ? "danger" : "success"}>{order.status.toLowerCase().replaceAll("_", " ")}</Status>}</div>
            {order ? <p>Delivery to {order.deliveryLocation}.</p> : <p>Checking order status…</p>}
            {order?.assignedRider && <p>Rider: {order.assignedRider.user.name}</p>}
            {order && <>
              <ul className="order-tracking-items">
                {order.items.map((line, index) => <li key={index}>{line.quantity} × {line.itemName || line.menuItem.name}</li>)}
              </ul>
              <OrderAmounts subtotal={order.subtotal} deliveryFee={order.deliveryFee} total={order.total} />
              <PaymentStatus order={order} />
              <OnlineCheckout key={order.id} order={order} booking={booking} refresh={() => setBooking({ ...booking })} />
            </>}
          </div>
        )}
        {acceptsOrders && <>
        <h2 className="panel-title"><span className="small-icon"><Icon name="bag" /></span> Your bag</h2>
        {!items.length ? <p className="muted">Add dishes from the menu to start your order.</p> : <>
          {items.map((item) => <div className="cart-line" key={item.id}><span>{item.name}</span><Quantity item={item} quantity={bag[item.id]} change={change} disabled={submitting} /></div>)}
          {Object.keys(bag).length >= maxLines && <p className="muted">The bag holds up to {maxLines} different dishes.</p>}
          <OrderAmounts subtotal={subtotalPaise / 100} deliveryFee={deliveryFee} total={(subtotalPaise + deliveryFee * 100) / 100} />
          <form onSubmit={checkout} className="form">
            <label className="field">Your name<input required minLength={2} maxLength={100} autoComplete="name" {...field("studentName")} /></label>
            <label className="field">Phone number<input required type="tel" minLength={7} maxLength={20} autoComplete="tel" {...field("studentPhone")} /></label>
            <label className="field">Campus delivery location<input required minLength={2} maxLength={200} placeholder="Hostel, block or landmark" {...field("deliveryLocation")} /></label>
            <label className="field">Delivery instructions (optional)<textarea maxLength={500} {...field("instructions")} /></label>
            <fieldset className="payment-options">
              <legend>Payment method</legend>
              <label><input type="radio" name="payment" checked={paymentMethod === "COD"} onChange={() => setPaymentMethod("COD")} />
                Cash on delivery</label>
              <label><input type="radio" name="payment" disabled={!data.onlinePaymentMode} checked={paymentMethod === "ONLINE"} onChange={() => setPaymentMethod("ONLINE")} />
                {data.onlinePaymentMode ? "Pay online with Razorpay" : "Online payment unavailable"}
                {data.onlinePaymentMode === "test" && " (test)"}</label>
            </fieldset>
            <button className="button" disabled={submitting || order?.status === "AWAITING_PAYMENT"} type="submit">
              {submitting ? "Placing order…" : paymentMethod === "COD" ? "Place order" : "Continue to payment"} <Icon name="arrow" size={17} />
            </button>
            {attempt && !submitting && <button className="button button-light" type="button"
              onClick={() => { setAttempt(null); setError(""); }}>Start a separate order</button>}
          </form>
        </>}
        </>}
        {acceptsOrders && <TrackExistingOrder restaurantId={id} rememberOrder={rememberOrder} />}
      </aside>}
    </section>
  );
}

export default function RestaurantMenu() {
  const { id } = useParams();
  return <Menu key={id} id={id} />;
}

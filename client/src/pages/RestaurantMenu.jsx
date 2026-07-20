import React from "react";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api, assetUrl } from "../services/api.js";
import { EmptyState } from "../components/EmptyState.jsx";
import { Status } from "../components/Status.jsx";

export default function RestaurantMenu() {
  const { id } = useParams();
  const [restaurant, setRestaurant] = useState(null);
  const [menu, setMenu] = useState([]);
  const [cart, setCart] = useState([]);
  const [form, setForm] = useState({ studentName: "", studentPhone: "", deliveryLocation: "", instructions: "" });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/restaurants/${id}/menu`)
      .then((data) => {
        setRestaurant(data.restaurant);
        setMenu(data.menu);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  const total = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.quantity, 0), [cart]);
  const quantityById = useMemo(() => new Map(cart.map((item) => [item.id, item.quantity])), [cart]);

  function addItem(item) {
    setCart((current) => {
      const existing = current.find((entry) => entry.id === item.id);
      if (existing) return current.map((entry) => entry.id === item.id ? { ...entry, quantity: entry.quantity + 1 } : entry);
      return [...current, { ...item, quantity: 1 }];
    });
  }

  function changeQuantity(id, delta) {
    setCart((current) => current
      .map((item) => item.id === id ? { ...item, quantity: item.quantity + delta } : item)
      .filter((item) => item.quantity > 0));
  }

  async function checkout(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      const order = await api.post("/orders", {
        restaurantId: Number(id),
        ...form,
        items: cart.map((item) => ({ menuItemId: item.id, quantity: item.quantity }))
      });
      setCart([]);
      setForm({ studentName: "", studentPhone: "", deliveryLocation: "", instructions: "" });
      setMessage(`Order #${order.id} submitted. Status: ${order.status}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="page split-page">
      <div>
        <div className="section-head">
          <h1>{restaurant?.name || "Menu"}</h1>
          <p>{restaurant?.description}</p>
        </div>
        {loading && <p>Loading menu...</p>}
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        {!loading && menu.length === 0 && <EmptyState title="No menu items" text="This restaurant has not added products yet." />}
        <div className="menu-list">
          {menu.map((item) => (
            <article className="menu-item" key={item.id}>
              {item.image ? <img src={assetUrl(item.image)} alt={item.name} /> : <div className="image-placeholder">Food</div>}
              <div>
                <div className="row-between">
                  <h2>{item.name}</h2>
                  <strong>₹{item.price}</strong>
                </div>
                <p>{item.description}</p>
                <p className="muted">{item.category}</p>
                {item.inStock ? <Status tone="success">In Stock</Status> : <Status tone="danger">Out of Stock</Status>}
              </div>
              <div className="menu-actions">
                <button className="button button-small" disabled={!item.inStock} onClick={() => addItem(item)}>Add</button>
                {quantityById.has(item.id) && (
                  <div className="quantity mini-quantity">
                    <button onClick={() => changeQuantity(item.id, -1)}>-</button>
                    <strong>{quantityById.get(item.id)}</strong>
                    <button onClick={() => changeQuantity(item.id, 1)}>+</button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
      <aside className="panel">
        <h2>Cart</h2>
        {cart.length === 0 ? <p className="muted">Your cart is empty.</p> : (
          <>
            {cart.map((item) => (
              <div className="cart-line" key={item.id}>
                <span>{item.name}</span>
                <div className="quantity">
                  <button onClick={() => changeQuantity(item.id, -1)}>-</button>
                  <strong>{item.quantity}</strong>
                  <button onClick={() => changeQuantity(item.id, 1)}>+</button>
                </div>
              </div>
            ))}
            <div className="row-between total"><span>Total</span><strong>₹{total}</strong></div>
            <form onSubmit={checkout} className="form">
              <input required placeholder="Student Name" value={form.studentName} onChange={(e) => setForm({ ...form, studentName: e.target.value })} />
              <input required placeholder="Phone Number" value={form.studentPhone} onChange={(e) => setForm({ ...form, studentPhone: e.target.value })} />
              <input required placeholder="Delivery Location" value={form.deliveryLocation} onChange={(e) => setForm({ ...form, deliveryLocation: e.target.value })} />
              <textarea placeholder="Special Instructions" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
              <button className="button button-green" type="submit">Submit Order</button>
            </form>
          </>
        )}
      </aside>
    </section>
  );
}

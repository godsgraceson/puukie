import React from "react";
import { useEffect, useState } from "react";
import { api, assetUrl } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";
import { PaymentStatus } from "../../components/Payment.jsx";

const nextOrderAction = {
  PENDING: ["ACCEPTED", "Accept order"],
  ACCEPTED: ["PREPARING", "Start preparing"],
  PREPARING: ["READY", "Mark ready"]
};
const canCancel = new Set(["PENDING", "ACCEPTED", "PREPARING", "READY"]);
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

export default function RestaurantDashboard() {
  const [restaurants, setRestaurants] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [orders, setOrders] = useState([]);
  const [itemForm, setItemForm] = useState({ name: "", description: "", price: "", category: "", inStock: true });
  const [editingItemId, setEditingItemId] = useState(null);
  const [itemImage, setItemImage] = useState(null);
  const [restaurantImage, setRestaurantImage] = useState(null);
  const [restaurantForm, setRestaurantForm] = useState({ name: "", description: "", openingHours: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const active = restaurants.find((restaurant) => restaurant.id === activeId);

  function loadRestaurants() {
    api.get("/restaurant").then((data) => {
      setRestaurants(data);
      if (!activeId && data[0]) setActiveId(data[0].id);
    }).catch((err) => setError(err.message));
  }

  function loadOrders(id = activeId, signal) {
    if (!id) return;
    api.get(`/restaurant/${id}/orders`, { signal }).then(setOrders).catch((error) => {
      if (!signal?.aborted) setError(error.message);
    });
  }

  useEffect(loadRestaurants, []);
  useEffect(() => {
    setOrders([]);
    const controller = new AbortController();
    loadOrders(activeId, controller.signal);
    const timer = setInterval(() => loadOrders(activeId, controller.signal), 12000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [activeId]);
  useEffect(() => {
    if (active) {
      setRestaurantForm({
        name: active.name,
        description: active.description,
        openingHours: active.openingHours
      });
    }
  }, [activeId, active?.name, active?.description, active?.openingHours]);

  async function perform(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateRestaurant(event) {
    event.preventDefault();
    if (!activeId) return;
    const body = new FormData();
    Object.entries(restaurantForm).forEach(([key, value]) => body.append(key, value));
    if (restaurantImage) body.append("image", restaurantImage);
    const form = event.currentTarget;
    await perform(async () => {
      await api.put(`/restaurant/${activeId}`, body);
      form.reset();
      setRestaurantImage(null);
      loadRestaurants();
    });
  }

  async function createMenuItem(event) {
    event.preventDefault();
    const body = new FormData();
    Object.entries(itemForm).forEach(([key, value]) => body.append(key, value));
    if (itemImage) body.append("image", itemImage);
    const form = event.currentTarget;
    await perform(async () => {
      if (editingItemId) await api.put(`/restaurant/menu/${editingItemId}`, body);
      else await api.post(`/restaurant/${activeId}/menu`, body);
      form.reset();
      setItemForm({ name: "", description: "", price: "", category: "", inStock: true });
      setEditingItemId(null);
      setItemImage(null);
      loadRestaurants();
    });
  }

  function editItem(item) {
    setEditingItemId(item.id);
    setItemForm({
      name: item.name,
      description: item.description,
      price: item.price == null ? "" : String(item.price),
      category: item.category,
      inStock: item.inStock
    });
  }

  async function updateStock(item) {
    const body = new FormData();
    body.append("name", item.name);
    body.append("description", item.description);
    body.append("price", item.price);
    body.append("category", item.category);
    body.append("inStock", String(!item.inStock));
    await perform(async () => {
      await api.put(`/restaurant/menu/${item.id}`, body);
      loadRestaurants();
    });
  }

  async function deleteItem(id) {
    await perform(async () => {
      await api.delete(`/restaurant/menu/${id}`);
      loadRestaurants();
    });
  }

  async function updateOrder(id, status) {
    await perform(async () => {
      const updated = await api.patch(`/restaurant/orders/${id}/status`, { status });
      setOrders((current) => current.map((order) => order.id === id ? { ...order, ...updated, assignedRider: updated.assignedRiderId ? order.assignedRider : null } : order));
      loadOrders();
    });
  }

  return (
    <section className="page dashboard-page">
      <div className="section-head">
        <h1>Kitchen Dashboard</h1>
        <p>Manage restaurant profile, menu items, and order statuses.</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="tabs">
        {restaurants.map((restaurant) => (
          <button className={restaurant.id === activeId ? "active" : ""} key={restaurant.id} aria-pressed={restaurant.id === activeId} disabled={busy} onClick={() => setActiveId(restaurant.id)}>
            {restaurant.name}
          </button>
        ))}
      </div>
      {active && (
        <>
          <h2>Orders</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Order</th><th>Drop-off</th><th>Dishes</th><th>Status</th><th>Next step</th></tr></thead>
              <tbody>
                {!orders.length && <tr><td colSpan={5}>No orders yet.</td></tr>}
                {orders.map((order) => {
                  const action = nextOrderAction[order.status];
                  return <tr key={order.id}>
                    <td><strong>#{order.id}</strong><br />{order.studentName}<br /><a href={`tel:${order.studentPhone}`}>{order.studentPhone}</a></td>
                    <td>{order.deliveryLocation}{order.instructions && <p className="muted">{order.instructions}</p>}</td>
                    <td>{order.items.map((item) => <div key={item.id}>{item.quantity} × {item.itemName || item.menuItem.name}</div>)}<strong>{currency.format(order.subtotal)}</strong></td>
                    <td><Status>{order.status.replaceAll("_", " ").toLowerCase()}</Status>
                      <PaymentStatus order={order} />
                      {order.assignedRider && <p>{order.assignedRider.user.name}</p>}
                      {order.status === "READY" && !order.assignedRider && <p>Waiting for a rider</p>}
                    </td>
                    <td className="actions">
                      {action && <button disabled={busy} onClick={() => updateOrder(order.id, action[0])}>{action[1]}</button>}
                      {canCancel.has(order.status) && <button disabled={busy} onClick={() => updateOrder(order.id, "CANCELLED")}>Cancel order</button>}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <div className="panel">
            <div className="restaurant-profile">
              {active.image ? <img src={assetUrl(active.image)} alt={active.name} /> : <div className="image-placeholder wide-placeholder">Restaurant</div>}
              <div>
                <h2>{active.name}</h2>
                <p>{active.description}</p>
                <p className="muted">{active.openingHours}</p>
              </div>
            </div>
            <form className="form inline-form profile-form" onSubmit={updateRestaurant}>
              <input required aria-label="Restaurant Name" placeholder="Restaurant Name" value={restaurantForm.name} onChange={(e) => setRestaurantForm({ ...restaurantForm, name: e.target.value })} />
              <input required aria-label="Description" placeholder="Description" value={restaurantForm.description} onChange={(e) => setRestaurantForm({ ...restaurantForm, description: e.target.value })} />
              <input required aria-label="Opening Hours" placeholder="Opening Hours" value={restaurantForm.openingHours} onChange={(e) => setRestaurantForm({ ...restaurantForm, openingHours: e.target.value })} />
              <input type="file" aria-label="Catalog photo" accept="image/png,image/jpeg,image/webp" onChange={(e) => setRestaurantImage(e.target.files[0])} />
              <button className="button" type="submit" disabled={busy}>Save Profile</button>
            </form>
          </div>
          <h2>Menu Management</h2>
          <form className="form inline-form" onSubmit={createMenuItem}>
            <input required aria-label="Product Name" placeholder="Product Name" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} />
            <input aria-label="Dish description" placeholder="Description (optional)" maxLength={500} value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} />
            <input required type="number" min="0.01" step="0.01" aria-label="Price" placeholder="Price" value={itemForm.price} onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })} />
            <input required aria-label="Category" placeholder="Category" value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} />
            <select aria-label="Stock status" value={String(itemForm.inStock)} onChange={(e) => setItemForm({ ...itemForm, inStock: e.target.value === "true" })}>
              <option value="true">In Stock</option>
              <option value="false">Out of Stock</option>
            </select>
            <input type="file" aria-label="Catalog photo" accept="image/png,image/jpeg,image/webp" onChange={(e) => setItemImage(e.target.files[0])} />
            <button className="button" type="submit" disabled={busy}>{editingItemId ? "Save Product" : "Add Product"}</button>
            {editingItemId && (
              <button className="button button-light" type="button" onClick={() => {
                setEditingItemId(null);
                setItemForm({ name: "", description: "", price: "", category: "", inStock: true });
                setItemImage(null);
              }}>
                Cancel Edit
              </button>
            )}
          </form>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Price</th><th>Category</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {active.menuItems.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.price == null ? "Price needed" : `₹${item.price}`}</td>
                    <td>{item.category}</td>
                    <td><Status tone={item.inStock ? "success" : "danger"}>{item.inStock ? "In Stock" : "Out of Stock"}</Status></td>
                    <td className="actions">
                      <button disabled={busy} onClick={() => editItem(item)}>Edit</button>
                      <button disabled={busy || item.price == null} onClick={() => updateStock(item)}>Toggle Stock</button>
                      <button disabled={busy} onClick={() => deleteItem(item.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

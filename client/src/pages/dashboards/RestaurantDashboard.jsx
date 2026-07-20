import React from "react";
import { useEffect, useState } from "react";
import { api, assetUrl } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";

const orderStatuses = ["PENDING", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED"];

export default function RestaurantDashboard() {
  const [restaurants, setRestaurants] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [orders, setOrders] = useState([]);
  const [itemForm, setItemForm] = useState({ name: "", description: "", price: "", category: "", inStock: true });
  const [editingItemId, setEditingItemId] = useState(null);
  const [itemImage, setItemImage] = useState(null);
  const [restaurantImage, setRestaurantImage] = useState(null);
  const [restaurantForm, setRestaurantForm] = useState({ name: "", description: "", openingHours: "" });
  const [error, setError] = useState("");

  const active = restaurants.find((restaurant) => restaurant.id === activeId);

  function loadRestaurants() {
    api.get("/restaurant").then((data) => {
      setRestaurants(data);
      if (!activeId && data[0]) setActiveId(data[0].id);
    }).catch((err) => setError(err.message));
  }

  function loadOrders(id = activeId) {
    if (!id) return;
    api.get(`/restaurant/${id}/orders`).then(setOrders).catch((err) => setError(err.message));
  }

  useEffect(loadRestaurants, []);
  useEffect(() => { loadOrders(activeId); }, [activeId]);
  useEffect(() => {
    if (active) {
      setRestaurantForm({
        name: active.name,
        description: active.description,
        openingHours: active.openingHours
      });
    }
  }, [activeId, active?.name, active?.description, active?.openingHours]);

  async function updateRestaurant(event) {
    event.preventDefault();
    if (!activeId) return;
    const body = new FormData();
    Object.entries(restaurantForm).forEach(([key, value]) => body.append(key, value));
    if (restaurantImage) body.append("image", restaurantImage);
    await api.put(`/restaurant/${activeId}`, body);
    setRestaurantImage(null);
    loadRestaurants();
  }

  async function createMenuItem(event) {
    event.preventDefault();
    const body = new FormData();
    Object.entries(itemForm).forEach(([key, value]) => body.append(key, value));
    if (itemImage) body.append("image", itemImage);
    if (editingItemId) {
      await api.put(`/restaurant/menu/${editingItemId}`, body);
    } else {
      await api.post(`/restaurant/${activeId}/menu`, body);
    }
    setItemForm({ name: "", description: "", price: "", category: "", inStock: true });
    setEditingItemId(null);
    setItemImage(null);
    loadRestaurants();
  }

  function editItem(item) {
    setEditingItemId(item.id);
    setItemForm({
      name: item.name,
      description: item.description,
      price: String(item.price),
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
    await api.put(`/restaurant/menu/${item.id}`, body);
    loadRestaurants();
  }

  async function deleteItem(id) {
    await api.delete(`/restaurant/menu/${id}`);
    loadRestaurants();
  }

  async function updateOrder(id, status) {
    await api.patch(`/restaurant/orders/${id}/status`, { status });
    loadOrders();
  }

  return (
    <section className="page">
      <div className="section-head">
        <h1>Restaurant Dashboard</h1>
        <p>Manage restaurant profile, menu items, and order statuses.</p>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="tabs">
        {restaurants.map((restaurant) => (
          <button className={restaurant.id === activeId ? "active" : ""} key={restaurant.id} onClick={() => setActiveId(restaurant.id)}>
            {restaurant.name}
          </button>
        ))}
      </div>
      {active && (
        <>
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
              <input required placeholder="Restaurant Name" value={restaurantForm.name} onChange={(e) => setRestaurantForm({ ...restaurantForm, name: e.target.value })} />
              <input required placeholder="Description" value={restaurantForm.description} onChange={(e) => setRestaurantForm({ ...restaurantForm, description: e.target.value })} />
              <input required placeholder="Opening Hours" value={restaurantForm.openingHours} onChange={(e) => setRestaurantForm({ ...restaurantForm, openingHours: e.target.value })} />
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setRestaurantImage(e.target.files[0])} />
              <button className="button" type="submit">Save Profile</button>
            </form>
          </div>
          <h2>Menu Management</h2>
          <form className="form inline-form" onSubmit={createMenuItem}>
            <input required placeholder="Product Name" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} />
            <input required placeholder="Description" value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} />
            <input required type="number" min="1" step="0.01" placeholder="Price" value={itemForm.price} onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })} />
            <input required placeholder="Category" value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} />
            <select value={String(itemForm.inStock)} onChange={(e) => setItemForm({ ...itemForm, inStock: e.target.value === "true" })}>
              <option value="true">In Stock</option>
              <option value="false">Out of Stock</option>
            </select>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setItemImage(e.target.files[0])} />
            <button className="button" type="submit">{editingItemId ? "Save Product" : "Add Product"}</button>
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
                    <td>₹{item.price}</td>
                    <td>{item.category}</td>
                    <td><Status tone={item.inStock ? "success" : "danger"}>{item.inStock ? "In Stock" : "Out of Stock"}</Status></td>
                    <td className="actions">
                      <button onClick={() => editItem(item)}>Edit</button>
                      <button onClick={() => updateStock(item)}>Toggle Stock</button>
                      <button onClick={() => deleteItem(item.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h2>Orders</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Student</th><th>Phone</th><th>Location</th><th>Items</th><th>Status</th></tr></thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.studentName}</td>
                    <td>{order.studentPhone}</td>
                    <td>{order.deliveryLocation}</td>
                    <td>{order.items.map((item) => `${item.menuItem.name} x${item.quantity}`).join(", ")}</td>
                    <td>
                      <select value={order.status} onChange={(e) => updateOrder(order.id, e.target.value)}>
                        {orderStatuses.map((status) => <option key={status}>{status}</option>)}
                      </select>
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

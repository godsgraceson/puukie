import React from "react";
import { useEffect, useState } from "react";
import { api, assetUrl } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [riders, setRiders] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [orders, setOrders] = useState([]);
  const [rides, setRides] = useState([]);
  const [restaurantForm, setRestaurantForm] = useState({
    ownerName: "",
    ownerEmail: "",
    ownerPhone: "",
    ownerPassword: "",
    name: "",
    description: "",
    openingHours: ""
  });
  const [restaurantImage, setRestaurantImage] = useState(null);
  const [error, setError] = useState("");

  function load() {
    Promise.all([
      api.get("/admin/stats"),
      api.get("/admin/riders"),
      api.get("/admin/restaurants"),
      api.get("/admin/orders"),
      api.get("/admin/rides")
    ])
      .then(([nextStats, nextRiders, nextRestaurants, nextOrders, nextRides]) => {
        setStats(nextStats);
        setRiders(nextRiders);
        setRestaurants(nextRestaurants);
        setOrders(nextOrders);
        setRides(nextRides);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(load, []);

  async function createRestaurant(event) {
    event.preventDefault();
    const body = new FormData();
    Object.entries(restaurantForm).forEach(([key, value]) => body.append(key, value));
    if (restaurantImage) body.append("image", restaurantImage);
    await api.post("/admin/restaurants", body);
    setRestaurantForm({ ownerName: "", ownerEmail: "", ownerPhone: "", ownerPassword: "", name: "", description: "", openingHours: "" });
    setRestaurantImage(null);
    load();
  }

  async function riderAction(id, action) {
    await api.patch(`/admin/riders/${id}/${action}`, {});
    load();
  }

  async function deleteRecord(path) {
    await api.delete(path);
    load();
  }

  return (
    <section className="page">
      <div className="section-head">
        <h1>Admin Dashboard</h1>
        <p>Approve riders, review restaurants, and manage platform records.</p>
      </div>
      {error && <p className="error">{error}</p>}
      {stats && (
        <div className="stats">
          {Object.entries(stats).map(([key, value]) => (
            <article className="stat" key={key}><strong>{value}</strong><span>{key}</span></article>
          ))}
        </div>
      )}
      <h2>Create Restaurant</h2>
      <form className="form inline-form" onSubmit={createRestaurant}>
        <input required placeholder="Restaurant Name" value={restaurantForm.name} onChange={(e) => setRestaurantForm({ ...restaurantForm, name: e.target.value })} />
        <input required placeholder="Description" value={restaurantForm.description} onChange={(e) => setRestaurantForm({ ...restaurantForm, description: e.target.value })} />
        <input required placeholder="Opening Hours" value={restaurantForm.openingHours} onChange={(e) => setRestaurantForm({ ...restaurantForm, openingHours: e.target.value })} />
        <input required placeholder="Owner Name" value={restaurantForm.ownerName} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerName: e.target.value })} />
        <input required type="email" placeholder="Owner Email" value={restaurantForm.ownerEmail} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerEmail: e.target.value })} />
        <input required placeholder="Owner Phone" value={restaurantForm.ownerPhone} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerPhone: e.target.value })} />
        <input required type="password" placeholder="Owner Password" value={restaurantForm.ownerPassword} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerPassword: e.target.value })} />
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setRestaurantImage(e.target.files[0])} />
        <button className="button">Create Restaurant</button>
      </form>
      <h2>Manage Riders</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Register No.</th><th>Department</th><th>Vehicle</th><th>Gender</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {riders.map((rider) => (
              <tr key={rider.id}>
                <td>{rider.user.name}<br /><span className="muted">{rider.user.email}</span></td>
                <td>{rider.registerNumber}</td>
                <td>{rider.department}</td>
                <td>{rider.vehicleName}<br /><span className="muted">{rider.vehicleRegisterNo}</span></td>
                <td>{rider.gender}</td>
                <td><Status>{rider.approvalStatus}</Status></td>
                <td className="actions">
                  <button onClick={() => riderAction(rider.id, "approve")}>Approve</button>
                  <button onClick={() => riderAction(rider.id, "reject")}>Reject</button>
                  <button onClick={() => deleteRecord(`/admin/riders/${rider.id}`)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Manage Restaurants</h2>
      <div className="grid">
        {restaurants.map((restaurant) => (
          <article className="mini-card" key={restaurant.id}>
            {restaurant.image && <img className="restaurant-thumb" src={assetUrl(restaurant.image)} alt={restaurant.name} />}
            <strong>{restaurant.name}</strong>
            <p>{restaurant.description}</p>
            <p className="muted">Owner: {restaurant.owner.name}</p>
            <p className="muted">{restaurant.menuItems.length} menu items</p>
          </article>
        ))}
      </div>
      <h2>Manage Orders</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Restaurant</th><th>Student</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id}>
                <td>{order.id}</td>
                <td>{order.restaurant.name}</td>
                <td>{order.studentName}</td>
                <td><Status>{order.status}</Status></td>
                <td><button onClick={() => deleteRecord(`/admin/orders/${order.id}`)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Manage Rides</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Student</th><th>Route</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {rides.map((ride) => (
              <tr key={ride.id}>
                <td>{ride.id}</td>
                <td>{ride.studentName}</td>
                <td>{ride.pickupLocation} to {ride.destination}</td>
                <td><Status>{ride.status}</Status></td>
                <td><button onClick={() => deleteRecord(`/admin/rides/${ride.id}`)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

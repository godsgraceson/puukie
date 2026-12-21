import React from "react";
import { useEffect, useRef, useState } from "react";
import { api, assetUrl } from "../../services/api.js";
import { Status } from "../../components/Status.jsx";
import { PaymentStatus } from "../../components/Payment.jsx";

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [riders, setRiders] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [orders, setOrders] = useState([]);
  const [refundsOnly, setRefundsOnly] = useState(false);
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
  const [catalogId, setCatalogId] = useState("");
  const [restaurantImage, setRestaurantImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removal, setRemoval] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [removalError, setRemovalError] = useState("");
  const removeDialog = useRef(null);
  const expectedConfirmation = removal ? `DELETE ${removal.name}` : "";

  function load() {
    Promise.all([
      api.get("/admin/stats"),
      api.get("/admin/riders"),
      api.get("/admin/restaurants?summary=1"),
      api.get("/admin/rides")
    ])
      .then(([nextStats, nextRiders, nextRestaurants, nextRides]) => {
        setStats(nextStats);
        setRiders(nextRiders);
        setRestaurants(nextRestaurants);
        setRides(nextRides);
      })
      .catch((err) => setError(err.message));
  }

  useEffect(load, []);

  // Webhooks update PostgreSQL independently of the dashboard. Only read the
  // current list here, never trigger a gateway sync or initiate a refund.
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function readOrders() {
      try {
        const rows = await api.get(refundsOnly ? "/admin/orders?refunds=1" : "/admin/orders", { signal });
        if (!signal.aborted) setOrders(rows);
      } catch (err) {
        if (!signal.aborted) setError(err.message);
      }
      if (!signal.aborted) timer = setTimeout(readOrders, 12000);
    }
    readOrders();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [refundsOnly, busy]);

  async function perform(action) {
    setBusy(true);
    setError("");
    try {
      await action();
      load();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function createRestaurant(event) {
    event.preventDefault();
    const body = new FormData();
    Object.entries(restaurantForm).forEach(([key, value]) => body.append(key, value));
    if (catalogId) body.append("catalogId", catalogId);
    if (restaurantImage) body.append("image", restaurantImage);
    const form = event.currentTarget;
    await perform(async () => {
      await api.post("/admin/restaurants", body);
      form.reset();
      setRestaurantForm({ ownerName: "", ownerEmail: "", ownerPhone: "", ownerPassword: "", name: "", description: "", openingHours: "" });
      setRestaurantImage(null);
      setCatalogId("");
    });
  }

  function selectCatalog(value) {
    setCatalogId(value);
    const listing = restaurants.find((restaurant) => restaurant.id === Number(value));
    setRestaurantForm((current) => ({
      ...current,
      name: listing?.name || "",
      description: listing?.description || "",
      openingHours: listing?.openingHours || ""
    }));
  }

  async function riderAction(id, action) {
    await perform(() => api.patch(`/admin/riders/${id}/${action}`, {}));
  }

  async function deleteRecord(path) {
    await perform(() => api.delete(path));
  }

  function askToRemove(restaurant) {
    setRemoval(restaurant);
    setConfirmation("");
    setRemovalError("");
    removeDialog.current.showModal();
  }

  async function removeRestaurant(event) {
    event.preventDefault();
    if (!removal || confirmation !== expectedConfirmation || busy) return;
    setBusy(true);
    setRemovalError("");
    try {
      await api.delete(`/admin/restaurants/${removal.id}`, { body: { confirmation } });
      if (catalogId === String(removal.id)) selectCatalog("");
      removeDialog.current.close();
      load();
    } catch (error) {
      setRemovalError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page dashboard-page">
      <div className="section-head">
        <h1>Admin Dashboard</h1>
        <p>Approve riders, review restaurants, and manage platform records.</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {stats && (
        <div className="stats">
          {Object.entries(stats).map(([key, value]) => (
            <article className="stat" key={key}><strong>{value}</strong><span>{key}</span></article>
          ))}
        </div>
      )}
      <h2>Set up a restaurant</h2>
      <p>Add a new restaurant or connect an owner to an imported menu to enable ordering.</p>
      <form className="form inline-form" onSubmit={createRestaurant}>
        <label className="field">Catalog listing
          <select value={catalogId} onChange={(event) => selectCatalog(event.target.value)}>
            <option value="">Add a new restaurant</option>
            {restaurants.filter((restaurant) => restaurant.sourceUrl && !restaurant.owner).map((restaurant) => (
              <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>
            ))}
          </select>
        </label>
        <input required aria-label="Restaurant Name" placeholder="Restaurant Name" value={restaurantForm.name} onChange={(e) => setRestaurantForm({ ...restaurantForm, name: e.target.value })} />
        <input required aria-label="Description" placeholder="Description" value={restaurantForm.description} onChange={(e) => setRestaurantForm({ ...restaurantForm, description: e.target.value })} />
        <input required aria-label="Opening Hours" placeholder="Opening Hours" value={restaurantForm.openingHours} onChange={(e) => setRestaurantForm({ ...restaurantForm, openingHours: e.target.value })} />
        <input required aria-label="Owner Name" placeholder="Owner Name" value={restaurantForm.ownerName} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerName: e.target.value })} />
        <input required type="email" aria-label="Owner Email" placeholder="Owner Email" value={restaurantForm.ownerEmail} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerEmail: e.target.value })} />
        <input required aria-label="Owner Phone" placeholder="Owner Phone" value={restaurantForm.ownerPhone} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerPhone: e.target.value })} />
        <input required type="password" aria-label="Owner Password" placeholder="Owner Password" value={restaurantForm.ownerPassword} onChange={(e) => setRestaurantForm({ ...restaurantForm, ownerPassword: e.target.value })} />
        <input type="file" aria-label="Restaurant photo" accept="image/png,image/jpeg,image/webp" onChange={(e) => setRestaurantImage(e.target.files[0])} />
        <button className="button" disabled={busy}>{catalogId ? "Connect owner" : "Create restaurant"}</button>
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
                  <button disabled={busy} onClick={() => riderAction(rider.id, "approve")}>Approve</button>
                  <button disabled={busy} onClick={() => riderAction(rider.id, "reject")}>Reject</button>
                  <button disabled={busy} onClick={() => deleteRecord(`/admin/riders/${rider.id}`)}>Delete</button>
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
            <p className="muted">{restaurant.owner ? restaurant.owner.name : "Awaiting a restaurant owner"}</p>
            <p className="muted">{restaurant._count.menuItems} menu items</p>
            <button type="button" className="button button-light button-small" disabled={busy}
              aria-label={`Remove ${restaurant.name} from catalog`} onClick={() => askToRemove(restaurant)}>Remove</button>
          </article>
        ))}
      </div>
      <dialog className="catalog-remove-dialog" ref={removeDialog} aria-labelledby="remove-restaurant-title"
        onClose={() => setRemoval(null)} onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <form className="form" onSubmit={removeRestaurant}>
          <h2 id="remove-restaurant-title">Remove {removal?.name}?</h2>
          <p>Students will no longer see this listing or be able to place new orders. Existing orders remain available.</p>
          <label className="field"><span>Type <strong>{expectedConfirmation}</strong> to confirm</span>
            <input autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)} disabled={busy} required />
          </label>
          {removalError && <p className="error" role="alert">{removalError}</p>}
          <div className="dialog-actions">
            <button type="button" className="button button-light" disabled={busy} onClick={() => removeDialog.current.close()}>Cancel</button>
            <button type="submit" className="button" disabled={busy || !removal || confirmation !== expectedConfirmation}>
              {busy ? "Removing…" : "Remove restaurant"}
            </button>
          </div>
        </form>
      </dialog>
      <h2>Manage Orders</h2>
      <label className="toggle"><input type="checkbox" checked={refundsOnly} onChange={(event) => setRefundsOnly(event.target.checked)} />
        Refunds and payment reviews only
      </label>
      <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Restaurant</th><th>Student</th><th>Status</th><th>Payment</th><th>Action</th></tr></thead>
          <tbody>
            {orders.map((order) => (
              <tr key={order.id}>
                <td>{order.id}</td>
                <td>{order.restaurant.name}</td>
                <td>{order.studentName}</td>
                <td><Status>{order.status}</Status></td>
                <td><PaymentStatus order={order} />
                  {order.payment?.gatewayPaymentId && <small>{order.payment.gatewayPaymentId}</small>}
                  {order.payment?.refundId && <small>{order.payment.refundId}</small>}
                </td>
                <td>
                  {order.payment?.method === "ONLINE" && <>
                    <button disabled={busy} onClick={() => perform(() => api.post(`/admin/orders/${order.id}/payment/sync`))}>Check payment</button>
                    {order.payment.status === "REFUND_PENDING" && !order.payment.refundId && order.status === "CANCELLED" &&
                      <button disabled={busy} onClick={() => {
                        if (window.confirm(`Refund ₹${order.total} for order #${order.id}?`)) {
                          perform(() => api.post(`/admin/orders/${order.id}/refund`));
                        }
                      }}>Refund order</button>}
                  </>}
                  {order.status !== "OUT_FOR_DELIVERY" && order.payment?.method !== "ONLINE" && !order.payment?.paidAt &&
                    <button disabled={busy} onClick={() => deleteRecord(`/admin/orders/${order.id}`)}>Delete</button>}
                </td>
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
                <td><button disabled={busy} onClick={() => deleteRecord(`/admin/rides/${ride.id}`)}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

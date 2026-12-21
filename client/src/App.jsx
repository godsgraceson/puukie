import React from "react";
import { Link, Route, Routes } from "react-router-dom";
import { PublicLayout } from "./layouts/PublicLayout.jsx";
import { ProtectedRoute } from "./components/ProtectedRoute.jsx";
import Landing from "./pages/Landing.jsx";
import Food from "./pages/Food.jsx";
import RestaurantMenu from "./pages/RestaurantMenu.jsx";
import RideBooking from "./pages/RideBooking.jsx";
import RiderRegister from "./pages/RiderRegister.jsx";
import Login from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Landing />} />
        <Route path="/food" element={<Food />} />
        <Route path="/food/:id" element={<RestaurantMenu />} />
        <Route path="/ride" element={<RideBooking />} />
        <Route path="/rider/register" element={<RiderRegister />} />
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="*" element={<section className="page narrow"><h1>Page not found</h1><p>Head home to browse food delivery or campus rides.</p><Link className="button" to="/">Back home</Link></section>} />
      </Route>
    </Routes>
  );
}

import React from "react";
import { useAuth } from "../hooks/useAuth.jsx";
import AdminDashboard from "./dashboards/AdminDashboard.jsx";
import RestaurantDashboard from "./dashboards/RestaurantDashboard.jsx";
import RiderDashboard from "./dashboards/RiderDashboard.jsx";

export default function Dashboard() {
  const { user } = useAuth();
  if (user.role === "ADMIN") return <AdminDashboard />;
  if (user.role === "RESTAURANT") return <RestaurantDashboard />;
  if (user.role === "RIDER") return <RiderDashboard />;
  return null;
}

import React from "react";
import { NavLink, Link, Outlet } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.jsx";

export function PublicLayout() {
  const { user, logout } = useAuth();

  function toggleDarkMode() {
    const next =
      document.documentElement.dataset.theme === "dark"
        ? "light"
        : "dark";

    document.documentElement.dataset.theme = next;
    localStorage.setItem("puukie_theme", next);
  }

  React.useEffect(() => {
    const saved = localStorage.getItem("puukie_theme") || "light";
    document.documentElement.dataset.theme = saved;
  }, []);

  return (
    <>
      <header className="topbar">
        {/* Logo */}
        <Link to="/" className="logo">
          Puukie
        </Link>

        {/* Navigation */}
        <nav className="navbar">
          <NavLink
            to="/rider/register"
            className={({ isActive }) =>
              isActive ? "nav-link active" : "nav-link"
            }
          >
            Register
          </NavLink>

          {user ? (
            <>
              <NavLink
                to="/dashboard"
                className={({ isActive }) =>
                  isActive ? "nav-link active" : "nav-link"
                }
              >
                Dashboard
              </NavLink>

              <button
                type="button"
                className="nav-link link-button"
                onClick={logout}
              >
                Logout
              </button>
            </>
          ) : (
            <NavLink
              to="/login"
              className={({ isActive }) =>
                isActive ? "nav-link active" : "nav-link"
              }
            >
              Login
            </NavLink>
          )}
        </nav>

        {/* Theme Toggle */}
        <button
          className="theme-toggle"
          type="button"
          onClick={toggleDarkMode}
          aria-label="Toggle dark mode"
        >
          ☀︎
        </button>
      </header>

      <main>
        <Outlet />
      </main>
    </>
  );
}
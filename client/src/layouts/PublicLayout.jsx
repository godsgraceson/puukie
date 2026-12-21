import React, { useEffect, useState } from "react";
import { NavLink, Link, Outlet, useLocation } from "react-router-dom";
import { Icon } from "../components/Icon.jsx";
import { useAuth } from "../hooks/useAuth.jsx";

const guestTitle = "puukie · Pondicherry University";
const dashboardTitles = {
  ADMIN: "Admin Dashboard",
  RESTAURANT: "Kitchen Dashboard",
  RIDER: "Rider Dashboard"
};

function Wordmark() {
  return (
    <Link className="wordmark" to="/">
      <span className="wordmark-name">puukie</span>
      <span className="wordmark-slogan">Your campus partner.</span>
    </Link>
  );
}

export function PublicLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const dashboardTitle = pathname.replace(/\/$/, "").toLowerCase() === "/dashboard" && dashboardTitles[user?.role];
  const [theme, setTheme] = useState(() => localStorage.getItem("puukie_theme") || "light");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("puukie_theme", theme);
  }, [theme]);

  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.title = dashboardTitle || guestTitle; }, [dashboardTitle]);

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="topbar">
        <div className="header-inner shell">
          {dashboardTitle
            ? <Link className="dashboard-logo" to="/dashboard">{dashboardTitle}</Link>
            : <Wordmark />}
          <nav className="navbar" aria-label="Main navigation">
            <NavLink to="/" end>Home</NavLink>
            {!dashboardTitle && <>
              <NavLink to="/food">Food delivery</NavLink>
              <NavLink to="/ride">Campus rides</NavLink>
              {!user && <NavLink className="join-link" to="/rider/register">Become a rider</NavLink>}
            </>}
          </nav>
          <div className="header-actions">
            {user && !dashboardTitle && <NavLink className="account-link" to="/dashboard">Dashboard</NavLink>}
            <div className="session-actions">
              {user
                ? <button className="button button-light button-small" type="button" onClick={logout}>Sign out</button>
                : <NavLink className="button button-light button-small" to="/login"><Icon name="user" size={16} /> Sign in</NavLink>}
              <button className="theme-toggle" type="button" aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
              </button>
            </div>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}><Outlet /></main>
      <footer className="site-footer">
        <div className="shell footer-inner">
          <Wordmark />
          <span className="footer-campus"><Icon name="pin" size={16} /> Pondicherry University · Kalapet</span>
        </div>
      </footer>
    </>
  );
}

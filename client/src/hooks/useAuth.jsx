import React, { createContext, useContext, useMemo, useState } from "react";
import { api } from "../services/api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem("puukie_token"));
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem("puukie_user");
    return raw ? JSON.parse(raw) : null;
  });

  async function login(email, password) {
    const data = await api.post("/login", { email, password });
    localStorage.setItem("puukie_token", data.token);
    localStorage.setItem("puukie_user", JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }

  function logout() {
    localStorage.removeItem("puukie_token");
    localStorage.removeItem("puukie_user");
    setToken(null);
    setUser(null);
  }

  const value = useMemo(() => ({ token, user, login, logout, isAuthenticated: Boolean(token) }), [token, user]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

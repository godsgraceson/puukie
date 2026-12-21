const API_URL = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");
const SERVER_URL = API_URL.replace(/\/api$/, "");

export function assetUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  if (path.startsWith("/assets/")) return path;
  return `${SERVER_URL}/${path.replace(/^\/+/, "")}`;
}

async function request(path, { bookingToken, body, signal, method = "GET" } = {}) {
  const headers = { Accept: "application/json" };
  const form = body instanceof FormData;
  if (body !== undefined && !form) headers["Content-Type"] = "application/json";
  const token = localStorage.getItem("puukie_token");
  if (token) headers.Authorization = `Bearer ${token}`;
  if (bookingToken) headers["X-Booking-Token"] = bookingToken;

  const response = await fetch(`${API_URL}${path}`, {
    method, signal, headers, body: form ? body : JSON.stringify(body)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    const error = new Error(data?.message || "The service is unavailable. Try again shortly.");
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  get: (path, options) => request(path, options),
  post: (path, body, options) => request(path, { ...options, method: "POST", body }),
  put: (path, body) => request(path, { method: "PUT", body }),
  patch: (path, body) => request(path, { method: "PATCH", body }),
  delete: (path, options) => request(path, { ...options, method: "DELETE" })
};

export function restoredBooking(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key)) || null;
  } catch {
    return null;
  }
}

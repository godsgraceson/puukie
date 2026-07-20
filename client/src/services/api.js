const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5001/api";
const SERVER_URL = API_URL.replace(/\/api\/?$/, "");

export function assetUrl(path) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `${SERVER_URL}/${path.replace(/^\/+/, "")}`;
}

function getToken() {
  return localStorage.getItem("puukie_token");
}

async function request(path, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };
  if (!isFormData) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Something went wrong.");
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) }),
  put: (path, body) => request(path, { method: "PUT", body: body instanceof FormData ? body : JSON.stringify(body) }),
  patch: (path, body) => request(path, { method: "PATCH", body: JSON.stringify(body) }),
  delete: (path) => request(path, { method: "DELETE" })
};

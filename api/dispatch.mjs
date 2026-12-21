import app from "../server/src/index.js";

export default function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/dispatch") {
    const route = url.searchParams.get("__puukie_route") || "";
    url.searchParams.delete("__puukie_route");
    req.url = `/api/${route}${url.search}`;
  }

  return app(req, res);
}

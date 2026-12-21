import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { authRouter } from "./routes/auth.routes.js";
import { studentRouter } from "./routes/student.routes.js";
import { restaurantRouter } from "./routes/restaurant.routes.js";
import { riderRouter } from "./routes/rider.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { FoodOrderError } from "./services/food-orders.js";
import { pendingSweepIntervalMs, sweepExpiredPendingBookings } from "./services/pending-bookings.js";
import { mediaRouter } from "./routes/media.routes.js";
import { receiveWebhook } from "./services/payments.js";
import { prisma } from "./prisma.js";

const app = express();
const port = process.env.PORT || 5001;
const serveWeb = !process.env.VERCEL && process.env.PUUKIE_SERVE_WEB === "1";
const health = (_req, res) => res.json({ status: "ok", name: "puukie API" });
const notFound = (_req, res) => res.status(404).json({ message: "Route not found." });

app.disable("x-powered-by");
if (process.env.VERCEL || process.env.TRUST_ALB === "1") app.set("trust proxy", 1);
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: serveWeb ? {
    directives: {
      imgSrc: ["'self'", "data:", "https:"],
      upgradeInsecureRequests: null
    }
  } : undefined
}));
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",").map((origin) => origin.trim()) }));
// Signature verification needs the original bytes, before the JSON parser.
app.post("/api/payments/razorpay/webhook", express.raw({ type: "application/json", limit: "128kb" }), async (req, res) => {
  await receiveWebhook(req.body, req.get("X-Razorpay-Signature"));
  res.sendStatus(200);
});
app.use(express.json({ limit: "64kb" }));
app.use(express.urlencoded({ extended: false, limit: "64kb" }));

if (!serveWeb) app.get("/", health);
app.get("/health", health);
app.get("/api/health", health);
app.get("/api/ready", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    await prisma.payment.findFirst({ select: { orderId: true } });
    res.json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});
app.use("/api/media", mediaRouter);
if (!process.env.VERCEL) {
  app.use("/uploads", express.static(fileURLToPath(new URL("../uploads/", import.meta.url))));
}
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 1200, standardHeaders: "draft-7", legacyHeaders: false,
  message: { message: "Too many requests. Try again in a few minutes." } }));
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use(["/api/orders", "/api/rides", "/api/restaurant", "/api/rider", "/api/admin"], async (_req, _res, next) => {
  await sweepExpiredPendingBookings();
  next();
});
app.use("/api", authRouter);
app.use("/api", studentRouter);
app.use("/api/restaurant", restaurantRouter);
app.use("/api/rider", riderRouter);
app.use("/api/admin", adminRouter);

if (serveWeb) {
  const clientDist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
  app.use(["/api", "/uploads"], notFound);
  app.use(express.static(clientDist));
  app.get(/.*/, (req, res, next) => {
    if (extname(req.path) || !req.accepts("html")) return next();
    res.sendFile("index.html", { root: clientDist });
  });
}

app.use(notFound);
app.use((err, req, res, _next) => {
  if (err instanceof FoodOrderError) return res.status(err.status).json({ message: err.message });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid request body." });
  if (err.type === "entity.too.large" || err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ message: "The request is too large. Images can be up to 2 MB." });
  }
  if (err.name === "MulterError") return res.status(400).json({ message: "Invalid image upload." });
  if (err.code === "P2002" || err.code === "P2003" || err.code === "P2034") {
    return res.status(409).json({ message: "The record already exists, changed, or is in use. Refresh and try again." });
  }
  if (err.code === "P2025") return res.status(404).json({ message: "Record not found." });
  console.error("API request failed", { method: req.method, path: req.path, name: err.name, code: err.code });
  res.status(500).json({ message: "Something went wrong. Try again." });
});

if (!process.env.VERCEL && process.argv[1] === fileURLToPath(import.meta.url)) {
  void sweepExpiredPendingBookings();
  setInterval(sweepExpiredPendingBookings, pendingSweepIntervalMs).unref();
  app.listen(port, process.env.PUUKIE_HOST, () => console.log(`puukie API running on http://localhost:${port}`));
}

export default app;

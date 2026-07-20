import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import { fileURLToPath } from "url";
import { authRouter } from "./routes/auth.routes.js";
import { studentRouter } from "./routes/student.routes.js";
import { restaurantRouter } from "./routes/restaurant.routes.js";
import { riderRouter } from "./routes/rider.routes.js";
import { adminRouter } from "./routes/admin.routes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = process.env.PORT || 5001;

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") || "*" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 300 }));
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

app.get("/", (_req, res) => {
  res.json({
    name: "Puukie API",
    status: "running",
    health: "/health",
    apiBase: "/api",
    frontend: process.env.CLIENT_ORIGIN || "http://localhost:5173"
  });
});

app.get("/health", (_req, res) => res.json({ status: "ok", name: "Puukie API" }));
app.use("/api", authRouter);
app.use("/api", studentRouter);
app.use("/api/restaurant", restaurantRouter);
app.use("/api/rider", riderRouter);
app.use("/api/admin", adminRouter);

app.use((req, res) => res.status(404).json({ message: `Route not found: ${req.method} ${req.path}` }));

app.use((err, _req, res, _next) => {
  if (err?.message?.includes("Only JPG")) {
    return res.status(400).json({ message: err.message });
  }
  if (err?.code === "P2002") {
    return res.status(409).json({ message: "A record with this unique value already exists." });
  }
  if (err?.code === "P2025") {
    return res.status(404).json({ message: "Record not found." });
  }
  console.error(err);
  res.status(500).json({ message: "Internal server error." });
});

app.listen(port, () => {
  console.log(`Puukie API running on http://localhost:${port}`);
});

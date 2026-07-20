import express from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { restaurantImageUpload } from "../middleware/upload.js";
import { adminRestaurantSchema, createUserSchema, idSchema, statusSchema } from "../validation/schemas.js";

export const adminRouter = express.Router();

adminRouter.use(authenticate, authorize("ADMIN"));

adminRouter.get("/stats", asyncHandler(async (_req, res) => {
  const [users, riders, restaurants, menuItems, orders, rides] = await Promise.all([
    prisma.user.count(),
    prisma.riderProfile.count(),
    prisma.restaurant.count(),
    prisma.menuItem.count(),
    prisma.foodOrder.count(),
    prisma.rideRequest.count()
  ]);
  res.json({ users, riders, restaurants, menuItems, orders, rides });
}));

adminRouter.post("/users", validate(createUserSchema), asyncHandler(async (req, res) => {
  const hashed = await bcrypt.hash(req.validated.body.password, 10);
  const user = await prisma.user.create({
    data: { ...req.validated.body, password: hashed },
    select: { id: true, name: true, email: true, phone: true, role: true, createdAt: true }
  });
  res.status(201).json(user);
}));

adminRouter.get("/riders", asyncHandler(async (_req, res) => {
  const riders = await prisma.riderProfile.findMany({
    include: { user: { select: { id: true, name: true, email: true, phone: true } } },
    orderBy: { id: "desc" }
  });
  res.json(riders);
}));

adminRouter.patch("/riders/:id/approve", validate(idSchema), asyncHandler(async (req, res) => {
  const rider = await prisma.riderProfile.update({
    where: { id: req.validated.params.id },
    data: { approvalStatus: "APPROVED" },
    include: { user: true }
  });
  res.json(rider);
}));

adminRouter.patch("/riders/:id/reject", validate(idSchema), asyncHandler(async (req, res) => {
  const rider = await prisma.riderProfile.update({
    where: { id: req.validated.params.id },
    data: { approvalStatus: "REJECTED", availability: false },
    include: { user: true }
  });
  res.json(rider);
}));

adminRouter.delete("/riders/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const rider = await prisma.riderProfile.findUnique({ where: { id: req.validated.params.id } });
  if (!rider) return res.status(404).json({ message: "Rider not found." });
  await prisma.user.delete({ where: { id: rider.userId } });
  res.json({ message: "Rider deleted." });
}));

adminRouter.get("/restaurants", asyncHandler(async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    include: { owner: { select: { id: true, name: true, email: true } }, menuItems: true },
    orderBy: { id: "desc" }
  });
  res.json(restaurants);
}));

adminRouter.post(
  "/restaurants",
  restaurantImageUpload.single("image"),
  validate(adminRestaurantSchema),
  asyncHandler(async (req, res) => {
    const {
      ownerName,
      ownerEmail,
      ownerPhone,
      ownerPassword,
      name,
      description,
      openingHours
    } = req.validated.body;

    const existing = await prisma.user.findUnique({ where: { email: ownerEmail } });
    if (existing) return res.status(409).json({ message: "A user with this owner email already exists." });

    const hashed = await bcrypt.hash(ownerPassword, 10);
    const restaurant = await prisma.restaurant.create({
      data: {
        name,
        description,
        openingHours,
        image: req.file?.path || null,
        owner: {
          create: {
            name: ownerName,
            email: ownerEmail,
            phone: ownerPhone,
            password: hashed,
            role: "RESTAURANT"
          }
        }
      },
      include: { owner: { select: { id: true, name: true, email: true } }, menuItems: true }
    });
    res.status(201).json(restaurant);
  })
);

adminRouter.get("/orders", asyncHandler(async (_req, res) => {
  const orders = await prisma.foodOrder.findMany({
    include: { restaurant: true, items: { include: { menuItem: true } } },
    orderBy: { createdAt: "desc" },
    take: 200
  });
  res.json(orders);
}));

adminRouter.patch("/orders/:id/status", validate(statusSchema), asyncHandler(async (req, res) => {
  const updated = await prisma.foodOrder.update({
    where: { id: req.validated.params.id },
    data: { status: req.validated.body.status }
  });
  res.json(updated);
}));

adminRouter.delete("/orders/:id", validate(idSchema), asyncHandler(async (req, res) => {
  await prisma.foodOrder.delete({ where: { id: req.validated.params.id } });
  res.json({ message: "Order deleted." });
}));

adminRouter.get("/rides", asyncHandler(async (_req, res) => {
  const rides = await prisma.rideRequest.findMany({
    include: { assignedRider: { include: { user: { select: { name: true, phone: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 200
  });
  res.json(rides);
}));

adminRouter.patch("/rides/:id/status", validate(statusSchema), asyncHandler(async (req, res) => {
  if (!["PENDING", "ACCEPTED", "REJECTED", "COMPLETED", "CANCELLED"].includes(req.validated.body.status)) {
    return res.status(400).json({ message: "Invalid ride status." });
  }
  const updated = await prisma.rideRequest.update({
    where: { id: req.validated.params.id },
    data: { status: req.validated.body.status }
  });
  res.json(updated);
}));

adminRouter.delete("/rides/:id", validate(idSchema), asyncHandler(async (req, res) => {
  await prisma.rideRequest.delete({ where: { id: req.validated.params.id } });
  res.json({ message: "Ride deleted." });
}));

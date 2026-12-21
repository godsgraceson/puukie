import express from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { catalogImageUpload } from "../middleware/upload.js";
import { uploadedImageId, withCatalogImage } from "../utils/catalog.js";
import { availableRider, changeKitchenStatus, FoodOrderError, orderTotals, privateOrderFields, releaseUncollectedDeliveries } from "../services/food-orders.js";
import { adminRestaurantSchema, createUserSchema, foodOrderStatusSchema, idSchema, removeCatalogRestaurantSchema, statusSchema } from "../validation/schemas.js";

import { issueRefund, paymentSummary, reconcilePayment } from "../services/payments.js";

export const adminRouter = express.Router();

adminRouter.use(authenticate, authorize("ADMIN"));

adminRouter.get("/stats", asyncHandler(async (_req, res) => {
  const [users, riders, restaurants, menuItems, orders, rides] = await Promise.all([
    prisma.user.count(),
    prisma.riderProfile.count(),
    prisma.restaurant.count({ where: { archived: false } }),
    prisma.menuItem.count({ where: { restaurant: { archived: false } } }),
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
    include: { user: { select: { id: true, name: true, email: true, phone: true } } }
  });
  res.json(rider);
}));

adminRouter.patch("/riders/:id/reject", validate(idSchema), asyncHandler(async (req, res) => {
  const id = req.validated.params.id;
  const rider = await prisma.$transaction(async (tx) => {
    await releaseUncollectedDeliveries(tx, id);
    return tx.riderProfile.update({
      where: { id },
      data: { approvalStatus: "REJECTED", availability: false },
      include: { user: { select: { id: true, name: true, email: true, phone: true } } }
    });
  }, { isolationLevel: "Serializable" });
  res.json(rider);
}));

adminRouter.delete("/riders/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const id = req.validated.params.id;
  const deleted = await prisma.$transaction(async (tx) => {
    const rider = await tx.riderProfile.findUnique({ where: { id }, select: { userId: true } });
    if (!rider) return false;
    await releaseUncollectedDeliveries(tx, id);
    await tx.user.delete({ where: { id: rider.userId } });
    return true;
  }, { isolationLevel: "Serializable" });
  if (!deleted) return res.status(404).json({ message: "Rider not found." });
  res.json({ message: "Rider deleted." });
}));

adminRouter.get("/restaurants", asyncHandler(async (req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    include: { owner: { select: { id: true, name: true, email: true } }, menuItems: req.query.summary !== "1", _count: { select: { menuItems: true } }, upload: uploadedImageId.restaurants },
    where: { archived: false },
    orderBy: { id: "desc" }
  });
  res.json(restaurants.map((restaurant) => withCatalogImage(restaurant, "restaurants")));
}));

adminRouter.delete("/restaurants/:id", validate(removeCatalogRestaurantSchema), asyncHandler(async (req, res) => {
  const { id } = req.validated.params;
  const restaurant = await prisma.restaurant.findUnique({
    where: { id, archived: false }, select: { name: true }
  });
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found in the catalog." });
  if (req.validated.body.confirmation !== `DELETE ${restaurant.name}`) {
    return res.status(400).json({ message: "Type DELETE followed by the exact restaurant name." });
  }
  const { count } = await prisma.restaurant.updateMany({
    where: { id, name: restaurant.name, archived: false },
    data: { archived: true }
  });
  if (!count) return res.status(409).json({ message: "This listing changed. Refresh the dashboard and try again." });
  res.json({ message: "Restaurant removed from the catalog." });
}));

adminRouter.post(
  "/restaurants",
  catalogImageUpload,
  validate(adminRestaurantSchema),
  asyncHandler(async (req, res) => {
    const { catalogId, ownerName, ownerEmail, ownerPhone, ownerPassword, name, description, openingHours } = req.validated.body;
    const existing = await prisma.user.findUnique({ where: { email: ownerEmail } });
    if (existing) return res.status(409).json({ message: "A user with this owner email already exists." });

    const hashed = await bcrypt.hash(ownerPassword, 10);
    const data = {
      name,
      description,
      openingHours,
      owner: {
        create: { name: ownerName, email: ownerEmail, phone: ownerPhone, password: hashed, role: "RESTAURANT" }
      }
    };
    const include = { owner: { select: { id: true, name: true, email: true } }, menuItems: true, upload: uploadedImageId.restaurants };
    const image = req.catalogImage;
    const restaurant = catalogId
      ? await prisma.restaurant.update({
        where: { id: catalogId, ownerId: null, archived: false, AND: { sourceUrl: { not: null } } },
        data: { ...data, upload: image ? { upsert: { create: image, update: image } } : undefined },
        include
      })
      : await prisma.restaurant.create({
        data: { ...data, upload: image ? { create: image } : undefined },
        include
      });
    res.status(201).json(withCatalogImage(restaurant, "restaurants"));
  })
);

adminRouter.get("/orders", asyncHandler(async (req, res) => {
  const orders = await prisma.foodOrder.findMany({
    where: req.query.refunds === "1" ? { payment: { is: { status: { in: ["REFUND_PENDING", "REVIEW"] } } } } : {},
    omit: privateOrderFields,
    include: {
      payment: { select: { ...paymentSummary.select, reference: true, gatewayPaymentId: true, refundId: true, collectedBy: true } },
      restaurant: true, items: { include: { menuItem: true } },
      assignedRider: { select: { user: { select: { name: true } } } }
    },
    orderBy: { createdAt: "desc" },
    take: 200
  });
  res.json(orders.map(orderTotals));
}));

adminRouter.patch("/orders/:id/status", validate(foodOrderStatusSchema), asyncHandler(async (req, res) => {
  res.json(await changeKitchenStatus(req.validated.params.id, req.validated.body.status, req.user, req.validated.body.cashCollected));
}));

adminRouter.post("/orders/:id/payment/sync", validate(idSchema), async (req, res) => {
  res.json({ status: await reconcilePayment(req.validated.params.id) });
});

adminRouter.post("/orders/:id/refund", validate(idSchema), async (req, res) => {
  res.json({ status: await issueRefund(req.validated.params.id) });
});

adminRouter.delete("/orders/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const id = req.validated.params.id;
  const { count } = await prisma.foodOrder.deleteMany({ where: {
    id, status: { not: "OUT_FOR_DELIVERY" },
    OR: [{ payment: null }, { payment: { is: { method: "COD", paidAt: null } } }]
  } });
  if (!count) {
    const order = await prisma.foodOrder.findUnique({ where: { id }, select: { id: true } });
    if (!order) return res.status(404).json({ message: "Order not found." });
    return res.status(409).json({ message: "Orders with pickup, collected cash or online payment records must be retained." });
  }
  res.json({ message: "Order deleted." });
}));

adminRouter.get("/rides", asyncHandler(async (_req, res) => {
  const rides = await prisma.rideRequest.findMany({
    omit: { accessHash: true },
    include: { assignedRider: { include: { user: { select: { name: true, phone: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 200
  });
  res.json(rides);
}));

adminRouter.patch("/rides/:id/status", validate(statusSchema), asyncHandler(async (req, res) => {
  const { status } = req.validated.body;
  const id = req.validated.params.id;
  if (!["PENDING", "ACCEPTED", "REJECTED", "COMPLETED", "CANCELLED"].includes(status)) {
    return res.status(400).json({ message: "Invalid ride status." });
  }
  const updated = await prisma.$transaction(async (tx) => {
    const current = await tx.rideRequest.findUniqueOrThrow({ where: { id }, omit: { accessHash: true } });
    if (current.status === status) return current;
    if (status === "ACCEPTED") {
      const rider = current.assignedRiderId && await tx.riderProfile.findFirst({
        where: { id: current.assignedRiderId, ...availableRider }, select: { id: true }
      });
      if (!rider) throw new FoodOrderError(409, "Only an existing, available rider can resume this ride.");
    }
    return tx.rideRequest.update({
      where: { id, status: current.status },
      data: { status, ...(status === "PENDING" ? { assignedRiderId: null } : {}) },
      omit: { accessHash: true }
    });
  }, { isolationLevel: "Serializable" });
  res.json(updated);
}));

adminRouter.delete("/rides/:id", validate(idSchema), asyncHandler(async (req, res) => {
  await prisma.rideRequest.delete({ where: { id: req.validated.params.id } });
  res.json({ message: "Ride deleted." });
}));

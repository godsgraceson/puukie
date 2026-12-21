import express from "express";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { catalogImageUpload } from "../middleware/upload.js";
import { uploadedImageId, withCatalogImage } from "../utils/catalog.js";
import { validate } from "../middleware/validate.js";
import { changeKitchenStatus, FoodOrderError, orderTotals, privateOrderFields } from "../services/food-orders.js";
import { foodOrderStatusSchema, idSchema, menuItemSchema, restaurantSchema } from "../validation/schemas.js";

import { paymentSummary } from "../services/payments.js";

export const restaurantRouter = express.Router();

restaurantRouter.use(authenticate, authorize("RESTAURANT", "ADMIN"));

async function ownedRestaurant(req, restaurantId) {
  const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!restaurant) return null;
  if (req.user.role !== "ADMIN" && restaurant.ownerId !== req.user.id) return false;
  return restaurant;
}

restaurantRouter.get("/", asyncHandler(async (req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    where: req.user.role === "ADMIN" ? {} : { ownerId: req.user.id },
    include: { upload: uploadedImageId.restaurants, menuItems: { include: { upload: uploadedImageId["menu-items"] } } }
  });
  res.json(restaurants.map((restaurant) => ({
    ...withCatalogImage(restaurant, "restaurants"),
    menuItems: restaurant.menuItems.map((item) => withCatalogImage(item, "menu-items"))
  })));
}));

restaurantRouter.post("/", validate(restaurantSchema), asyncHandler(async (req, res) => {
  const ownerId = req.user.role === "ADMIN" ? req.validated.body.ownerId : req.user.id;
  if (!ownerId) return res.status(400).json({ message: "ownerId is required for admin-created restaurants." });

  const restaurant = await prisma.restaurant.create({
    data: {
      ownerId,
      name: req.validated.body.name,
      description: req.validated.body.description,
      openingHours: req.validated.body.openingHours
    }
  });
  res.status(201).json(restaurant);
}));

restaurantRouter.put("/:id", validate(idSchema), catalogImageUpload, validate(restaurantSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });

  const updated = await prisma.restaurant.update({
    where: { id: restaurant.id },
    data: {
      name: req.validated.body.name,
      description: req.validated.body.description,
      openingHours: req.validated.body.openingHours,
      upload: req.catalogImage ? { upsert: { create: req.catalogImage, update: req.catalogImage } } : undefined
    },
    include: { upload: uploadedImageId.restaurants }
  });
  res.json(withCatalogImage(updated, "restaurants"));
}));

restaurantRouter.delete("/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });
  await prisma.$transaction(async (tx) => {
    const active = await tx.foodOrder.findFirst({
      where: { restaurantId: restaurant.id, OR: [
        { status: { in: ["PENDING", "ACCEPTED", "PREPARING", "READY", "OUT_FOR_DELIVERY"] } },
        { payment: { is: { OR: [{ method: "ONLINE" }, { paidAt: { not: null } }] } } }
      ] },
      select: { id: true }
    });
    if (active) throw new FoodOrderError(409, "Active orders or payment history require keeping this restaurant. Ask an admin to archive it.");
    await tx.restaurant.delete({ where: { id: restaurant.id } });
  }, { isolationLevel: "Serializable" });
  res.json({ message: "Restaurant deleted." });
}));

restaurantRouter.get("/:id/orders", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });
  const orders = await prisma.foodOrder.findMany({
    where: { restaurantId: restaurant.id, status: { not: "AWAITING_PAYMENT" } },
    omit: privateOrderFields,
    include: { payment: paymentSummary, items: { include: { menuItem: true } }, assignedRider: { select: { user: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json(orders.map(orderTotals));
}));

restaurantRouter.patch("/orders/:id/status", validate(foodOrderStatusSchema), asyncHandler(async (req, res) => {
  res.json(await changeKitchenStatus(req.validated.params.id, req.validated.body.status, req.user, req.validated.body.cashCollected));
}));

restaurantRouter.post(
  "/:id/menu",
  validate(idSchema),
  catalogImageUpload,
  validate(menuItemSchema),
  asyncHandler(async (req, res) => {
    const restaurant = await ownedRestaurant(req, req.validated.params.id);
    if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
    if (restaurant === false) return res.status(403).json({ message: "Forbidden." });

    const item = await prisma.menuItem.create({
      data: {
        restaurantId: restaurant.id,
        name: req.validated.body.name,
        description: req.validated.body.description,
        price: req.validated.body.price,
        category: req.validated.body.category,
        inStock: req.validated.body.inStock,
        upload: req.catalogImage ? { create: req.catalogImage } : undefined
      },
      include: { upload: uploadedImageId["menu-items"] }
    });
    res.status(201).json(withCatalogImage(item, "menu-items"));
  })
);

restaurantRouter.put(
  "/menu/:id",
  validate(idSchema),
  catalogImageUpload,
  validate(menuItemSchema),
  asyncHandler(async (req, res) => {
    const item = await prisma.menuItem.findUnique({
      where: { id: req.validated.params.id },
      include: { restaurant: true }
    });
    if (!item) return res.status(404).json({ message: "Menu item not found." });
    if (req.user.role !== "ADMIN" && item.restaurant.ownerId !== req.user.id) {
      return res.status(403).json({ message: "Forbidden." });
    }

    const updated = await prisma.menuItem.update({
      where: { id: item.id },
      data: {
        name: req.validated.body.name,
        description: req.validated.body.description,
        price: req.validated.body.price,
        category: req.validated.body.category,
        inStock: req.validated.body.inStock,
        upload: req.catalogImage ? { upsert: { create: req.catalogImage, update: req.catalogImage } } : undefined
      },
      include: { upload: uploadedImageId["menu-items"] }
    });
    res.json(withCatalogImage(updated, "menu-items"));
  })
);

restaurantRouter.delete("/menu/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const item = await prisma.menuItem.findUnique({
    where: { id: req.validated.params.id },
    include: { restaurant: true }
  });
  if (!item) return res.status(404).json({ message: "Menu item not found." });
  if (req.user.role !== "ADMIN" && item.restaurant.ownerId !== req.user.id) {
    return res.status(403).json({ message: "Forbidden." });
  }
  await prisma.menuItem.delete({ where: { id: item.id } });
  res.json({ message: "Menu item deleted." });
}));

import express from "express";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { menuImageUpload, restaurantImageUpload } from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";
import { idSchema, menuItemSchema, restaurantSchema, statusSchema } from "../validation/schemas.js";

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
    include: { menuItems: true }
  });
  res.json(restaurants);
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

restaurantRouter.put("/:id", validate(idSchema), restaurantImageUpload.single("image"), validate(restaurantSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });

  const updated = await prisma.restaurant.update({
    where: { id: restaurant.id },
    data: {
      name: req.validated.body.name,
      description: req.validated.body.description,
      openingHours: req.validated.body.openingHours,
      image: req.file?.path || restaurant.image
    }
  });
  res.json(updated);
}));

restaurantRouter.delete("/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });
  await prisma.restaurant.delete({ where: { id: restaurant.id } });
  res.json({ message: "Restaurant deleted." });
}));

restaurantRouter.get("/:id/orders", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurant = await ownedRestaurant(req, req.validated.params.id);
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });
  if (restaurant === false) return res.status(403).json({ message: "Forbidden." });
  const orders = await prisma.foodOrder.findMany({
    where: { restaurantId: restaurant.id },
    include: { items: { include: { menuItem: true } } },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json(orders);
}));

restaurantRouter.patch("/orders/:id/status", validate(statusSchema), asyncHandler(async (req, res) => {
  const order = await prisma.foodOrder.findUnique({
    where: { id: req.validated.params.id },
    include: { restaurant: true }
  });
  if (!order) return res.status(404).json({ message: "Order not found." });
  if (req.user.role !== "ADMIN" && order.restaurant.ownerId !== req.user.id) {
    return res.status(403).json({ message: "Forbidden." });
  }
  if (!["PENDING", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED"].includes(req.validated.body.status)) {
    return res.status(400).json({ message: "Invalid order status." });
  }
  const updated = await prisma.foodOrder.update({
    where: { id: order.id },
    data: { status: req.validated.body.status }
  });
  res.json(updated);
}));

restaurantRouter.post(
  "/:id/menu",
  validate(idSchema),
  menuImageUpload.single("image"),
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
        image: req.file?.path || null
      }
    });
    res.status(201).json(item);
  })
);

restaurantRouter.put(
  "/menu/:id",
  validate(idSchema),
  menuImageUpload.single("image"),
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
        image: req.file?.path || item.image
      }
    });
    res.json(updated);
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

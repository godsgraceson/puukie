import express from "express";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { idSchema, orderSchema, rideMessageSchema, rideSchema } from "../validation/schemas.js";

export const studentRouter = express.Router();

studentRouter.get("/restaurants", asyncHandler(async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { menuItems: true } } }
  });
  res.json(restaurants);
}));

studentRouter.get("/restaurants/:id/menu", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurantId = req.validated.params.id;
  const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });

  const menu = await prisma.menuItem.findMany({
    where: { restaurantId },
    orderBy: [{ category: "asc" }, { name: "asc" }]
  });
  res.json({ restaurant, menu });
}));

studentRouter.post("/orders", validate(orderSchema), asyncHandler(async (req, res) => {
  const { restaurantId, studentName, studentPhone, deliveryLocation, instructions, items } = req.validated.body;
  const itemIds = items.map((item) => item.menuItemId);
  const menuItems = await prisma.menuItem.findMany({
    where: { id: { in: itemIds }, restaurantId }
  });

  if (menuItems.length !== itemIds.length) {
    return res.status(400).json({ message: "One or more menu items are invalid." });
  }
  if (menuItems.some((item) => !item.inStock)) {
    return res.status(400).json({ message: "One or more menu items are out of stock." });
  }

  const menuById = new Map(menuItems.map((item) => [item.id, item]));
  const order = await prisma.foodOrder.create({
    data: {
      restaurantId,
      studentName,
      studentPhone,
      deliveryLocation,
      instructions,
      items: {
        create: items.map((item) => ({
          menuItemId: item.menuItemId,
          quantity: item.quantity,
          price: menuById.get(item.menuItemId).price
        }))
      }
    },
    include: { items: { include: { menuItem: true } }, restaurant: true }
  });

  res.status(201).json(order);
}));

studentRouter.get("/available-riders", asyncHandler(async (_req, res) => {
  const riders = await prisma.riderProfile.findMany({
    where: { approvalStatus: "APPROVED", availability: true },
    include: { user: { select: { name: true, phone: true } } },
    orderBy: { user: { name: "asc" } }
  });
  res.json(riders);
}));

studentRouter.post("/rides", validate(rideSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.create({ data: req.validated.body });
  res.status(201).json(ride);
}));

studentRouter.get("/rides/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({
    where: { id: req.validated.params.id },
    include: {
      assignedRider: { include: { user: { select: { name: true, phone: true } } } },
      messages: { orderBy: { createdAt: "asc" } }
    }
  });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  res.json(ride);
}));

studentRouter.get("/rides/:id/messages", validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  if (ride.status !== "ACCEPTED" && ride.status !== "COMPLETED") {
    return res.status(400).json({ message: "Chat is available after a rider accepts the ride." });
  }
  const messages = await prisma.rideMessage.findMany({
    where: { rideId: ride.id },
    orderBy: { createdAt: "asc" },
    take: 100
  });
  res.json(messages);
}));

studentRouter.post("/rides/:id/messages", validate(rideMessageSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  if (ride.status !== "ACCEPTED") {
    return res.status(400).json({ message: "Chat is available after a rider accepts the ride." });
  }
  const message = await prisma.rideMessage.create({
    data: {
      rideId: ride.id,
      sender: req.validated.body.sender,
      message: req.validated.body.message
    }
  });
  res.status(201).json(message);
}));

studentRouter.delete("/rides/:id", validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  if (ride.status !== "PENDING") {
    return res.status(400).json({ message: "Only pending rides can be cancelled by students." });
  }
  await prisma.rideRequest.update({
    where: { id: ride.id },
    data: { status: "CANCELLED" }
  });
  res.json({ message: "Ride cancelled." });
}));

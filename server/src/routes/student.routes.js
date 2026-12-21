import express from "express";
import rateLimit from "express-rate-limit";
import { createHash, randomUUID } from "node:crypto";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { uploadedImageId, withCatalogImage } from "../utils/catalog.js";
import { availableRider, FOOD_DELIVERY_FEE, guestOrderSelect, orderTotals, placeFoodOrder } from "../services/food-orders.js";
import { idSchema, orderSchema, rideMessageSchema, rideSchema } from "../validation/schemas.js";

import { checkoutLink, gatewayMode, reconcilePayment } from "../services/payments.js";

export const studentRouter = express.Router();

const submitLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 24,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many bookings. Try again in a few minutes." }
});

const publicRestaurant = {
  id: true, name: true, description: true, openingHours: true, image: true, sourceUrl: true, ownerId: true,
  upload: uploadedImageId.restaurants
};
function serializeRestaurant({ ownerId, ...restaurant }) {
  return { ...withCatalogImage(restaurant, "restaurants"), acceptsOrders: ownerId !== null };
}

const publicRide = {
  id: true, status: true, createdAt: true, pickupLocation: true, destination: true,
  assignedRider: { select: { vehicleName: true, vehicleRegisterNo: true, user: { select: { name: true, phone: true } } } },
  messages: { orderBy: { id: "desc" }, take: 100 }
};

function accessHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function guestAccess(req, res, next) {
  const token = req.get("X-Booking-Token");
  if (!token || !/^[a-z0-9_-]{32,80}$/i.test(token)) {
    return res.status(404).json({ message: "Booking not found." });
  }
  req.bookingHash = accessHash(token);
  next();
}

function orderedRide(ride) {
  return { ...ride, messages: ride.messages.slice().reverse() };
}

studentRouter.get("/restaurants", asyncHandler(async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    where: { archived: false },
    orderBy: { name: "asc" },
    select: { ...publicRestaurant, _count: { select: { menuItems: true } } }
  });
  res.json(restaurants.map(serializeRestaurant));
}));

studentRouter.get("/restaurants/:id/menu", validate(idSchema), asyncHandler(async (req, res) => {
  const restaurantId = req.validated.params.id;
  const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurantId, archived: false }, select: publicRestaurant });
  if (!restaurant) return res.status(404).json({ message: "Restaurant not found." });

  const menu = await prisma.menuItem.findMany({
    where: { restaurantId },
    include: { upload: uploadedImageId["menu-items"] },
    orderBy: [{ category: "asc" }, { name: "asc" }]
  });
  res.json({
    restaurant: serializeRestaurant(restaurant),
    menu: menu.map((item) => withCatalogImage(item, "menu-items")),
    deliveryFee: FOOD_DELIVERY_FEE,
    onlinePaymentMode: gatewayMode()
  });
}));

studentRouter.post("/orders", submitLimit, validate(orderSchema), asyncHandler(async (req, res) => {
  const { status, order } = await placeFoodOrder(req.validated.body);
  res.status(status).json(order);
}));

studentRouter.post("/orders/:id/checkout", guestAccess, submitLimit, validate(idSchema), async (req, res) => {
  res.json(await checkoutLink(req.validated.params.id, req.bookingHash));
});

studentRouter.post("/orders/:id/payment/sync", guestAccess, submitLimit, validate(idSchema), async (req, res) => {
  res.json({ status: await reconcilePayment(req.validated.params.id, req.bookingHash) });
});

studentRouter.get("/orders/:id", guestAccess, validate(idSchema), asyncHandler(async (req, res) => {
  const order = await prisma.foodOrder.findUnique({
    where: { id: req.validated.params.id, accessHash: req.bookingHash }, select: guestOrderSelect
  });
  if (!order) return res.status(404).json({ message: "Order not found." });
  res.json(orderTotals(order));
}));

studentRouter.get("/available-riders", asyncHandler(async (_req, res) => {
  const riders = await prisma.riderProfile.findMany({
    where: availableRider,
    select: { id: true, vehicleName: true, user: { select: { name: true } } },
    orderBy: { user: { name: "asc" } }
  });
  res.json(riders);
}));

studentRouter.post("/rides", submitLimit, validate(rideSchema), asyncHandler(async (req, res) => {
  const { requestToken = randomUUID(), ...details } = req.validated.body;
  const hash = accessHash(requestToken);
  const ride = await prisma.rideRequest.upsert({
    where: { accessHash: hash },
    create: { ...details, accessHash: hash },
    update: { accessHash: hash },
    select: publicRide
  }).catch(async (error) => {
    if (error.code !== "P2002") throw error;
    return prisma.rideRequest.findUniqueOrThrow({ where: { accessHash: hash }, select: publicRide });
  });
  res.status(201).json({ ...orderedRide(ride), bookingToken: requestToken });
}));

studentRouter.get("/rides/:id", guestAccess, validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({
    where: { id: req.validated.params.id, accessHash: req.bookingHash }, select: publicRide
  });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  res.json(orderedRide(ride));
}));

studentRouter.get("/rides/:id/messages", guestAccess, validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({
    where: { id: req.validated.params.id, accessHash: req.bookingHash }, select: publicRide
  });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  if (!["ACCEPTED", "COMPLETED"].includes(ride.status)) {
    return res.status(409).json({ message: "Chat opens when a rider accepts the ride." });
  }
  res.json(orderedRide(ride).messages);
}));

studentRouter.post("/rides/:id/messages", guestAccess, validate(rideMessageSchema), asyncHandler(async (req, res) => {
  const rideId = req.validated.params.id;
  const message = await prisma.$transaction(async (tx) => {
    const ride = await tx.rideRequest.findUnique({
      where: { id: rideId, accessHash: req.bookingHash, status: "ACCEPTED" }, select: { id: true }
    });
    if (!ride) return null;
    return tx.rideMessage.create({ data: { rideId, sender: "STUDENT", message: req.validated.body.message } });
  }, { isolationLevel: "Serializable" });
  if (!message) return res.status(404).json({ message: "Active ride not found." });
  res.status(201).json(message);
}));

studentRouter.delete("/rides/:id", guestAccess, validate(idSchema), asyncHandler(async (req, res) => {
  const where = { id: req.validated.params.id, accessHash: req.bookingHash };
  const { count } = await prisma.rideRequest.updateMany({ where: { ...where, status: "PENDING" }, data: { status: "CANCELLED" } });
  if (count) return res.json({ message: "Ride cancelled." });
  const ride = await prisma.rideRequest.findUnique({ where, select: { status: true } });
  if (ride?.status === "CANCELLED") return res.json({ message: "Ride cancelled." });
  if (!ride) return res.status(404).json({ message: "Ride request not found." });
  res.status(409).json({ message: "Only pending rides can be cancelled." });
}));

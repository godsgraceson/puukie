import express from "express";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { availableRider, changeDeliveryStatus, claimDelivery, listDeliveries } from "../services/food-orders.js";
import { availabilitySchema, deliveryStatusSchema, idSchema, rideMessageSchema } from "../validation/schemas.js";

export const riderRouter = express.Router();

riderRouter.use(authenticate, authorize("RIDER"), asyncHandler(async (req, res, next) => {
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: req.user.id },
    include: { user: { select: { id: true, name: true, email: true, phone: true } } }
  });
  if (profile?.approvalStatus !== "APPROVED") {
    return res.status(403).json({ message: "Approved rider profile required." });
  }
  req.rider = profile;
  next();
}));

riderRouter.get("/me", (req, res) => res.json(req.rider));

riderRouter.put("/availability", validate(availabilitySchema), asyncHandler(async (req, res) => {
  const updated = await prisma.riderProfile.update({
    where: { id: req.rider.id }, data: { availability: req.validated.body.availability }
  });
  res.json(updated);
}));

riderRouter.get("/deliveries", asyncHandler(async (req, res) => {
  res.json(await listDeliveries(req.rider.id));
}));

riderRouter.post("/deliveries/:id/claim", validate(idSchema), asyncHandler(async (req, res) => {
  res.json(await claimDelivery(req.validated.params.id, req.rider.id));
}));

riderRouter.patch("/deliveries/:id/status", validate(deliveryStatusSchema), asyncHandler(async (req, res) => {
  const { status, cashCollected } = req.validated.body;
  res.json(await changeDeliveryStatus(req.validated.params.id, req.rider.id, status, req.user.id, cashCollected));
}));

riderRouter.get("/ride-requests", asyncHandler(async (_req, res) => {
  const requests = await prisma.rideRequest.findMany({
    where: { status: "PENDING" },
    select: { id: true, studentName: true, pickupLocation: true, destination: true },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json(requests);
}));

riderRouter.get("/ride-history", asyncHandler(async (req, res) => {
  const history = await prisma.rideRequest.findMany({
    where: { assignedRiderId: req.rider.id, status: { in: ["ACCEPTED", "COMPLETED", "REJECTED"] } },
    omit: { accessHash: true },
    include: { messages: { orderBy: { id: "desc" }, take: 100 } },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json(history.map((ride) => ({ ...ride, messages: ride.messages.reverse() })));
}));

riderRouter.post("/rides/:id/accept", validate(idSchema), asyncHandler(async (req, res) => {
  const rideId = req.validated.params.id;
  const riderId = req.rider.id;
  const ride = await prisma.$transaction(async (tx) => {
    const existing = await tx.rideRequest.findFirst({
      where: { assignedRiderId: riderId, status: "ACCEPTED" }, select: { id: true }
    });
    if (existing) return existing.id === rideId ? existing : null;
    const available = await tx.riderProfile.findFirst({ where: { id: riderId, ...availableRider }, select: { id: true } });
    if (!available) return null;
    const { count } = await tx.rideRequest.updateMany({
      where: { id: rideId, status: "PENDING", assignedRiderId: null },
      data: { assignedRiderId: riderId, status: "ACCEPTED" }
    });
    return count ? { id: rideId } : null;
  }, { isolationLevel: "Serializable" });
  if (!ride) return res.status(409).json({ message: "This ride is unavailable. Go online and finish any active job before accepting." });
  res.json({ id: ride.id, status: "ACCEPTED" });
}));

riderRouter.post("/rides/:id/reject", validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({
    where: { id: req.validated.params.id, status: "PENDING" }, select: { id: true }
  });
  if (!ride) return res.status(409).json({ message: "Ride is no longer available." });
  res.json({ message: "Ride request skipped." });
}));

riderRouter.post("/rides/:id/messages", validate(rideMessageSchema), asyncHandler(async (req, res) => {
  const rideId = req.validated.params.id;
  const message = await prisma.$transaction(async (tx) => {
    const ride = await tx.rideRequest.findUnique({
      where: { id: rideId, status: "ACCEPTED", assignedRiderId: req.rider.id }, select: { id: true }
    });
    if (!ride) return null;
    return tx.rideMessage.create({ data: { rideId, sender: "RIDER", message: req.validated.body.message } });
  }, { isolationLevel: "Serializable" });
  if (!message) return res.status(404).json({ message: "Active ride not found." });
  res.status(201).json(message);
}));

riderRouter.post("/rides/:id/complete", validate(idSchema), asyncHandler(async (req, res) => {
  const id = req.validated.params.id;
  const ride = await prisma.rideRequest.findUnique({
    where: { id, assignedRiderId: req.rider.id }, select: { status: true }
  });
  if (ride?.status === "COMPLETED") return res.json({ id, status: "COMPLETED" });
  const { count } = await prisma.rideRequest.updateMany({
    where: { id, assignedRiderId: req.rider.id, status: "ACCEPTED" }, data: { status: "COMPLETED" }
  });
  if (!count) return res.status(409).json({ message: "Only your accepted rides can be completed." });
  res.json({ id, status: "COMPLETED" });
}));

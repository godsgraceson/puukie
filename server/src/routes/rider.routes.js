import express from "express";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate, authorize } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { availabilitySchema, idSchema } from "../validation/schemas.js";

export const riderRouter = express.Router();

riderRouter.use(authenticate, authorize("RIDER"));

async function getRiderProfile(req) {
  return prisma.riderProfile.findUnique({ where: { userId: req.user.id } });
}

riderRouter.get("/me", asyncHandler(async (req, res) => {
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: req.user.id },
    include: { user: { select: { id: true, name: true, email: true, phone: true } } }
  });
  res.json(profile);
}));

riderRouter.put("/availability", validate(availabilitySchema), asyncHandler(async (req, res) => {
  const profile = await getRiderProfile(req);
  if (!profile) return res.status(404).json({ message: "Rider profile not found." });

  const updated = await prisma.riderProfile.update({
    where: { id: profile.id },
    data: { availability: req.validated.body.availability }
  });
  res.json(updated);
}));

riderRouter.get("/ride-requests", asyncHandler(async (_req, res) => {
  const requests = await prisma.rideRequest.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "desc" }
  });
  res.json(requests);
}));

riderRouter.get("/ride-history", asyncHandler(async (req, res) => {
  const profile = await getRiderProfile(req);
  const history = await prisma.rideRequest.findMany({
    where: { assignedRiderId: profile?.id, status: { in: ["ACCEPTED", "COMPLETED", "REJECTED"] } },
    include: { messages: { orderBy: { createdAt: "asc" } } },
    orderBy: { createdAt: "desc" }
  });
  res.json(history);
}));

riderRouter.post("/rides/:id/accept", validate(idSchema), asyncHandler(async (req, res) => {
  const profile = await getRiderProfile(req);
  if (!profile || profile.approvalStatus !== "APPROVED") {
    return res.status(403).json({ message: "Approved rider profile required." });
  }
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride || ride.status !== "PENDING") {
    return res.status(400).json({ message: "Ride is no longer available." });
  }

  const updated = await prisma.rideRequest.update({
    where: { id: ride.id },
    data: { status: "ACCEPTED", assignedRiderId: profile.id },
    include: {
      assignedRider: { include: { user: { select: { name: true, phone: true } } } },
      messages: { orderBy: { createdAt: "asc" } }
    }
  });
  res.json(updated);
}));

riderRouter.post("/rides/:id/reject", validate(idSchema), asyncHandler(async (req, res) => {
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride || ride.status !== "PENDING") {
    return res.status(400).json({ message: "Ride is no longer available." });
  }
  res.json({ message: "Ride request hidden for now. It remains available to other riders." });
}));

riderRouter.post("/rides/:id/complete", validate(idSchema), asyncHandler(async (req, res) => {
  const profile = await getRiderProfile(req);
  const ride = await prisma.rideRequest.findUnique({ where: { id: req.validated.params.id } });
  if (!ride || ride.assignedRiderId !== profile?.id || ride.status !== "ACCEPTED") {
    return res.status(400).json({ message: "Only your accepted rides can be completed." });
  }
  const updated = await prisma.rideRequest.update({
    where: { id: ride.id },
    data: { status: "COMPLETED" }
  });
  res.json(updated);
}));

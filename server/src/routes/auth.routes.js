import express from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { prisma } from "../prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { signToken } from "../utils/tokens.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, riderRegistrationSchema } from "../validation/schemas.js";

export const authRouter = express.Router();
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 16,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again in a few minutes." }
});

authRouter.post("/login", authLimit, validate(loginSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    include: { riderProfile: true, restaurants: true }
  });

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).json({ message: "Invalid email or password." });
  }

  if (user.role === "RIDER" && user.riderProfile?.approvalStatus !== "APPROVED") {
    return res.status(403).json({ message: "Rider account is not approved yet." });
  }

  const token = signToken(user);
  res.json({
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      restaurantId: user.restaurants[0]?.id || null,
      riderProfileId: user.riderProfile?.id || null
    }
  });
}));

authRouter.post("/logout", (_req, res) => {
  res.json({ message: "Logged out. Remove the token on the client." });
});

authRouter.post(
  "/riders/register",
  authLimit,
  validate(riderRegistrationSchema),
  asyncHandler(async (req, res) => {
    const {
      fullName,
      registerNumber,
      department,
      year,
      phoneNumber,
      emailAddress,
      password,
      vehicleName,
      vehicleRegisterNo,
      gender
    } = req.validated.body;

    const existing = await prisma.user.findUnique({ where: { email: emailAddress } });
    if (existing) return res.status(409).json({ message: "An account with this email already exists." });

    const hashed = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        name: fullName,
        email: emailAddress,
        phone: phoneNumber,
        password: hashed,
        role: "RIDER",
        riderProfile: {
          create: {
            registerNumber,
            department,
            year,
            vehicleName,
            vehicleRegisterNo,
            gender,
            approvalStatus: "PENDING"
          }
        }
      },
      include: { riderProfile: true }
    });

    res.status(201).json({
      message: "Rider registration submitted. Status: Pending Approval.",
      rider: {
        id: user.riderProfile.id,
        name: user.name,
        approvalStatus: user.riderProfile.approvalStatus
      }
    });
  })
);

import express from "express";
import { prisma } from "../prisma.js";
import { validate } from "../middleware/validate.js";
import { idSchema } from "../validation/schemas.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const mediaRouter = express.Router();

function sendImage(model, key) {
  return asyncHandler(async (req, res) => {
    const image = await model.findUnique({ where: { [key]: req.validated.params.id } });
    if (!image) return res.status(404).json({ message: "Image not found." });
    res.type(image.mimeType).set("Cache-Control", "public, max-age=300").send(Buffer.from(image.data));
  });
}

mediaRouter.get("/restaurants/:id", validate(idSchema), sendImage(prisma.restaurantImage, "restaurantId"));
mediaRouter.get("/menu-items/:id", validate(idSchema), sendImage(prisma.menuImage, "menuItemId"));

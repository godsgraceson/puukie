import "dotenv/config";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../src/prisma.js";

const input = z.object({
  ADMIN_NAME: z.string().trim().min(2).max(100),
  ADMIN_EMAIL: z.string().trim().toLowerCase().email(),
  ADMIN_PHONE: z.string().trim().min(7).max(20),
  ADMIN_PASSWORD: z.string().min(12).refine((value) => Buffer.byteLength(value) <= 72)
});

try {
  const parsed = input.safeParse(process.env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join("."));
    throw new Error(`Set valid admin fields: ${fields.join(", ")}. Passwords need at least 12 characters and at most 72 bytes.`);
  }
  const { ADMIN_NAME: name, ADMIN_EMAIL: email, ADMIN_PHONE: phone, ADMIN_PASSWORD: password } = parsed.data;
  const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
  if (existing) throw new Error("That email is already registered.");
  await prisma.user.create({ data: { name, email, phone, password: await bcrypt.hash(password, 12), role: "ADMIN" } });
  console.log(`Admin created for ${email}.`);
} catch (error) {
  console.error(error.code ? "Could not create the admin account." : error.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

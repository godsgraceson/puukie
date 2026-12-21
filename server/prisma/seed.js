import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/prisma.js";
import { importCampusCatalog } from "./catalog/import.js";


async function main() {
  if (process.env.SEED_DEMO !== "true") throw new Error("Set SEED_DEMO=true for a disposable demo database.");
  const password = await bcrypt.hash("password123", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@puukie.local" },
    update: {},
    create: {
      name: "puukie Admin",
      email: "admin@puukie.local",
      phone: "9000000000",
      password,
      role: "ADMIN"
    }
  });

  const riderUser = await prisma.user.upsert({
    where: { email: "rider@puukie.local" },
    update: {},
    create: {
      name: "Arun Rider",
      email: "rider@puukie.local",
      phone: "9000000002",
      password,
      role: "RIDER"
    }
  });

  await prisma.riderProfile.upsert({
    where: { userId: riderUser.id },
    update: { approvalStatus: "APPROVED", availability: true },
    create: {
      userId: riderUser.id,
      registerNumber: "PUU2026001",
      department: "Computer Science",
      year: "3",
      approvalStatus: "APPROVED",
      availability: true,
      vehicleName: "Hero Sprint Bicycle",
      vehicleRegisterNo: "PUU-RIDE-001",
      gender: "Male"
    }
  });

  const catalog = await importCampusCatalog(prisma);
  const owner = await prisma.user.upsert({
    where: { email: "kitchen@puukie.local" },
    update: {},
    create: {
      name: "Test Kitchen Owner", email: "kitchen@puukie.local", phone: "9000000003", password, role: "RESTAURANT"
    }
  });

  await prisma.$transaction(async (tx) => {
    const existing = await tx.restaurant.findFirst({ where: { ownerId: owner.id, name: "puukie Test Kitchen" } });
    if (existing) return;
    await tx.restaurant.create({
      data: {
        ownerId: owner.id,
        name: "puukie Test Kitchen",
        description: "Demo restaurant for testing campus food orders.",
        openingHours: "10:00 AM – 9:00 PM",
        menuItems: { create: [
          { name: "Masala Dosa", description: "", category: "Meals", price: 65 },
          { name: "Lime Soda", description: "", category: "Drinks", price: 25 }
        ] }
      }
    });
  }, { isolationLevel: "Serializable" });
  console.log({ admin: admin.email, restaurant: owner.email, rider: riderUser.email, password: "password123", catalog });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

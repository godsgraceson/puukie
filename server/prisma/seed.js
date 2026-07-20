import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const password = await bcrypt.hash("password123", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@puukie.local" },
    update: {},
    create: {
      name: "Puukie Admin",
      email: "admin@puukie.local",
      phone: "9000000000",
      password,
      role: "ADMIN"
    }
  });

  const owner = await prisma.user.upsert({
    where: { email: "owner@puukie.local" },
    update: {},
    create: {
      name: "Campus Cafe Owner",
      email: "owner@puukie.local",
      phone: "9000000001",
      password,
      role: "RESTAURANT"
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

  const restaurant = await prisma.restaurant.upsert({
    where: { id: 1 },
    update: {},
    create: {
      ownerId: owner.id,
      name: "Campus Cafe",
      description: "Fresh snacks, meals, and drinks near the central block.",
      openingHours: "9:00 AM - 8:00 PM",
      image: null
    }
  });

  const count = await prisma.menuItem.count({ where: { restaurantId: restaurant.id } });
  if (count === 0) {
    await prisma.menuItem.createMany({
      data: [
        {
          restaurantId: restaurant.id,
          name: "Veg Sandwich",
          description: "Grilled sandwich with vegetables and cheese.",
          price: 60,
          category: "Snacks",
          inStock: true
        },
        {
          restaurantId: restaurant.id,
          name: "Lemon Rice",
          description: "Light campus lunch with peanuts and curry leaves.",
          price: 80,
          category: "Meals",
          inStock: true
        },
        {
          restaurantId: restaurant.id,
          name: "Cold Coffee",
          description: "Chilled coffee with milk.",
          price: 50,
          category: "Drinks",
          inStock: false
        }
      ]
    });
  }

  console.log({ admin: admin.email, owner: owner.email, rider: riderUser.email, password: "password123" });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

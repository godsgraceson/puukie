import { z } from "zod";

const idParam = z.object({ id: z.coerce.number().int().positive() });
const phone = z.string().trim().min(7).max(20).regex(/^\+?[\d() -]+$/);
const requestToken = z.string().uuid().optional();
const email = z.string().trim().toLowerCase().email().max(120);
const password = z.string().min(6).max(100);

export const loginSchema = z.object({
  body: z.object({ email, password })
});

export const riderRegistrationSchema = z.object({
  body: z.object({
    fullName: z.string().trim().min(2).max(100),
    registerNumber: z.string().trim().min(2).max(50),
    department: z.string().trim().min(2).max(80),
    year: z.string().trim().min(1).max(20),
    phoneNumber: phone,
    emailAddress: email,
    password: password.min(8).refine((value) => Buffer.byteLength(value) <= 72, "Use a shorter password."),
    vehicleName: z.string().trim().min(2).max(60),
    vehicleRegisterNo: z.string().trim().max(40).optional().transform((value) => value || null),
    gender: z.string().trim().min(2).max(30)
  })
});

export const restaurantSchema = z.object({
  body: z.object({
    ownerId: z.coerce.number().int().positive().optional(),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().min(2).max(500),
    openingHours: z.string().trim().min(2).max(100)
  })
});

export const adminRestaurantSchema = z.object({
  body: z.object({
    catalogId: z.coerce.number().int().positive().optional(),
    ownerName: z.string().trim().min(2).max(100),
    ownerEmail: email,
    ownerPhone: phone,
    ownerPassword: password,
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().min(2).max(500),
    openingHours: z.string().trim().min(2).max(100)
  })
});

export const removeCatalogRestaurantSchema = z.object({
  params: idParam,
  body: z.object({ confirmation: z.string().min(1) })
});

export const menuItemSchema = z.object({
  body: z.object({
    restaurantId: z.coerce.number().int().positive().optional(),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().max(500),
    price: z.coerce.number().positive().max(100000).multipleOf(0.01),
    category: z.string().trim().min(2).max(80),
    inStock: z.union([z.boolean(), z.enum(["true", "false"]).transform((value) => value === "true")]).default(true)
  })
});

export const orderSchema = z.object({
  body: z.object({
    requestToken,
    restaurantId: z.number().int().positive(),
    paymentMethod: z.enum(["COD", "ONLINE"]).default("COD"),
    studentName: z.string().trim().min(2).max(100),
    studentPhone: phone,
    deliveryLocation: z.string().trim().min(2).max(200),
    instructions: z.string().max(500).optional().nullable(),
    items: z.array(z.object({
      menuItemId: z.number().int().positive(),
      quantity: z.number().int().positive().max(20)
    })).min(1).max(50).refine((items) => new Set(items.map((item) => item.menuItemId)).size === items.length, "Send one line per menu item.")
  })
});

export const rideSchema = z.object({
  body: z.object({
    studentName: z.string().trim().min(2).max(100),
    requestToken,
    studentPhone: z.union([phone, z.literal("")]).default(""),
    pickupLocation: z.string().trim().min(2).max(200),
    destination: z.string().trim().min(2).max(200)
  }).refine((ride) => ride.pickupLocation.toLowerCase() !== ride.destination.toLowerCase(), {
    path: ["destination"], message: "Choose a drop-off different from the pickup."
  })
});

export const rideMessageSchema = z.object({
  params: idParam,
  body: z.object({
    message: z.string().trim().min(1).max(500)
  })
});

export const availabilitySchema = z.object({
  body: z.object({ availability: z.boolean() })
});

export const foodOrderStatusSchema = z.object({
  params: idParam,
  body: z.object({
    status: z.enum(["PENDING", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED"]),
    cashCollected: z.boolean().optional()
  })
});

export const deliveryStatusSchema = z.object({
  params: idParam,
  body: z.object({
    status: z.enum(["OUT_FOR_DELIVERY", "DELIVERED"]),
    cashCollected: z.boolean().optional()
  })
});

export const statusSchema = z.object({
  params: idParam,
  body: z.object({
    status: z.enum(["PENDING", "ACCEPTED", "PREPARING", "READY", "DELIVERED", "CANCELLED", "REJECTED", "COMPLETED"])
  })
});

export const idSchema = z.object({ params: idParam });

export const createUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    email,
    phone,
    password,
    role: z.enum(["ADMIN", "RESTAURANT"])
  })
});

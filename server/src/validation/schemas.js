import { z } from "zod";

const idParam = z.object({ id: z.coerce.number().int().positive() });
const phone = z.string().min(7).max(20);
const email = z.string().email().max(120);
const password = z.string().min(6).max(100);

export const loginSchema = z.object({
  body: z.object({ email, password })
});

export const riderRegistrationSchema = z.object({
  body: z.object({
    fullName: z.string().min(2).max(100),
    registerNumber: z.string().min(2).max(50),
    department: z.string().min(2).max(80),
    year: z.string().min(1).max(20),
    phoneNumber: phone,
    emailAddress: email,
    password,
    vehicleName: z.string().min(2).max(60),
    vehicleRegisterNo: z.string().min(2).max(40),
    gender: z.string().min(2).max(30)
  })
});

export const restaurantSchema = z.object({
  body: z.object({
    ownerId: z.coerce.number().int().positive().optional(),
    name: z.string().min(2).max(100),
    description: z.string().min(2).max(500),
    openingHours: z.string().min(2).max(100)
  })
});

export const adminRestaurantSchema = z.object({
  body: z.object({
    ownerName: z.string().min(2).max(100),
    ownerEmail: email,
    ownerPhone: phone,
    ownerPassword: password,
    name: z.string().min(2).max(100),
    description: z.string().min(2).max(500),
    openingHours: z.string().min(2).max(100)
  })
});

export const menuItemSchema = z.object({
  body: z.object({
    restaurantId: z.coerce.number().int().positive().optional(),
    name: z.string().min(2).max(100),
    description: z.string().min(2).max(500),
    price: z.coerce.number().positive(),
    category: z.string().min(2).max(80),
    inStock: z.coerce.boolean().default(true)
  })
});

export const orderSchema = z.object({
  body: z.object({
    restaurantId: z.number().int().positive(),
    studentName: z.string().min(2).max(100),
    studentPhone: phone,
    deliveryLocation: z.string().min(2).max(200),
    instructions: z.string().max(500).optional().nullable(),
    items: z.array(z.object({
      menuItemId: z.number().int().positive(),
      quantity: z.number().int().positive().max(20)
    })).min(1)
  })
});

export const rideSchema = z.object({
  body: z.object({
    studentName: z.string().min(2).max(100),
    studentPhone: z.string().max(20).optional().default(""),
    pickupLocation: z.string().min(2).max(200),
    destination: z.string().min(2).max(200)
  })
});

export const rideMessageSchema = z.object({
  params: idParam,
  body: z.object({
    sender: z.enum(["STUDENT", "RIDER"]),
    message: z.string().min(1).max(500)
  })
});

export const availabilitySchema = z.object({
  body: z.object({ availability: z.boolean() })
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
    name: z.string().min(2).max(100),
    email,
    phone,
    password,
    role: z.enum(["ADMIN", "RESTAURANT"])
  })
});

import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { prisma } from "../src/prisma.js";

const tables = [
  ["User", "user"],
  ["RiderProfile", "riderProfile"],
  ["Restaurant", "restaurant"],
  ["MenuItem", "menuItem"],
  ["FoodOrder", "foodOrder"],
  ["FoodOrderItem", "foodOrderItem"],
  ["RideRequest", "rideRequest"],
  ["RideMessage", "rideMessage"]
];

const types = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const [source, uploadDir = "./uploads"] = process.argv.slice(2);

async function copyImage(tx, model, row) {
  const collection = model === "restaurant" ? "restaurants" : "menu-items";
  const prefix = new RegExp(`^/?uploads/${collection}/[^/]+$`);
  if (!row.image || !prefix.test(row.image)) return;
  const basename = path.basename(row.image);
  const mimeType = types[path.extname(basename).toLowerCase()];
  if (!mimeType) return;
  const data = await readFile(path.resolve(uploadDir, collection, basename));
  const imageModel = model === "restaurant" ? tx.restaurantImage : tx.menuImage;
  const key = model === "restaurant" ? "restaurantId" : "menuItemId";
  await imageModel.create({ data: { [key]: row.id, mimeType, data } });
}

let sqlite;
try {
  if (!source) throw new Error("Supply a path to the original SQLite database.");
  sqlite = new DatabaseSync(source, { readOnly: true });
  await prisma.$transaction(async (tx) => {
    for (const [, model] of tables) {
      if (await tx[model].count()) throw new Error("The target needs to be empty. Use a fresh PostgreSQL database.");
    }
    for (const [table, model] of tables) {
      const rows = sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all();
      for (const row of rows) {
        if (row.createdAt !== undefined) {
          const value = row.createdAt;
          row.createdAt = new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value);
        }
        if (row.availability !== undefined) row.availability = Boolean(row.availability);
        if (row.inStock !== undefined) row.inStock = Boolean(row.inStock);
        await tx[model].create({ data: row });
        if (model === "restaurant" || model === "menuItem") await copyImage(tx, model, row);
      }
      await tx.$queryRawUnsafe(`SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE(MAX(id), 1), COUNT(*) > 0)::text FROM "${table}"`);
      console.log(`${table}: ${rows.length} rows`);
    }
  }, { timeout: 120000, isolationLevel: "Serializable" });
  console.log("SQLite import committed.");
} catch (error) {
  console.error(error.code ? `Import failed (${error.code}). Check the source and database settings.` : error.message);
  process.exitCode = 1;
} finally {
  sqlite?.close();
  await prisma.$disconnect();
}

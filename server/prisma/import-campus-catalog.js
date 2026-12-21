import "dotenv/config";
import { prisma } from "../src/prisma.js";
import { importCampusCatalog } from "./catalog/import.js";

try {
  const { listed, imported, items } = await importCampusCatalog(prisma);
  console.log(`Pondicherry University catalog: ${listed} restaurants in the snapshot, ${imported} restaurants and ${items} menu items added.`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

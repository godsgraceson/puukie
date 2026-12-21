import { readFile } from "node:fs/promises";
import { z } from "zod";

const dishFields = [z.string().min(1), z.number().nonnegative().nullable(), z.boolean()];
const choices = z.array(z.tuple([z.string().min(1), z.number().nonnegative()]));
const dishLine = z.union([z.tuple(dishFields), z.tuple([...dishFields, choices])]);

const campusMenu = z.object({
  campus: z.literal("Pondicherry University"),
  capturedOn: z.iso.date(),
  restaurants: z.array(z.object({
    name: z.string().min(1),
    cuisine: z.string().min(1),
    sourceUrl: z.string().regex(/^https:\/\/pumato\.online\/restaurant\/\?id=\d+$/),
    categories: z.array(z.object({
      name: z.string().min(1),
      dishes: z.array(dishLine).min(1)
    })).min(1)
  })).min(1)
});

const snapshot = new URL("./pondicherry-university.json", import.meta.url);

export async function importCampusCatalog(prisma) {
  const { restaurants } = campusMenu.parse(JSON.parse(await readFile(snapshot, "utf8")));
  let imported = 0;
  let items = 0;

  await prisma.$transaction(async (tx) => {
    for (const restaurant of restaurants) {
      const data = {
        name: restaurant.name,
        description: restaurant.cuisine,
        openingHours: "Hours not listed",
        sourceUrl: restaurant.sourceUrl
      };
      const dishes = restaurant.categories.flatMap(({ name: category, dishes }) => dishes.map(([name, price, inStock, options]) => ({
        name, price, category, inStock,
        description: options?.length
          ? `Listed options · ${options.map(([label, optionPrice]) => `${label} ₹${optionPrice}`).join(" · ")}`
          : ""
      })));
      const result = await tx.restaurant.createMany({ data, skipDuplicates: true });
      if (result.count === 0) continue;

      const saved = await tx.restaurant.findUniqueOrThrow({
        where: { sourceUrl: restaurant.sourceUrl }, select: { id: true }
      });
      await tx.menuItem.createMany({ data: dishes.map((dish) => ({ ...dish, restaurantId: saved.id })) });
      imported += 1;
      items += dishes.length;
    }

    await tx.restaurant.updateMany({
      where: {
        sourceUrl: null,
        archived: false,
        owner: { email: "owner@puukie.local" },
        OR: [
          { name: "Campus Cafe (demo)", description: "A sample menu of snacks, meals, and drinks for testing campus delivery." },
          { name: "Campus Cafe", description: "Fresh snacks, meals, and drinks near the central block." }
        ]
      },
      data: { archived: true }
    });
  }, { timeout: 30000 });

  return { listed: restaurants.length, imported, items };
}

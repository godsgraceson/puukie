ALTER TABLE "FoodOrder" ADD COLUMN "requestFingerprint" TEXT,
ADD COLUMN "assignedRiderId" INTEGER;

ALTER TABLE "FoodOrderItem" ADD COLUMN "itemName" TEXT;
UPDATE "FoodOrderItem" AS line SET "itemName" = item.name
FROM "MenuItem" AS item WHERE item.id = line."menuItemId";

ALTER TABLE "FoodOrder" ADD CONSTRAINT "FoodOrder_assignedRiderId_fkey"
FOREIGN KEY ("assignedRiderId") REFERENCES "RiderProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "FoodOrder_status_assignedRiderId_createdAt_idx"
ON "FoodOrder"("status", "assignedRiderId", "createdAt");
CREATE INDEX "FoodOrder_assignedRiderId_createdAt_idx"
ON "FoodOrder"("assignedRiderId", "createdAt");

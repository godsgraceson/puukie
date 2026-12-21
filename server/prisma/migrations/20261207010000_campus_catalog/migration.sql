ALTER TABLE "Restaurant"
  ALTER COLUMN "ownerId" DROP NOT NULL,
  ADD COLUMN "sourceUrl" TEXT,
  ADD COLUMN "archived" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "Restaurant_sourceUrl_key" ON "Restaurant"("sourceUrl");

ALTER TABLE "MenuItem" ALTER COLUMN "price" DROP NOT NULL;

-- Existing orders predate payment tracking. Only new checkouts get a Payment.
CREATE TABLE "Payment" (
    "orderId" INTEGER PRIMARY KEY REFERENCES "FoodOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "method" TEXT NOT NULL CHECK ("method" IN ('COD', 'ONLINE')),
    "status" TEXT NOT NULL CHECK ("status" IN ('DUE','PENDING','PAID','CANCELLED','EXPIRED','REFUND_PENDING','REFUNDED','REVIEW')),
    "amountPaise" BIGINT NOT NULL CHECK ("amountPaise" > 0),
    "reference" TEXT NOT NULL UNIQUE,
    "gatewayMode" TEXT,
    "linkId" TEXT UNIQUE,
    "gatewayPaymentId" TEXT UNIQUE,
    "refundId" TEXT UNIQUE,
    "collectedBy" INTEGER,
    "paidAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "Payment_status_updatedAt_idx" ON "Payment"("status", "updatedAt");

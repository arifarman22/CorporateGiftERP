-- Purchase VAT, sample price in the quotation, AIT, direct orders, order release and order advances.
ALTER TABLE "GiftInquiryItem" ADD COLUMN "purchaseVatPct" DECIMAL(5,2);
ALTER TABLE "GiftSample" ADD COLUMN "addToPrice" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "GiftQuotation" ADD COLUMN "aitPct" DECIMAL(5,2);
ALTER TABLE "GiftQuotationItem" ADD COLUMN "sampleCost" DECIMAL(18,4) NOT NULL DEFAULT 0;
ALTER TABLE "GiftOrderItem" ADD COLUMN "estSampleCost" DECIMAL(18,4) NOT NULL DEFAULT 0;

ALTER TABLE "GiftOrder" ADD COLUMN "aitPct" DECIMAL(5,2),
ADD COLUMN "ownerId" TEXT,
ADD COLUMN "ownerName" TEXT,
ADD COLUMN "releasedAt" TIMESTAMP(3),
ADD COLUMN "releasedBy" TEXT;

ALTER TABLE "CustomerReceipt" ADD COLUMN "giftOrderId" TEXT;
CREATE INDEX "CustomerReceipt_giftOrderId_idx" ON "CustomerReceipt"("giftOrderId");
ALTER TABLE "CustomerReceipt" ADD CONSTRAINT "CustomerReceipt_giftOrderId_fkey" FOREIGN KEY ("giftOrderId") REFERENCES "GiftOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Orders so far keep the employee of their inquiry, and work on them goes on without a release.
UPDATE "GiftOrder" o SET "ownerId" = i."ownerId", "ownerName" = i."ownerName" FROM "GiftInquiry" i WHERE i."id" = o."inquiryId";
UPDATE "GiftOrder" SET "releasedAt" = "createdAt", "releasedBy" = 'Before release was introduced';

-- Customer numbers become six digits: CUS-00001 is now 100001.
UPDATE "Customer" SET "code" = (100000 + substring("code" from 5)::int)::text WHERE "code" ~ '^CUS-[0-9]{1,5}$';

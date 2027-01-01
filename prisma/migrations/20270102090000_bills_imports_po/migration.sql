-- Supplier types. Existing suppliers keep their number; those abroad become "imported".
CREATE TYPE "SupplierType" AS ENUM ('LOCAL', 'IMPORTED');
ALTER TABLE "Supplier" ADD COLUMN "type" "SupplierType" NOT NULL DEFAULT 'LOCAL';
UPDATE "Supplier" SET "type" = 'IMPORTED' WHERE TRIM(COALESCE("country", '')) <> '' AND LOWER(TRIM("country")) NOT IN ('bangladesh', 'bd');

-- Costs of bringing imported goods in, and the day of the price.
ALTER TABLE "GiftSupplierOffer" ADD COLUMN "offerDate" DATE,
ADD COLUMN "importCosts" JSONB,
ADD COLUMN "importCost" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- Quotation: markup first, and the choice to print the prices without VAT.
ALTER TABLE "GiftQuotation" ALTER COLUMN "pricingMethod" SET DEFAULT 'MARKUP',
ADD COLUMN "showVat" BOOLEAN NOT NULL DEFAULT true;

-- The usual profit is 20% from now on. The old standard value and an empty one (0) are replaced, not another one chosen by the user.
UPDATE "Setting" SET "value" = jsonb_set("value"::jsonb, '{defaultMarginPct}', '20') WHERE "key" = 'gifts' AND ("value"::jsonb ->> 'defaultMarginPct') IN ('25', '0');

-- The bill of an invoice and its submission to the customer.
CREATE TYPE "BillMethod" AS ENUM ('BY_HAND', 'COURIER', 'EMAIL', 'PORTAL');
ALTER TABLE "GiftInvoice" ADD COLUMN "billNo" TEXT,
ADD COLUMN "billDate" DATE,
ADD COLUMN "billAttention" TEXT,
ADD COLUMN "billNotes" TEXT,
ADD COLUMN "billSubmittedAt" DATE,
ADD COLUMN "billMethod" "BillMethod",
ADD COLUMN "billSubmittedBy" TEXT,
ADD COLUMN "billReceivedBy" TEXT,
ADD COLUMN "billReference" TEXT;
CREATE UNIQUE INDEX "GiftInvoice_billNo_key" ON "GiftInvoice"("billNo");

-- The purchase order on paper: requisition, place of delivery, conditions, VAT, discount and transport.
ALTER TABLE "PurchaseOrder" ADD COLUMN "prNo" TEXT,
ADD COLUMN "prDate" DATE,
ADD COLUMN "deliveryPlace" TEXT,
ADD COLUMN "partialDelivery" TEXT,
ADD COLUMN "paymentTerms" TEXT,
ADD COLUMN "tolerance" TEXT,
ADD COLUMN "taxTerms" TEXT,
ADD COLUMN "otherCondition" TEXT,
ADD COLUMN "cc" TEXT,
ADD COLUMN "vatPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN "transportCharge" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "PurchaseOrderItem" ADD COLUMN "spec" TEXT,
ADD COLUMN "packSize" TEXT;

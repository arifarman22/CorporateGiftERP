-- Own companies: every inquiry, quotation, order, purchase order, invoice and receipt belongs to one.

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "registeredAddress" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "binNo" TEXT,
    "logoUrl" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Company_code_key" ON "Company"("code");

-- Data: the company in Settings becomes the first one; its details move here.
INSERT INTO "Company" ("id", "code", "name", "address", "registeredAddress", "phone", "email", "binNo", "isDefault", "updatedAt")
SELECT gen_random_uuid()::TEXT, 'PL', COALESCE(NULLIF(trim(s."value"->>'name'), ''), 'Pharma Logics'), s."value"->>'address', s."value"->>'registeredAddress', s."value"->>'phone', s."value"->>'email', s."value"->>'binNo', true, CURRENT_TIMESTAMP
FROM (SELECT 1) one LEFT JOIN "Setting" s ON s."key" = 'company';
DELETE FROM "Setting" WHERE "key" = 'company';

INSERT INTO "Company" ("id", "code", "name", "updatedAt") VALUES
    (gen_random_uuid()::TEXT, 'EH', 'Exim Hut', CURRENT_TIMESTAMP),
    (gen_random_uuid()::TEXT, 'EE', 'Explore Enterprise', CURRENT_TIMESTAMP),
    (gen_random_uuid()::TEXT, 'HI', 'Haque International', CURRENT_TIMESTAMP);

-- AlterTable: everything so far was done by the first company.
ALTER TABLE "GiftInquiry" ADD COLUMN "companyId" TEXT;
ALTER TABLE "GiftQuotation" ADD COLUMN "companyId" TEXT;
ALTER TABLE "GiftOrder" ADD COLUMN "companyId" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "companyId" TEXT;
ALTER TABLE "GiftInvoice" ADD COLUMN "companyId" TEXT;
ALTER TABLE "CustomerReceipt" ADD COLUMN "companyId" TEXT;

UPDATE "GiftInquiry" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");
UPDATE "GiftQuotation" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");
UPDATE "GiftOrder" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");
UPDATE "PurchaseOrder" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");
UPDATE "GiftInvoice" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");
UPDATE "CustomerReceipt" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault");

ALTER TABLE "GiftInquiry" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "GiftQuotation" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "GiftOrder" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "PurchaseOrder" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "GiftInvoice" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "CustomerReceipt" ALTER COLUMN "companyId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "GiftInquiry" ADD CONSTRAINT "GiftInquiry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GiftQuotation" ADD CONSTRAINT "GiftQuotation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GiftOrder" ADD CONSTRAINT "GiftOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GiftInvoice" ADD CONSTRAINT "GiftInvoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerReceipt" ADD CONSTRAINT "CustomerReceipt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The cheque is made out to the company of the quotation: {company} is filled in when it is printed.
UPDATE "Setting" SET "updatedAt" = CURRENT_TIMESTAMP, "value" = jsonb_set("value", '{defaultTerms}', to_jsonb(replace("value"->>'defaultTerms', '"Pharma Logics"', '"{company}"')))
WHERE "key" = 'gifts' AND "value"->>'defaultTerms' LIKE '%"Pharma Logics"%';
-- Quotations print the same text as before, and a new revision follows its company.
UPDATE "GiftQuotation" SET "terms" = replace("terms", '"Pharma Logics"', '"{company}"')
WHERE "terms" LIKE '%"Pharma Logics"%' AND EXISTS (SELECT 1 FROM "Company" WHERE "isDefault" AND "name" = 'Pharma Logics');

-- Payments per cash/bank account, corrections with approval, office costs, free cost types,
-- numeric supplier codes and the printed quotation.

-- AlterTable
ALTER TABLE "ApprovalStep" ADD COLUMN     "release" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CustomerReceipt" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "extra" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "GiftQuotationItem" ADD COLUMN     "details" TEXT,
ADD COLUMN     "imageUrl" TEXT;

-- AlterTable
ALTER TABLE "GiftSample" ADD COLUMN     "accountId" TEXT;

-- AlterTable
-- The existing types stay as they are; new ones can be typed freely.
ALTER TABLE "GiftOrderExpense" ADD COLUMN     "accountId" TEXT,
ADD COLUMN     "isDirect" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "type" TYPE TEXT USING "type"::TEXT;
UPDATE "GiftOrderExpense" SET "isDirect" = false WHERE "type" IN ('SAMPLE', 'OTHER');

-- DropEnum
DROP TYPE "CostType";

-- CreateTable
CREATE TABLE "OfficeExpense" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "accountId" TEXT NOT NULL,
    "reference" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "OfficeExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentChange" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT,
    "requestedName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OfficeExpense_no_key" ON "OfficeExpense"("no");

-- CreateIndex
CREATE INDEX "OfficeExpense_date_idx" ON "OfficeExpense"("date");

-- CreateIndex
CREATE INDEX "PaymentChange_entityType_entityId_idx" ON "PaymentChange"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "CustomerReceipt" ADD CONSTRAINT "CustomerReceipt_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeExpense" ADD CONSTRAINT "OfficeExpense_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftSample" ADD CONSTRAINT "GiftSample_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftOrderExpense" ADD CONSTRAINT "GiftOrderExpense_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data

-- Suppliers get six digits like customers: SUP-00001 becomes 200001. The counter goes on.
UPDATE "Supplier" SET "code" = (200000 + substring("code" from 5)::INTEGER)::TEXT WHERE "code" ~ '^SUP-[0-9]{1,5}$';

-- Office costs have an account of their own (new databases get it from the seed).
INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isSystem", "isActive", "updatedAt")
SELECT gen_random_uuid()::TEXT, '5210', 'Office expenses (rent, salary, bills)', 'EXPENSE', "id", false, true, true, CURRENT_TIMESTAMP FROM "Account" WHERE "code" = '5000'
ON CONFLICT ("code") DO UPDATE SET "isSystem" = true;

-- Earlier payments went through the account of their method.
UPDATE "CustomerReceipt" p SET "accountId" = a."id" FROM "Account" a WHERE a."code" = CASE p."method" WHEN 'CASH' THEN '1110' WHEN 'MOBILE_BANKING' THEN '1130' ELSE '1120' END;
UPDATE "SupplierPayment" p SET "accountId" = a."id" FROM "Account" a WHERE a."code" = CASE p."method" WHEN 'CASH' THEN '1110' WHEN 'MOBILE_BANKING' THEN '1130' ELSE '1120' END;
UPDATE "GiftOrderExpense" p SET "accountId" = a."id" FROM "Account" a WHERE a."code" = CASE p."paidFrom" WHEN 'CASH' THEN '1110' WHEN 'BANK' THEN '1120' END;
UPDATE "GiftSample" p SET "accountId" = a."id" FROM "Account" a WHERE a."code" = CASE p."paidFrom" WHEN 'CASH' THEN '1110' WHEN 'BANK' THEN '1120' END;

-- Item details on open quotations come from the inquiry, as for new ones.
UPDATE "GiftQuotationItem" q SET "details" = NULLIF(concat_ws(E'\n', NULLIF(trim(i."specifications"), ''), NULLIF(trim(i."brandingNotes"), '')), '') FROM "GiftInquiryItem" i WHERE i."id" = q."inquiryItemId";

-- Purchase orders: the person who gives it releases it, then accounts, then the owner. Stages that were set up stay.
UPDATE "Setting" SET "updatedAt" = CURRENT_TIMESTAMP, "value" = jsonb_set("value", '{poApproval}', '[{"name": "Accounts check", "role": "ACCOUNTS_OFFICER", "userId": null, "limit": null}, {"name": "Final approval", "role": "OWNER", "userId": null, "limit": null}]')
WHERE "key" = 'gifts' AND "value" ? 'quotationApproval' AND "value"->'poApproval' = '[]'::JSONB;

-- The terms of the printed quotation, unless the company wrote its own.
UPDATE "Setting" SET "updatedAt" = CURRENT_TIMESTAMP, "value" = jsonb_set("value", '{defaultTerms}', to_jsonb('Validity Clause: Price is valid for only {days} days from the date of quotation.
Vat-Taxes: Applicable taxes as per govt. rules will be applicable.
Payment System: All payments will be made by A/C Payee cheque in favor of "Pharma Logics".
Delivery Period: Within 10-15 working days from the date of received Purchase Order.'::TEXT))
WHERE "key" = 'gifts' AND "value"->>'defaultTerms' = 'Prices are in BDT. 50% advance with the order, balance on delivery. Delivery within the agreed date after artwork approval.';

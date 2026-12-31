-- Tax kept back by customers, refunds, cancelled order costs, overdraft limit, results per company,
-- bank reconciliation, fixed assets with depreciation, and salaries.

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "allowOverdraft" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "JournalEntry" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "JournalLine" ADD COLUMN     "reconciliationId" TEXT;

-- AlterTable
ALTER TABLE "CustomerReceipt" ADD COLUMN     "aitCertNo" TEXT,
ADD COLUMN     "aitKept" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "vatCertNo" TEXT,
ADD COLUMN     "vatKept" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OfficeExpense" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "companyId" TEXT;

-- AlterTable
ALTER TABLE "GiftOrderExpense" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CustomerRefund" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "customerId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "accountId" TEXT NOT NULL,
    "reference" TEXT,
    "reason" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "CustomerRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankReconciliation" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "balance" DECIMAL(18,2) NOT NULL,
    "createdBy" TEXT,
    "createdName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FixedAsset" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "cost" DECIMAL(18,2) NOT NULL,
    "salvage" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "lifeMonths" INTEGER NOT NULL,
    "openingDepreciation" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "accountId" TEXT,
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disposedAt" DATE,
    "soldFor" DECIMAL(18,2),
    "soldAccountId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "FixedAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetDepreciation" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "AssetDepreciation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designation" TEXT,
    "phone" TEXT,
    "companyId" TEXT,
    "joinedAt" DATE,
    "salary" DECIMAL(18,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAdvance" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "employeeId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "accountId" TEXT NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "SalaryAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "notes" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollItem" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "companyId" TEXT,
    "salary" DECIMAL(18,2) NOT NULL,
    "bonus" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "deduction" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net" DECIMAL(18,2) NOT NULL,
    "paymentId" TEXT,

    CONSTRAINT "PayrollItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryPayment" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "runId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "accountId" TEXT NOT NULL,
    "reference" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "SalaryPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerRefund_no_key" ON "CustomerRefund"("no");

-- CreateIndex
CREATE INDEX "CustomerRefund_receiptId_idx" ON "CustomerRefund"("receiptId");

-- CreateIndex
CREATE INDEX "CustomerRefund_customerId_idx" ON "CustomerRefund"("customerId");

-- CreateIndex
CREATE INDEX "BankReconciliation_accountId_date_idx" ON "BankReconciliation"("accountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FixedAsset_no_key" ON "FixedAsset"("no");

-- CreateIndex
CREATE UNIQUE INDEX "AssetDepreciation_assetId_month_key" ON "AssetDepreciation"("assetId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryAdvance_no_key" ON "SalaryAdvance"("no");

-- CreateIndex
CREATE INDEX "SalaryAdvance_employeeId_idx" ON "SalaryAdvance"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_no_key" ON "PayrollRun"("no");

-- CreateIndex
CREATE INDEX "PayrollRun_month_idx" ON "PayrollRun"("month");

-- CreateIndex
CREATE INDEX "PayrollItem_employeeId_idx" ON "PayrollItem"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollItem_runId_employeeId_key" ON "PayrollItem"("runId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "SalaryPayment_no_key" ON "SalaryPayment"("no");

-- CreateIndex
CREATE INDEX "JournalEntry_companyId_idx" ON "JournalEntry"("companyId");

-- CreateIndex
CREATE INDEX "JournalLine_reconciliationId_idx" ON "JournalLine"("reconciliationId");

-- AddForeignKey
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "BankReconciliation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeExpense" ADD CONSTRAINT "OfficeExpense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "CustomerReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerRefund" ADD CONSTRAINT "CustomerRefund_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankReconciliation" ADD CONSTRAINT "BankReconciliation_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FixedAsset" ADD CONSTRAINT "FixedAsset_soldAccountId_fkey" FOREIGN KEY ("soldAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDepreciation" ADD CONSTRAINT "AssetDepreciation_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FixedAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollItem" ADD CONSTRAINT "PayrollItem_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SalaryPayment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryPayment" ADD CONSTRAINT "SalaryPayment_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryPayment" ADD CONSTRAINT "SalaryPayment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Data

-- New system accounts (new databases get them from the seed). A code already used for something else stops the migration.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Account" WHERE "code" IN ('1410', '1420', '1430', '1500', '1590', '2400', '2500', '5300', '5310')) THEN
    RAISE EXCEPTION 'An account code needed by this update (1410, 1420, 1430, 1500, 1590, 2400, 2500, 5300, 5310) is already used. Give that account another code in Finance > Chart of Accounts first.';
  END IF;
END $$;
INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isSystem", "isActive", "updatedAt")
SELECT gen_random_uuid()::TEXT, n."code", n."name", p."type", p."id", false, true, true, CURRENT_TIMESTAMP
FROM (VALUES
  ('1410', 'VAT kept back by customers (VDS)', '1000'),
  ('1420', 'Advance income tax kept back by customers (AIT)', '1000'),
  ('1430', 'Salary advances to employees', '1000'),
  ('1500', 'Fixed assets', '1000'),
  ('1590', 'Accumulated depreciation', '1000'),
  ('2400', 'Salary payable', '2000'),
  ('2500', 'Salary tax payable', '2000'),
  ('5300', 'Depreciation', '5000'),
  ('5310', 'Loss (or gain) on sale of assets', '5000')
) AS n("code", "name", "parent") JOIN "Account" p ON p."code" = n."parent";

-- Accounts that are below zero already keep working until their opening balance is entered.
UPDATE "Account" SET "allowOverdraft" = true WHERE "id" IN (
  SELECT l."accountId" FROM "JournalLine" l JOIN "Account" a ON a."id" = l."accountId" JOIN "Account" p ON p."id" = a."parentId"
  WHERE p."code" = '1100' GROUP BY l."accountId" HAVING SUM(l."debit" - l."credit") < 0
);

-- Every ledger entry belongs to the company of its document. Office costs so far stay common to all.
UPDATE "SupplierPayment" p SET "companyId" = COALESCE((SELECT o."companyId" FROM "PurchaseOrder" o WHERE o."id" = p."poId"), (SELECT "id" FROM "Company" WHERE "isDefault" LIMIT 1));
UPDATE "JournalEntry" e SET "companyId" = CASE split_part(e."sourceType", ':', 1)
  WHEN 'CUSTOMER_RECEIPT' THEN (SELECT "companyId" FROM "CustomerReceipt" WHERE "id" = split_part(e."sourceId", ':v', 1))
  WHEN 'RECEIPT_ALLOCATION' THEN (SELECT "companyId" FROM "CustomerReceipt" WHERE "no" = e."sourceNo")
  WHEN 'SUPPLIER_PAYMENT' THEN (SELECT "companyId" FROM "SupplierPayment" WHERE "id" = split_part(e."sourceId", ':v', 1))
  WHEN 'GOODS_RECEIPT' THEN (SELECT o."companyId" FROM "GoodsReceipt" g JOIN "PurchaseOrder" o ON o."id" = g."poId" WHERE g."id" = e."sourceId")
  WHEN 'GIFT_EXPENSE' THEN (SELECT o."companyId" FROM "GiftOrderExpense" x JOIN "GiftOrder" o ON o."id" = x."orderId" WHERE x."id" = e."sourceId")
  WHEN 'GIFT_SAMPLE' THEN (SELECT COALESCE((SELECT o."companyId" FROM "GiftOrder" o WHERE o."inquiryId" = i."id" ORDER BY o."createdAt" DESC LIMIT 1), i."companyId") FROM "GiftSample" s JOIN "GiftInquiry" i ON i."id" = s."inquiryId" WHERE s."id" = e."sourceId")
  WHEN 'GIFT_DELIVERY' THEN (SELECT o."companyId" FROM "GiftDelivery" d JOIN "GiftOrder" o ON o."id" = d."orderId" WHERE d."id" = e."sourceId")
  WHEN 'GIFT_INVOICE' THEN (SELECT "companyId" FROM "GiftInvoice" WHERE "id" = e."sourceId")
  WHEN 'GIFT_CREDIT_NOTE' THEN (SELECT i."companyId" FROM "GiftCreditNote" n JOIN "GiftInvoice" i ON i."id" = n."invoiceId" WHERE n."id" = e."sourceId")
END;
-- Opening balances, transfers, stock adjustments and vouchers named no company: they go to the main one.
UPDATE "JournalEntry" SET "companyId" = (SELECT "id" FROM "Company" WHERE "isDefault" LIMIT 1) WHERE "companyId" IS NULL AND split_part(COALESCE("sourceType", 'MANUAL'), ':', 1) <> 'OFFICE_EXPENSE';

-- Cartons and packaging on an order go through the stock. Costs recorded before stay as they are.

-- AlterEnum
ALTER TYPE "CostPaidFrom" ADD VALUE 'STOCK';

-- AlterTable
ALTER TABLE "GiftOrderExpense" ADD COLUMN     "boughtAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "boughtQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
ADD COLUMN     "productId" TEXT,
ADD COLUMN     "usedQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
ADD COLUMN     "warehouseId" TEXT;

-- AddForeignKey
ALTER TABLE "GiftOrderExpense" ADD CONSTRAINT "GiftOrderExpense_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftOrderExpense" ADD CONSTRAINT "GiftOrderExpense_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE SET NULL ON UPDATE CASCADE;

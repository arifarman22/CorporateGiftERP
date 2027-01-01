-- Transport in the cost sheet of an inquiry item, per piece: for imported goods from the port to our warehouse.
ALTER TABLE "GiftInquiryItem" ADD COLUMN "transportCost" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- Extra pieces given to the customer free of charge with a delivery (part of "qty").
ALTER TABLE "GiftDeliveryItem" ADD COLUMN "freeQty" DECIMAL(18,3) NOT NULL DEFAULT 0;

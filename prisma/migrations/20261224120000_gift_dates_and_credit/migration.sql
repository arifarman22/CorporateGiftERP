-- Next follow-up on an inquiry; customer PO date, bill submission date and credit days on an order.
ALTER TABLE "GiftInquiry" ADD COLUMN IF NOT EXISTS "followUpDate" DATE;

ALTER TABLE "GiftOrder" ADD COLUMN IF NOT EXISTS "customerPoDate" DATE,
ADD COLUMN IF NOT EXISTS "billSubmissionDate" DATE,
ADD COLUMN IF NOT EXISTS "creditDays" INTEGER;

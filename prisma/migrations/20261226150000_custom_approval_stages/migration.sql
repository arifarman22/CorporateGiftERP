-- Approval stages set up in Settings: a stage can have a name and belong to one person.
ALTER TABLE "ApprovalStep" ADD COLUMN "name" TEXT,
ADD COLUMN "userId" TEXT,
ADD COLUMN "userName" TEXT;

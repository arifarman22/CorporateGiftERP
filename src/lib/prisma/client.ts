import { getDefaultAutoSelectFamilyAttemptTimeout, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "@/generated/prisma/client";

export type { Prisma } from "@/generated/prisma/client";
export type Tx = Prisma.TransactionClient;

// Remote databases (Neon, us-east) answer slowly from Bangladesh; give each address a few seconds.
if (getDefaultAutoSelectFamilyAttemptTimeout() < 3_000) setDefaultAutoSelectFamilyAttemptTimeout(3_000);

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient; prismaClass?: typeof PrismaClient };

// After `prisma generate` the dev server reloads the generated module with a new class; drop the old client.
if (globalForPrisma.prismaClass !== PrismaClient) {
  void globalForPrisma.prisma?.$disconnect().catch(() => {});
  globalForPrisma.prisma = undefined;
  globalForPrisma.prismaClass = PrismaClient;
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured. See .env.example.");
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    // A delivery of many lines is some 100 queries of up to 0.3 s each at that distance.
    transactionOptions: { maxWait: 10_000, timeout: 120_000 },
  });
}

/** Lazily-created Prisma client, so builds do not need database credentials. */
export function db(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createPrismaClient();
  return globalForPrisma.prisma;
}

/** Runs `fn` in one database transaction: a document and its stock and ledger postings commit together. */
export function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().$transaction(fn);
}

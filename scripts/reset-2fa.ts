/** Resets two-factor login from the server, for an owner who lost their phone: npm run 2fa:reset -- 01700000000 */
import "dotenv/config";
import { db } from "@/lib/prisma/client";
import { recordAudit } from "@/lib/audit";

async function main() {
  const phone = process.argv[2];
  if (!phone) throw new Error("Give the phone number: npm run 2fa:reset -- 01700000000");
  const user = await db().user.findUnique({ where: { phone } });
  if (!user) throw new Error(`No user has the phone number ${phone}.`);
  await db().user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null } });
  await db().userSession.deleteMany({ where: { userId: user.id } });
  await recordAudit({ userId: null, userName: "Server console", method: "CLI", path: "2fa:reset", status: 200, summary: `Two-factor login reset for ${user.name}` });
  console.log(`Two-factor login reset for ${user.name}. The next sign-in shows a new QR code.`);
  await db().$disconnect();
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exit(1);
});

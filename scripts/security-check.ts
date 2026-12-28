/**
 * Checks sign-in, record rights, the audit trail, invoice discounts and backup → restore.
 * Needs two throwaway databases: DATABASE_URL after `npm run check:flow`, and
 * RESTORE_DATABASE_URL with the migrations only.
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as argon2 from "argon2";
import { restoreBackup, writeBackup } from "./backup-lib";
import { DELETE as deleteFile, GET as getFile } from "@/app/api/common/attachments/[id]/route";
import { GET as listFiles } from "@/app/api/common/attachments/route";
import { GET as listNotes } from "@/app/api/common/activities/route";
import { PUT as putCustomer } from "@/app/api/masters/customers/[id]/route";
import { PUT as putPassword } from "@/app/api/account/password/route";
import { PUT as putProfile } from "@/app/api/account/profile/route";
import { PUT as putUser } from "@/app/api/admin/users/[id]/route";
import { addAttachment } from "@/features/common/server";
import * as ord from "@/features/gifts/server/orders";
import { PUT as putSecurity } from "@/app/api/admin/security/route";
import { resetTwoFactor } from "@/features/admin/two-factor";
import type { FieldChange } from "@/lib/audit-changes";
import { signToken } from "@/lib/auth/jwt";
import { signIn } from "@/lib/auth/sign-in";
import { totpCode, totpStep } from "@/lib/auth/totp";
import { db } from "@/lib/prisma/client";
import type { RoleName } from "@/lib/permissions";

let step = 0;
const ok = (label: string) => console.log(`  ✓ ${++step}. ${label}`);
const isLocal = (url = "") => /@(127\.0\.0\.1|localhost)[:/]/.test(url);

async function main() {
  const [source, target] = [process.env.DATABASE_URL, process.env.RESTORE_DATABASE_URL];
  if (!isLocal(source) || !isLocal(target)) throw new Error("security-check writes test data; use local throwaway databases.");
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  process.env.JWT_PRIVATE_KEY = pair.privateKey;
  process.env.JWT_PUBLIC_KEY = pair.publicKey;

  // RFC 6238 test vector: at 59 s the code is 94287082 (last six digits here).
  assert.equal(totpCode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", totpStep(59_000)), "287082");
  ok("authenticator codes match the RFC 6238 test vector");

  const password = "Check@12345";
  const passwordHash = await argon2.hash(password);
  const make = (role: RoleName, n: number) => db().user.create({ data: { name: role, phone: `0180000000${n}`, role, passwordHash } });
  const [gm, sales, transport, accounts] = [await make("GENERAL_MANAGER", 1), await make("SALES_OFFICER", 2), await make("TRANSPORT_COORDINATOR", 3), await make("ACCOUNTS_OFFICER", 4)];
  const login = (phone: string, extra: { password?: string; code?: string; ip?: string } = {}) => signIn({ phone, password, ip: "10.0.0.1", ...extra });
  const tokenOf = async (phone: string, code?: string) => {
    const r = await login(phone, { code });
    assert.ok(r.ok, JSON.stringify(r));
    return r.token;
  };

  // ── Two-factor login
  const setup = await login(gm.phone);
  assert.ok(!setup.ok && "step" in setup && setup.step === "setup");
  const secret = setup.secret!;
  assert.ok(!(await db().user.findUniqueOrThrow({ where: { id: gm.id } })).totpSecret!.includes(secret));
  const wrong = await login(gm.phone, { code: "000000" === totpCode(secret, totpStep()) ? "000001" : "000000" });
  assert.ok(!wrong.ok && !("step" in wrong));
  const code = totpCode(secret, totpStep());
  const gmToken = await tokenOf(gm.phone, code);
  ok("management role must set up an authenticator; the secret is stored encrypted");
  assert.equal((await login(gm.phone, { code })).ok, false);
  const again = await login(gm.phone);
  assert.ok(!again.ok && "step" in again && again.step === "code" && !("secret" in again));
  ok("a code works once, and the password alone neither signs in nor shows the secret again");
  const salesToken = await tokenOf(sales.phone);
  ok("other roles sign in with the password only");

  // ── Attempt limit
  await db().loginThrottle.deleteMany();
  for (let i = 0; i < 5; i++) assert.equal((await login(accounts.phone, { password: "wrong" })).ok, false);
  const blocked = await login(accounts.phone);
  assert.ok(!blocked.ok && blocked.status === 429);
  assert.ok((await login(accounts.phone, { ip: "10.0.0.2" })).ok);
  ok("blocked after 5 wrong tries, even with the right password; another address is not");
  await db().loginThrottle.deleteMany();
  const burst = await Promise.all(Array.from({ length: 12 }, () => login(accounts.phone, { password: "wrong" })));
  assert.equal(burst.filter((r) => !r.ok && r.status === 401).length, 5);
  ok("parallel guesses are all counted");
  await db().loginThrottle.updateMany({ data: { windowStart: new Date(Date.now() - 16 * 60_000) } });
  assert.ok((await login(accounts.phone)).ok);
  ok("the block ends after 15 minutes");
  for (let i = 0; i < 5; i++) {
    await login(gm.phone, { code: "abcdef" });
    await login(gm.phone);
  }
  const guessing = await login(gm.phone, { code: "abcdef" });
  assert.ok(!guessing.ok && guessing.status === 429);
  ok("asking for the code step in between does not reset the count of wrong codes");
  await db().loginThrottle.deleteMany();

  // ── Notes and files follow the record
  const call = (token: string, url: string, init: RequestInit = {}) => new Request(`http://local${url}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const invoice = await db().giftInvoice.findFirstOrThrow();
  const order = await db().giftOrder.findFirstOrThrow();
  const gmActor = { id: gm.id, name: gm.name, role: gm.role };
  const file = await addAttachment("GIFT_INVOICE", invoice.id, new File([randomBytes(5000)], "invoice.pdf", { type: "application/pdf" }), gmActor);
  const transportToken = await tokenOf(transport.phone);
  assert.equal((await getFile(call(salesToken, `/api/common/attachments/${file.id}`), params(file.id))).status, 403);
  assert.equal((await getFile(call(gmToken, `/api/common/attachments/${file.id}`), params(file.id))).status, 200);
  assert.equal((await listFiles(call(salesToken, `/api/common/attachments?entityType=GIFT_INVOICE&entityId=${invoice.id}`), {} as never)).status, 403);
  assert.equal((await listNotes(call(transportToken, `/api/common/activities?entityType=GIFT_ORDER&entityId=${order.id}`), {} as never)).status, 403);
  assert.equal((await listNotes(call(salesToken, `/api/common/activities?entityType=GIFT_ORDER&entityId=${order.id}`), {} as never)).status, 200);
  assert.equal((await deleteFile(call(salesToken, `/api/common/attachments/${file.id}`, { method: "DELETE" }), params(file.id))).status, 403);
  await assert.rejects(() => addAttachment("GIFT_INVOICE", invoice.id, new File(["x"], "x.pdf", { type: "application/pdf" }), { id: sales.id, name: "s", role: sales.role }), /permission/);
  ok("notes and files are refused to roles that cannot open the record");

  // ── Own profile
  const cnf = await make("CNF_COORDINATOR", 5);
  const [mine, elsewhere] = [await tokenOf(cnf.phone), await tokenOf(cnf.phone)];
  const send = (handler: typeof putProfile, token: string, data: object) => handler(call(token, handler === putProfile ? "/api/account/profile" : "/api/account/password", { method: "PUT", body: JSON.stringify(data) }), undefined);
  const me = { name: "Changed Name", phone: cnf.phone, email: "" };
  assert.equal((await send(putProfile, mine, { ...me, id: gm.id, role: "OWNER", isActive: false })).status, 200);
  const changed = await db().user.findUniqueOrThrow({ where: { id: cnf.id } });
  assert.deepEqual([changed.name, changed.role, changed.isActive, changed.email], ["Changed Name", "CNF_COORDINATOR", true, null]);
  assert.equal((await db().user.findUniqueOrThrow({ where: { id: gm.id } })).name, gm.name);
  const profileLog = await db().auditLog.findFirstOrThrow({ where: { path: "/api/account/profile" }, orderBy: { at: "desc" } });
  assert.deepEqual(profileLog.changes, [{ field: "name", before: cnf.name, after: "Changed Name" }]);
  ok("people change only their own name and contact details, never their role, and it is audited");
  assert.equal((await send(putProfile, mine, { ...me, phone: "01800000099" })).status, 400);
  assert.equal((await send(putProfile, mine, { ...me, phone: gm.phone, currentPassword: password })).status, 400);
  assert.equal((await send(putProfile, mine, { ...me, phone: "01800000099", currentPassword: password })).status, 200);
  assert.equal((await send(putPassword, mine, { currentPassword: "wrong", newPassword: "Another@12345" })).status, 400);
  assert.equal((await send(putPassword, mine, { currentPassword: password, newPassword: "Another@12345" })).status, 200);
  assert.equal((await send(putProfile, elsewhere, me)).status, 401);
  assert.equal((await login("01800000099")).ok, false);
  assert.ok((await login("01800000099", { password: "Another@12345" })).ok);
  for (let i = 0; i < 5; i++) await send(putPassword, mine, { currentPassword: "wrong", newPassword: "Third@12345" });
  assert.equal((await send(putPassword, mine, { currentPassword: "Another@12345", newPassword: "Third@12345" })).status, 429);
  ok("a new sign-in number or password needs the current password, signs out other devices, and guesses are limited");

  // ── Before and after values
  const customer = await db().customer.findFirstOrThrow({ include: { contacts: true } });
  const body = JSON.stringify({ name: customer.name, creditDays: 45, contacts: customer.contacts.map((c) => ({ name: c.name, isPrimary: c.isPrimary })) });
  assert.equal((await putCustomer(call(gmToken, `/api/masters/customers/${customer.id}`, { method: "PUT", body }), params(customer.id))).status, 200);
  const log = await db().auditLog.findFirstOrThrow({ where: { path: `/api/masters/customers/${customer.id}` }, orderBy: { at: "desc" } });
  assert.deepEqual((log.changes as unknown as FieldChange[]).find((c) => c.field === "creditDays"), { field: "creditDays", before: customer.creditDays, after: 45 });
  ok(`audit trail keeps the old and new value (credit days ${customer.creditDays} → 45)`);

  // ── Owner accounts
  const owner = await db().user.findFirstOrThrow({ where: { role: "OWNER" } });
  const takeover = JSON.stringify({ name: owner.name, phone: owner.phone, role: "OWNER", isActive: true, password: "Taken@12345" });
  assert.equal((await putUser(call(gmToken, `/api/admin/users/${owner.id}`, { method: "PUT", body: takeover }), params(owner.id))).status, 403);
  await assert.rejects(() => resetTwoFactor(owner.id, gmActor), /owner/i);
  ok("a general manager cannot take over the owner's login");
  await resetTwoFactor(gm.id, { id: owner.id, name: owner.name, role: "OWNER" });
  assert.equal((await listNotes(call(gmToken, `/api/common/activities?entityType=GIFT_ORDER&entityId=${order.id}`), {} as never)).status, 401);
  ok("a two-factor reset signs the user out");

  // ── Two-factor login by role
  const bm = await make("BUSINESS_MANAGER", 6);
  const bmToken = await tokenOf(bm.phone);
  ok("a business manager signs in with the password only, unless the owner turns two-factor login on");
  const ownerJwt = await signToken({ sub: owner.id, name: owner.name, phone: owner.phone, role: "OWNER", isMaster: true });
  await db().user.update({ where: { id: owner.id }, data: { totpEnabledAt: new Date() } });
  await db().userSession.create({ data: { userId: owner.id, jti: ownerJwt.jti, expiresAt: ownerJwt.expiresAt } });
  const setRoles = async (token: string, twoFactorRoles: RoleName[]) => (await putSecurity(call(token, "/api/admin/security", { method: "PUT", body: JSON.stringify({ twoFactorRoles }) }), undefined)).status;
  const notesAs = async (token: string) => (await listNotes(call(token, `/api/common/activities?entityType=GIFT_ORDER&entityId=${order.id}`), {} as never)).status;
  assert.equal(await setRoles(ownerJwt.token, []), 200);
  const gmPlain = await tokenOf(gm.phone);
  assert.equal(await notesAs(gmPlain), 200);
  ok("with two-factor login off, a general manager signs in and works with the password only");
  assert.equal(await setRoles(gmPlain, ["OWNER"]), 403);
  assert.equal(await setRoles(bmToken, []), 403);
  ok("only the owner can change two-factor login");
  assert.equal(await setRoles(ownerJwt.token, ["GENERAL_MANAGER", "BUSINESS_MANAGER"]), 200);
  assert.deepEqual([await notesAs(gmPlain), await notesAs(bmToken), await notesAs(ownerJwt.token)], [401, 401, 200]);
  const bmSetup = await login(bm.phone);
  assert.ok(!bmSetup.ok && "step" in bmSetup && bmSetup.step === "setup");
  const securityLog = await db().auditLog.findFirstOrThrow({ where: { path: "/api/admin/security", status: 200 }, orderBy: { at: "desc" } });
  assert.ok((securityLog.changes as unknown as FieldChange[]).length > 0);
  ok("turning it on signs those roles out, asks for a code, and is audited");

  // ── Extra invoice discount (first order: 90 of 100 billed, no discount agreed)
  const line = await db().giftOrderItem.findFirstOrThrow({ where: { orderId: invoice.orderId } });
  const bill = (role: RoleName, discount: number, discountReason?: string) =>
    ord.createInvoice(invoice.orderId, ord.invoiceSchema.parse({ date: "2026-12-24", discount, discountReason, items: [{ orderItemId: line.id, qty: 5 }] }), { id: gm.id, name: role, role });
  await assert.rejects(() => bill("ACCOUNTS_OFFICER", 100, "Asked nicely"), /owner or general manager/);
  await assert.rejects(() => bill("GENERAL_MANAGER", 100), /reason/i);
  const discounted = await bill("GENERAL_MANAGER", 100, "Late delivery");
  assert.equal((await db().approvalEvent.findFirstOrThrow({ where: { entityId: discounted.id } })).reason, "Late delivery");
  assert.equal(Number((await bill("ACCOUNTS_OFFICER", 0)).discount), 0);
  ok("a discount above the agreed one needs the owner or general manager and a reason");

  // ── Backup and restore
  await db().auditLog.create({ data: { userName: "বাংলা \"quotes\" \\ \n", method: "TEST", path: "/", status: 200, payload: { n: 1.5, deep: [null, "→"] } } });
  await db().$disconnect();
  const name = path.join(tmpdir(), `pl-check-${process.pid}.plbackup`);
  const key = randomBytes(32);
  try {
    const written = await writeBackup(source!, name, key);
    const bytes = await readFile(name);
    assert.equal(bytes.includes(Buffer.from("Acme Pharma")), false);
    await assert.rejects(() => restoreBackup(target!, name, randomBytes(32)));
    const damaged = Buffer.from(bytes);
    damaged[damaged.length >> 1] ^= 1;
    await writeFile(`${name}.bad`, damaged);
    await assert.rejects(() => restoreBackup(target!, `${name}.bad`, key));
    ok("backup is encrypted; a wrong key or a damaged file is refused");
    assert.deepEqual(await restoreBackup(target!, name, key), written);
    ok(`restored ${Object.values(written).reduce((t, x) => t + x.rows, 0)} rows in ${Object.keys(written).length} tables; all checksums match`);
    await assert.rejects(() => restoreBackup(target!, name, key), /not empty/);
    ok("a database with data is never overwritten");
  } finally {
    await rm(name, { force: true });
    await rm(`${name}.bad`, { force: true });
  }
  console.log(`\nAll ${step} checks passed.`);
}

main().catch((error) => {
  console.error("\nFAILED:", error);
  process.exit(1);
});

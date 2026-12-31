import { z } from "zod";
import { MONEY_ACCOUNTS } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { formatMoney, num, round2 } from "@/lib/money";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { dateField, uuid } from "@/lib/validation";

/** Comparing an account with its bank statement: every line is ticked once, on the statement it was found on. */

const net = (l: { debit: unknown; credit: unknown }) => num(l.debit) - num(l.credit);

async function tickedBalance(client: Tx, accountId: string) {
  const { _sum } = await client.journalLine.aggregate({ where: { accountId, reconciliationId: { not: null } }, _sum: { debit: true, credit: true } });
  return round2(num(_sum.debit) - num(_sum.credit));
}

/** Lines of an account up to a date that are on no statement yet, and the statements checked so far. */
export async function openLines(accountId: string, asOf: Date) {
  const account = await db().account.findFirst({ where: { ...MONEY_ACCOUNTS, id: accountId }, select: { id: true, name: true, accountNo: true } });
  if (!account) throw notFound("Account");
  const [ticked, lines, history, book] = await Promise.all([
    tickedBalance(db(), accountId),
    db().journalLine.findMany({
      where: { accountId, reconciliationId: null, entry: { date: { lte: asOf } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { no: "asc" } }],
      select: { id: true, debit: true, credit: true, entry: { select: { id: true, no: true, date: true, memo: true, sourceNo: true } } },
    }),
    db().bankReconciliation.findMany({ where: { accountId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], include: { _count: { select: { lines: true } } } }),
    db().journalLine.aggregate({ where: { accountId, entry: { date: { lte: asOf } } }, _sum: { debit: true, credit: true } }),
  ]);
  return {
    account,
    ticked,
    bookBalance: round2(num(book._sum.debit) - num(book._sum.credit)),
    lines: lines.map(({ entry, ...l }) => ({ id: l.id, amount: round2(net(l)), entry })),
    history: history.map(({ _count, ...h }) => ({ ...h, lines: _count.lines })),
  };
}

export const reconciliationSchema = z.object({
  accountId: uuid,
  date: dateField,
  /** Closing balance on the statement; below zero for an overdraft. */
  balance: z.coerce.number({ error: "Enter the balance on the statement" }),
  lineIds: z.array(uuid),
});

export function saveReconciliation(input: z.infer<typeof reconciliationSchema>, actor: Actor) {
  return transaction(async (tx) => {
    // Two people checking the same account are handled one after the other.
    await tx.$queryRaw`SELECT "id" FROM "Account" WHERE "id" = ${input.accountId} FOR UPDATE`;
    if (!(await tx.account.findFirst({ where: { ...MONEY_ACCOUNTS, id: input.accountId }, select: { id: true } }))) throw notFound("Account");
    const last = await tx.bankReconciliation.findFirst({ where: { accountId: input.accountId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
    if (last && last.date >= input.date) throw badRequest("A statement of this or a later date is already checked.");
    const ids = [...new Set(input.lineIds)];
    const lines = await tx.journalLine.findMany({ where: { id: { in: ids }, accountId: input.accountId, reconciliationId: null, entry: { date: { lte: input.date } } }, select: { debit: true, credit: true } });
    if (lines.length !== ids.length) throw badRequest("Some of the ticked lines changed in the meantime. Load the page again.");
    const found = round2((await tickedBalance(tx, input.accountId)) + lines.reduce((t, l) => t + net(l), 0));
    const difference = round2(input.balance - found);
    if (difference) throw badRequest(`The ticked lines make ${formatMoney(found)}, but the statement says ${formatMoney(input.balance)}: a difference of ${formatMoney(difference)}.`);
    const saved = await tx.bankReconciliation.create({ data: { accountId: input.accountId, date: input.date, balance: input.balance, createdBy: actor.id, createdName: actor.name } });
    await tx.journalLine.updateMany({ where: { id: { in: ids } }, data: { reconciliationId: saved.id } });
    return saved;
  });
}

/** Only the latest statement can be opened again; its lines are unticked. */
export function undoReconciliation(id: string) {
  return transaction(async (tx) => {
    const row = await tx.bankReconciliation.findUnique({ where: { id } });
    if (!row) throw notFound("Statement");
    if (await tx.bankReconciliation.findFirst({ where: { accountId: row.accountId, date: { gt: row.date } } })) throw badRequest("Open the later statements first.");
    await tx.journalLine.updateMany({ where: { reconciliationId: id }, data: { reconciliationId: null } });
    await tx.bankReconciliation.delete({ where: { id } });
    return { id };
  });
}

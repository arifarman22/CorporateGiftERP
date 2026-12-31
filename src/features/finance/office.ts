import { z } from "zod";
import { overheadShares } from "@/features/finance/order-results";
import { PAYMENT_METHODS } from "@/features/finance/server";
import { COMPANY_NAME, companyIdFor } from "@/features/masters/companies";
import { ACC, moneyAccount, post, reverse } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { num, round2 } from "@/lib/money";
import { db, transaction } from "@/lib/prisma/client";
import { dateField, optionalText, optionalUuid, requiredText } from "@/lib/validation";

export const officeExpenseSchema = z.object({
  date: dateField,
  /** Our company it is for. Left out: common, shared over the sales of all companies. */
  companyId: optionalUuid,
  /** One of OFFICE_CATEGORIES, or a name typed by the user. */
  category: requiredText("Type of cost").pipe(z.string().max(60, "Use a shorter name for the cost")),
  description: optionalText,
  amount: z.coerce.number().positive("Enter the amount"),
  method: z.enum(PAYMENT_METHODS),
  accountId: optionalUuid,
  reference: optionalText,
});

/** Rent, salary, bills: Dr Office expenses, Cr the account it is paid from. */
export function createOfficeExpense(input: z.infer<typeof officeExpenseSchema>, actor: Actor) {
  return transaction(async (tx) => {
    if (input.companyId) await companyIdFor(input.companyId, tx);
    const account = await moneyAccount(tx, input.accountId, input.method);
    const no = await nextDocNo(tx, DOC.OFFICE_EXPENSE, input.date);
    const expense = await tx.officeExpense.create({ data: { ...input, accountId: account.id, no, createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: input.companyId,
      memo: `${input.category}${input.description ? `: ${input.description}` : ""}`,
      sourceType: "OFFICE_EXPENSE",
      sourceId: expense.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.OFFICE, debit: input.amount },
        { account: account.code, credit: input.amount },
      ],
    });
    return expense;
  });
}

/** A wrong entry is taken back in the ledger on its own date, so its month is right again. */
export function cancelOfficeExpense(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const { count } = await tx.officeExpense.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    const expense = await tx.officeExpense.findUnique({ where: { id } });
    if (!expense) throw notFound("Office cost");
    if (!count) throw badRequest("This cost is already cancelled.");
    await reverse(tx, "OFFICE_EXPENSE", id, expense.date, actor.id);
    return expense;
  });
}

/** The office costs, and how each month's total falls on the goods sold in that month. */
export async function listOfficeExpenses() {
  const [rows, { months }] = await Promise.all([db().officeExpense.findMany({ orderBy: [{ date: "desc" }, { no: "desc" }], include: { company: COMPANY_NAME, account: { select: { id: true, name: true } } } }), overheadShares()]);
  const files = await db().attachment.groupBy({ by: ["entityId"], where: { entityType: "OFFICE_EXPENSE" }, _count: true });
  const filesOf = new Map(files.map((f) => [f.entityId, f._count]));
  const live = rows.filter((r) => !r.cancelledAt);
  return {
    rows: rows.map((r) => ({ ...r, files: filesOf.get(r.id) ?? 0 })),
    months: months.filter((m) => m.cost).reverse(),
    total: round2(live.reduce((t, r) => t + num(r.amount), 0)),
    categories: [...new Set(live.map((r) => r.category))],
  };
}

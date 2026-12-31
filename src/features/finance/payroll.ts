import { z } from "zod";
import { PAYMENT_METHODS } from "@/features/finance/server";
import { COMPANY_NAME, companyIdFor } from "@/features/masters/companies";
import { ACC, moneyAccount, post, reverse, type PostingLine } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { formatMoney, num, round2 } from "@/lib/money";
import { monthEnd, monthField, monthName } from "@/lib/months";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { amount, dateField, optionalDate, optionalText, optionalUuid, requiredText, uuid } from "@/lib/validation";

/**
 * Salaries: the sheet of a month books the cost under Office expenses (so it is shared over the
 * orders like rent) and what is owed to the employees; the payment settles it.
 */

// ─── Employees ───────────────────────────────────────────────────────────────

export const employeeSchema = z.object({
  name: requiredText("Name"),
  designation: optionalText,
  phone: optionalText,
  /** Left out: works for all our companies. */
  companyId: optionalUuid,
  joinedAt: optionalDate,
  salary: z.coerce.number().positive("Enter the monthly salary"),
  isActive: z.boolean().default(true),
});

export async function createEmployee(input: z.infer<typeof employeeSchema>) {
  if (input.companyId) await companyIdFor(input.companyId);
  return db().employee.create({ data: input });
}
export async function updateEmployee(id: string, input: z.infer<typeof employeeSchema>) {
  if (!(await db().employee.findUnique({ where: { id }, select: { id: true } }))) throw notFound("Employee");
  return db().employee.update({ where: { id }, data: input });
}

const LIVE_RUN = { run: { cancelledAt: null } };

/** Advances given and not taken back from a salary yet, per employee. */
async function advancesLeft(client: Tx, employeeIds?: string[]) {
  const employeeId = employeeIds && { in: employeeIds };
  const [given, taken] = await Promise.all([
    client.salaryAdvance.groupBy({ by: ["employeeId"], where: { employeeId, cancelledAt: null }, _sum: { amount: true } }),
    client.payrollItem.groupBy({ by: ["employeeId"], where: { employeeId, ...LIVE_RUN }, _sum: { advance: true } }),
  ]);
  const left = new Map(given.map((g) => [g.employeeId, num(g._sum.amount)]));
  for (const t of taken) left.set(t.employeeId, round2((left.get(t.employeeId) ?? 0) - num(t._sum.advance)));
  return left;
}

/** Everything of the salary page. */
export async function payrollOverview() {
  const [employees, left, runs, advances] = await Promise.all([
    db().employee.findMany({ orderBy: { name: "asc" }, include: { company: COMPANY_NAME } }),
    advancesLeft(db()),
    db().payrollRun.findMany({
      orderBy: [{ month: "desc" }, { no: "desc" }],
      include: { items: { orderBy: { employee: { name: "asc" } }, include: { employee: { select: { name: true, designation: true } } } }, payments: { orderBy: { createdAt: "asc" }, include: { account: { select: { name: true } } } } },
    }),
    db().salaryAdvance.findMany({ orderBy: { createdAt: "desc" }, take: 200, include: { employee: { select: { name: true } }, account: { select: { name: true } } } }),
  ]);
  const sum = (rows: { net: unknown }[]) => round2(rows.reduce((t, r) => t + num(r.net), 0));
  return {
    employees: employees.map((e) => ({ ...e, advance: left.get(e.id) ?? 0 })),
    runs: runs.map((r) => ({ ...r, total: sum(r.items), unpaid: r.cancelledAt ? 0 : sum(r.items.filter((i) => !i.paymentId)) })),
    advances,
  };
}

// ─── Advances ────────────────────────────────────────────────────────────────

const paid = { date: dateField, method: z.enum(PAYMENT_METHODS), accountId: optionalUuid };
export const salaryAdvanceSchema = z.object({ employeeId: uuid, amount: z.coerce.number().positive("Enter the amount"), notes: optionalText, ...paid });

const lockEmployees = (tx: Tx, ids: string[]) => tx.$queryRaw`SELECT "id" FROM "Employee" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;

/** Dr Salary advances, Cr the account it is paid from. */
export function giveAdvance(input: z.infer<typeof salaryAdvanceSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: input.employeeId } });
    if (!employee) throw notFound("Employee");
    if (!employee.isActive) throw badRequest(`${employee.name} no longer works here.`);
    const account = await moneyAccount(tx, input.accountId, input.method);
    const no = await nextDocNo(tx, DOC.SALARY_ADVANCE, input.date);
    const advance = await tx.salaryAdvance.create({ data: { ...input, accountId: account.id, no, createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: employee.companyId,
      memo: `Salary advance to ${employee.name}`,
      sourceType: "SALARY_ADVANCE",
      sourceId: advance.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.SALARY_ADVANCES, debit: input.amount },
        { account: account.code, credit: input.amount },
      ],
    });
    return advance;
  });
}

export function cancelAdvance(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const advance = await tx.salaryAdvance.findUnique({ where: { id }, include: { employee: { select: { name: true } } } });
    if (!advance) throw notFound("Advance");
    await lockEmployees(tx, [advance.employeeId]);
    const { count } = await tx.salaryAdvance.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    if (!count) throw badRequest("This advance is already cancelled.");
    if (((await advancesLeft(tx, [advance.employeeId])).get(advance.employeeId) ?? 0) < -0.009) throw badRequest(`A part of the advance is already taken back from the salary of ${advance.employee.name}. Cancel that salary sheet first.`);
    await reverse(tx, "SALARY_ADVANCE", id, advance.date, actor.id);
    return advance;
  });
}

// ─── Salary sheet ────────────────────────────────────────────────────────────

export const salarySheetSchema = z.object({
  month: monthField,
  notes: optionalText,
  items: z.array(z.object({ employeeId: uuid, salary: amount, bonus: amount.default(0), deduction: amount.default(0), tax: amount.default(0), advance: amount.default(0) })).min(1, "Choose at least one employee"),
});

/** A document can touch several of our companies; each gets an entry of its own. */
const companySource = (id: string, companyId: string | null) => `${id}:${companyId ?? "common"}`;
function byCompany<T extends { companyId: string | null }>(items: T[]) {
  const groups = new Map<string | null, T[]>();
  for (const i of items) groups.set(i.companyId, [...(groups.get(i.companyId) ?? []), i]);
  return [...groups];
}
const total = (rows: object[], key: string) => round2(rows.reduce((t: number, r) => t + num((r as Record<string, unknown>)[key]), 0));

/** Dr Office expenses (salary + bonus − deduction); Cr Salary payable (net), Salary tax payable, Salary advances. */
export function createSalarySheet(input: z.infer<typeof salarySheetSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const ids = input.items.map((i) => i.employeeId);
    if (new Set(ids).size !== ids.length) throw badRequest("An employee appears twice.");
    await lockEmployees(tx, ids);
    const [employees, before, left] = await Promise.all([
      tx.employee.findMany({ where: { id: { in: ids } } }),
      tx.payrollItem.findMany({ where: { employeeId: { in: ids }, run: { month: input.month, cancelledAt: null } }, select: { run: { select: { no: true } }, employee: { select: { name: true } } } }),
      advancesLeft(tx, ids),
    ]);
    if (before.length) throw badRequest(`${before[0].employee.name} is already on salary sheet ${before[0].run.no} of ${monthName(input.month)}.`);
    const byId = new Map(employees.map((e) => [e.id, e]));
    const items = input.items.map((i) => {
      const employee = byId.get(i.employeeId);
      if (!employee) throw notFound("Employee");
      const net = round2(i.salary + i.bonus - i.deduction - i.tax - i.advance);
      if (net < 0) throw badRequest(`More is taken off than ${employee.name} earns.`);
      if (i.advance > (left.get(employee.id) ?? 0) + 0.009) throw badRequest(`${employee.name} has only ${formatMoney(left.get(employee.id) ?? 0)} of advances left to take back.`);
      if (round2(i.salary + i.bonus - i.deduction) <= 0) throw badRequest(`Enter the salary of ${employee.name}, or leave this person out.`);
      return { ...i, net, companyId: employee.companyId };
    });
    const date = monthEnd(input.month);
    const no = await nextDocNo(tx, DOC.SALARY_SHEET, date);
    const run = await tx.payrollRun.create({ data: { no, month: input.month, notes: input.notes, createdBy: actor.id, items: { create: items } } });
    for (const [companyId, rows] of byCompany(items)) {
      const lines: PostingLine[] = [
        { account: ACC.OFFICE, debit: round2(total(rows, "salary") + total(rows, "bonus") - total(rows, "deduction")) },
        { account: ACC.SALARY_PAYABLE, credit: total(rows, "net") },
        { account: ACC.SALARY_TAX, credit: total(rows, "tax") },
        { account: ACC.SALARY_ADVANCES, credit: total(rows, "advance") },
      ];
      await post(tx, { date, business: "CORPORATE_GIFTS", companyId, memo: `Salaries of ${monthName(input.month)} (${rows.length})`, sourceType: "SALARY_SHEET", sourceId: companySource(run.id, companyId), sourceNo: no, createdBy: actor.id, lines });
    }
    return run;
  });
}

const lockRun = (tx: Tx, id: string) => tx.$queryRaw`SELECT "id" FROM "PayrollRun" WHERE "id" = ${id} FOR UPDATE`;

export function cancelSalarySheet(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    await lockRun(tx, id);
    const run = await tx.payrollRun.findUnique({ where: { id }, include: { items: true } });
    if (!run) throw notFound("Salary sheet");
    if (run.cancelledAt) throw badRequest("This salary sheet is already cancelled.");
    if (run.items.some((i) => i.paymentId)) throw badRequest("Salaries of this sheet are already paid. Cancel the payment first.");
    for (const [companyId] of byCompany(run.items)) await reverse(tx, "SALARY_SHEET", companySource(id, companyId), monthEnd(run.month), actor.id);
    return tx.payrollRun.update({ where: { id }, data: { cancelledAt: new Date(), cancelReason: reason } });
  });
}

// ─── Payment ─────────────────────────────────────────────────────────────────

export const salaryPaymentSchema = z.object({ runId: uuid, itemIds: z.array(uuid).min(1, "Choose who is paid"), reference: optionalText, ...paid });

/** Dr Salary payable, Cr the account the chosen salaries are paid from. */
export function paySalaries(input: z.infer<typeof salaryPaymentSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const { itemIds, ...data } = input;
    await lockRun(tx, input.runId);
    const run = await tx.payrollRun.findUnique({ where: { id: input.runId }, include: { items: { where: { id: { in: itemIds }, paymentId: null } } } });
    if (!run) throw notFound("Salary sheet");
    if (run.cancelledAt) throw badRequest("This salary sheet is cancelled.");
    if (run.items.length !== new Set(itemIds).size) throw badRequest("Some of these salaries are already paid. Load the page again.");
    const sum = total(run.items, "net");
    const account = await moneyAccount(tx, input.accountId, input.method);
    const no = await nextDocNo(tx, DOC.SALARY_PAYMENT, input.date);
    const payment = await tx.salaryPayment.create({ data: { ...data, accountId: account.id, amount: sum, no, createdBy: actor.id } });
    await tx.payrollItem.updateMany({ where: { id: { in: itemIds } }, data: { paymentId: payment.id } });
    for (const [companyId, rows] of byCompany(run.items)) {
      const net = total(rows, "net");
      await post(tx, {
        date: input.date,
        business: "CORPORATE_GIFTS",
        companyId,
        memo: `Salaries of ${monthName(run.month)} paid (${rows.length})`,
        sourceType: "SALARY_PAYMENT",
        sourceId: companySource(payment.id, companyId),
        sourceNo: no,
        createdBy: actor.id,
        lines: [
          { account: ACC.SALARY_PAYABLE, debit: net },
          { account: account.code, credit: net },
        ],
      });
    }
    return payment;
  });
}

export function cancelSalaryPayment(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const payment = await tx.salaryPayment.findUnique({ where: { id }, include: { items: true } });
    if (!payment) throw notFound("Salary payment");
    await lockRun(tx, payment.runId);
    const { count } = await tx.salaryPayment.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    if (!count) throw badRequest("This payment is already cancelled.");
    for (const [companyId] of byCompany(payment.items)) await reverse(tx, "SALARY_PAYMENT", companySource(id, companyId), payment.date, actor.id);
    await tx.payrollItem.updateMany({ where: { paymentId: id }, data: { paymentId: null } });
    return payment;
  });
}

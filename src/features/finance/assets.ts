import { z } from "zod";
import { PAYMENT_METHODS } from "@/features/finance/server";
import { COMPANY_NAME, companyIdFor } from "@/features/masters/companies";
import type { FixedAsset } from "@/generated/prisma/client";
import { ACC, moneyAccount, post, reverse } from "@/lib/accounting";
import { badRequest, notFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/actor";
import { DOC, nextDocNo } from "@/lib/doc-no";
import { num, round2 } from "@/lib/money";
import { addMonths, monthEnd, monthField, monthName, monthsBetween, monthStart } from "@/lib/months";
import { db, transaction, type Tx } from "@/lib/prisma/client";
import { amount, dateField, optionalText, optionalUuid, requiredText, todayIso } from "@/lib/validation";

/** Things used for years: the cost becomes an expense month by month, in equal parts. */

export const assetSchema = z
  .object({
    name: requiredText("Name"),
    category: requiredText("Category"),
    companyId: optionalUuid,
    /** Bought on. For something already owned: the day depreciation starts here. */
    date: dateField,
    cost: z.coerce.number().positive("Enter the cost"),
    salvage: amount.default(0),
    lifeMonths: z.coerce.number().int("Enter whole months").min(1, "Enter the months of use").max(600),
    /** Owned before the software was started: no money moves, it is part of the capital. */
    owned: z.boolean().default(false),
    openingDepreciation: amount.default(0),
    method: z.enum(PAYMENT_METHODS).default("BANK"),
    accountId: optionalUuid,
    notes: optionalText,
  })
  .refine((a) => a.salvage + (a.owned ? a.openingDepreciation : 0) < a.cost, { message: "The value at the end and the earlier depreciation must be less than the cost", path: ["salvage"] });

/** Dr Fixed assets; Cr the account it is paid from, or Accumulated depreciation and Capital for something already owned. */
export function createAsset(input: z.infer<typeof assetSchema>, actor: Actor) {
  return transaction(async (tx) => {
    const { owned, method, accountId, openingDepreciation, ...data } = input;
    const companyId = await companyIdFor(input.companyId, tx);
    const account = owned ? null : await moneyAccount(tx, accountId, method);
    const opening = owned ? round2(openingDepreciation) : 0;
    const no = await nextDocNo(tx, DOC.ASSET, input.date);
    const asset = await tx.fixedAsset.create({ data: { ...data, companyId, openingDepreciation: opening, accountId: account?.id ?? null, no, createdBy: actor.id } });
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId,
      memo: `${owned ? "Already owned" : "Bought"}: ${input.name}`,
      sourceType: "FIXED_ASSET",
      sourceId: asset.id,
      sourceNo: no,
      createdBy: actor.id,
      lines: [
        { account: ACC.FIXED_ASSETS, debit: input.cost },
        ...(account ? [{ account: account.code, credit: input.cost }] : [{ account: ACC.DEPRECIATED, credit: opening }, { account: ACC.CAPITAL, credit: round2(input.cost - opening) }]),
      ],
    });
    return asset;
  });
}

/** Months of use left at the start: those already depreciated before are taken off. */
function monthsOf(asset: { cost: unknown; salvage: unknown; openingDepreciation: unknown; lifeMonths: number }) {
  const total = round2(num(asset.cost) - num(asset.salvage));
  const monthly = total / asset.lifeMonths;
  const left = round2(total - num(asset.openingDepreciation));
  return { monthly, left, months: Math.max(1, Math.round(left / monthly)) };
}

/** Depreciation of the n-th month (0 = first). The last one takes the rounding, so the sum is exact. */
export function depreciationOf(asset: Parameters<typeof monthsOf>[0], n: number) {
  const { left, months } = monthsOf(asset);
  if (n < 0 || n >= months) return 0;
  const upTo = (k: number) => (k >= months ? left : round2((left * k) / months));
  return round2(upTo(n + 1) - upTo(n));
}

/** Posts every missing month up to and with `last`: Dr Depreciation, Cr Accumulated depreciation, on the last day of the month. */
async function depreciate(tx: Tx, asset: FixedAsset, last: Date, actor: Actor) {
  await tx.$queryRaw`SELECT "id" FROM "FixedAsset" WHERE "id" = ${asset.id} FOR UPDATE`;
  const posted = new Set((await tx.assetDepreciation.findMany({ where: { assetId: asset.id }, select: { month: true } })).map((d) => d.month.getTime()));
  const start = monthStart(asset.date);
  let total = 0;
  for (let n = 0; n <= monthsBetween(start, last); n++) {
    const value = depreciationOf(asset, n);
    const month = addMonths(start, n);
    if (!value || posted.has(month.getTime())) continue;
    const row = await tx.assetDepreciation.create({ data: { assetId: asset.id, month, amount: value } });
    await post(tx, {
      date: monthEnd(month),
      business: "CORPORATE_GIFTS",
      companyId: asset.companyId,
      memo: `Depreciation of ${asset.name}, ${monthName(month)}`,
      sourceType: "DEPRECIATION",
      sourceId: row.id,
      sourceNo: asset.no,
      createdBy: actor.id,
      lines: [
        { account: ACC.DEPRECIATION, debit: value },
        { account: ACC.DEPRECIATED, credit: value },
      ],
    });
    total = round2(total + value);
  }
  return total;
}

export const depreciationSchema = z.object({ month: monthField });

/** Depreciation of all assets up to the end of a month that is over. Running it again posts nothing twice. */
export async function runDepreciation({ month }: z.infer<typeof depreciationSchema>, actor: Actor) {
  if (monthEnd(month).toISOString().slice(0, 10) > todayIso()) throw badRequest("This month is not over yet.");
  return transaction(async (tx) => {
    const assets = await tx.fixedAsset.findMany({ where: { cancelledAt: null, disposedAt: null, date: { lte: monthEnd(month) } }, orderBy: { no: "asc" } });
    let total = 0;
    for (const asset of assets) total = round2(total + (await depreciate(tx, asset, month, actor)));
    return { total };
  });
}

export const disposalSchema = z.object({ date: dateField, soldFor: amount.default(0), method: z.enum(PAYMENT_METHODS).default("BANK"), accountId: optionalUuid });

/**
 * Sold or scrapped. The months before it are depreciated first; the difference between the price and
 * what it was still worth is a loss (or gain).
 */
export function disposeAsset(id: string, input: z.infer<typeof disposalSchema>, actor: Actor) {
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "FixedAsset" WHERE "id" = ${id} FOR UPDATE`;
    const asset = await tx.fixedAsset.findUnique({ where: { id } });
    if (!asset || asset.cancelledAt) throw notFound("Asset");
    if (asset.disposedAt) throw badRequest("This asset is already sold or scrapped.");
    if (input.date < asset.date) throw badRequest("It cannot be sold before it was bought.");
    if (await tx.assetDepreciation.findFirst({ where: { assetId: id, month: { gte: monthStart(input.date) } } })) throw badRequest("Depreciation is already posted for this month or a later one. Choose a later date.");
    await depreciate(tx, asset, addMonths(input.date, -1), actor);
    const { _sum } = await tx.assetDepreciation.aggregate({ where: { assetId: id }, _sum: { amount: true } });
    const depreciated = round2(num(asset.openingDepreciation) + num(_sum.amount));
    const account = input.soldFor > 0 ? await moneyAccount(tx, input.accountId, input.method) : null;
    const loss = round2(num(asset.cost) - depreciated - input.soldFor);
    await post(tx, {
      date: input.date,
      business: "CORPORATE_GIFTS",
      companyId: asset.companyId,
      memo: `${account ? "Sold" : "Scrapped"}: ${asset.name}`,
      sourceType: "ASSET_DISPOSAL",
      sourceId: id,
      sourceNo: asset.no,
      createdBy: actor.id,
      lines: [
        ...(account ? [{ account: account.code, debit: input.soldFor }] : []),
        { account: ACC.DEPRECIATED, debit: depreciated },
        { account: ACC.ASSET_SALE, debit: Math.max(0, loss), credit: Math.max(0, -loss) },
        { account: ACC.FIXED_ASSETS, credit: num(asset.cost) },
      ],
    });
    return tx.fixedAsset.update({ where: { id }, data: { disposedAt: input.date, soldFor: input.soldFor, soldAccountId: account?.id ?? null } });
  });
}

/** An asset entered by mistake: the purchase and its depreciation are taken back, each on its own date. */
export function cancelAsset(id: string, reason: string, actor: Actor) {
  return transaction(async (tx) => {
    const { count } = await tx.fixedAsset.updateMany({ where: { id, cancelledAt: null, disposedAt: null }, data: { cancelledAt: new Date(), cancelReason: reason } });
    const asset = await tx.fixedAsset.findUnique({ where: { id }, include: { depreciation: true } });
    if (!asset) throw notFound("Asset");
    if (!count) throw badRequest("This asset is already cancelled, sold or scrapped.");
    for (const d of asset.depreciation) await reverse(tx, "DEPRECIATION", d.id, monthEnd(d.month), actor.id);
    await reverse(tx, "FIXED_ASSET", id, asset.date, actor.id);
    return asset;
  });
}

export async function listAssets() {
  const rows = await db().fixedAsset.findMany({ orderBy: [{ date: "desc" }, { no: "desc" }], include: { company: COMPANY_NAME, account: { select: { name: true } }, depreciation: { select: { month: true, amount: true } } } });
  return rows.map(({ depreciation, ...a }) => {
    const depreciated = round2(num(a.openingDepreciation) + depreciation.reduce((t, d) => t + num(d.amount), 0));
    const gone = !!a.disposedAt || !!a.cancelledAt;
    return { ...a, monthly: round2(monthsOf(a).monthly), depreciated, bookValue: gone ? 0 : round2(num(a.cost) - depreciated), lastMonth: depreciation.reduce<Date | null>((t, d) => (!t || d.month > t ? d.month : t), null) };
  });
}

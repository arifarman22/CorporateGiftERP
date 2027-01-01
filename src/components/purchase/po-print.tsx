"use client";

import { PageMargins, type PrintCompany } from "@/components/erp/print-doc";
import { round2 } from "@/lib/money";
import { poTotals } from "@/lib/po-total";

interface PrintedPo {
  no: string;
  date: string;
  expectedDate: string | null;
  status: string;
  notes: string | null;
  vatPct: number;
  discount: number;
  transportCharge: number;
  prNo: string | null;
  prDate: string | null;
  deliveryPlace: string | null;
  partialDelivery: string | null;
  paymentTerms: string | null;
  tolerance: string | null;
  taxTerms: string | null;
  otherCondition: string | null;
  cc: string | null;
  supplier: { code: string; name: string; address: string | null; country: string | null; phone: string | null; paymentTerms: string | null };
  company: PrintCompany;
  giftOrder: { no: string; date: string } | null;
  items: { id: string; lineNo: number; description: string; spec: string | null; packSize: string | null; qty: number; unitCost: number; product: { sku: string; unit: string } }[];
}

const bdt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 2026-11-24 → 24.11.2026 */
const day = (v: string | null) => (v ? v.slice(0, 10).split("-").reverse().join(".") : "");
/** An address as typed. */
const inLines = (v: string | null) => (v ?? "").trim();

const cell = "border border-black px-1 py-0.5 align-top";
const num = `${cell} text-right tabular-nums`;

/** Purchase order in the usual form of the pharmaceutical companies: hidden on screen, printed instead of the page. Without VAT, its columns and its amount in the total are left out. */
export function PurchaseOrderPrint({ po, withVat }: { po: PrintedPo; withVat: boolean }) {
  const { company, supplier } = po;
  const t = poTotals(po);
  const logo = company.logoUrl ?? (company.isDefault ? "/brand/letterhead.svg" : null);
  // The VAT of the lines adds up to that of the total.
  const rounded = po.items.map((i) => {
    const net = round2(i.qty * i.unitCost);
    return { ...i, net, vat: round2((net * po.vatPct) / 100) };
  });
  const rest = round2(t.vat - rounded.reduce((s, i) => s + i.vat, 0));
  const lines = rounded.map((i, n) => (n === rounded.length - 1 ? { ...i, vat: round2(i.vat + rest) } : i));
  const conditions: [string, string | null][] = [
    ["Partial Delivery", po.partialDelivery],
    ["Terms of Payment", po.paymentTerms ?? supplier.paymentTerms],
    ["Tolerance", po.tolerance],
    ["TDS & VDS", po.taxTerms],
    ["Note", po.notes],
    ["Other Condition", po.otherCondition],
    ["Currency", "BDT"],
    ...(withVat ? [] : [["VAT", "The prices are excluding VAT"] as [string, string]]),
    ["CC", po.cc],
  ];
  const numbers: [string, string][] = [
    ["PO No.", po.no],
    ["PO Date", day(po.date)],
    ["PR No", po.prNo ?? po.giftOrder?.no ?? ""],
    ["PR Date", day(po.prDate ?? (po.prNo ? null : (po.giftOrder?.date ?? null)))],
  ];
  const sums: [string, number][] = [["Less : Discount", po.discount], ["Transport Chrg", po.transportCharge], ["Grand Total", withVat ? t.grand : round2(t.grand - t.vat)]];
  return (
    <div className="po-print hidden min-h-[268mm] flex-col bg-white font-[Arial,Helvetica,sans-serif] text-[10.5px] leading-[1.45] text-black print:flex">
      <PageMargins />
      <header className="relative min-h-[20mm] border-b border-black pb-3 text-center text-[11.5px]">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- printed at once; the optimizer cannot help an SVG or a private upload
          <img src={logo} alt="" className="absolute top-0 left-0 max-h-[17mm] max-w-[36mm] object-contain object-left-top" />
        )}
        <div className="mx-[38mm]">
          <p className="text-[20px] leading-tight font-bold">{company.name}</p>
          {company.address && <p><b>Head Office:</b> {company.address.split("\n").join(" ")}</p>}
          <p>
            {company.phone && <><b>Phone:</b> {company.phone}</>}
            {company.phone && company.email && ", "}
            {company.email && <><b>E-mail:</b> {company.email}</>}
          </p>
          {company.registeredAddress && company.registeredAddress !== company.address && <p><b>Registered Address:</b> {company.registeredAddress.split("\n").join(" ")}</p>}
          {company.binNo && <p><b>BIN:</b> {company.binNo}</p>}
        </div>
      </header>
      <h1 className="mx-auto mt-1 border-b border-black px-1 text-[18px] font-bold">Purchase Order</h1>
      {(po.status === "PENDING_APPROVAL" || po.status === "CANCELLED") && <p className="mt-1 text-center text-[12px] font-bold">{po.status === "CANCELLED" ? "CANCELLED" : "DRAFT: NOT APPROVED YET"}</p>}

      <section className="mt-6 grid grid-cols-[1fr_1fr_1fr] gap-4">
        <div>
          <p>Vendor ID : {supplier.code}</p>
          <p>Vendor Name &amp; Address :</p>
          <p className="uppercase">{supplier.name}</p>
          <p className="whitespace-pre-line">{inLines(supplier.address)}</p>
          {supplier.country && !inLines(supplier.address).toLowerCase().includes(supplier.country.toLowerCase()) && <p>{supplier.country}</p>}
          {supplier.phone && <p>{supplier.phone}</p>}
        </div>
        <table className="self-start text-[11.5px]">
          <tbody>
            {numbers.map(([label, value]) => (
              <tr key={label}>
                <td className="w-[20mm]">{label}</td>
                <td>: {value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <p className="text-[11.5px] font-bold">Place Of Delivery</p>
          <p className="whitespace-pre-line">{po.deliveryPlace ?? `${company.name}\n${inLines(company.address)}`}</p>
        </div>
      </section>

      <section className="mt-8">
        <p>Dear Sir,</p>
        <p>Please Supply and deliver the following items subject to the instructions and condition set out below</p>
        <table className="mt-1">
          <tbody>
            {conditions.map(([label, value]) => (
              <tr key={label}>
                <td className="w-[46mm] py-0.5 align-top text-[11.5px] font-bold">{label}</td>
                <td className="w-[6mm] py-0.5 align-top font-bold">:</td>
                <td className="py-0.5 align-top whitespace-pre-line">{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <table className="mt-3 w-full border-collapse text-[11px]">
        <thead>
          <tr className="text-left">
            {["SL No.", "Material", "Description", "Spec", "Order Unit", "Pack size", "Quantity", "Unit Price (VAT Excluded)", "Total Price (VAT Excluded)", ...(withVat ? ["VAT Amount", "Total Price (VAT Included)"] : []), "Delivery Date"].map((h) => (
              <th key={h} className={`${cell} font-bold`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((i) => (
            <tr key={i.id} className="break-inside-avoid">
              <td className={cell}>{i.lineNo}</td>
              <td className={`${cell} ${i.product.sku.length > 14 ? "break-all" : "whitespace-nowrap"}`}>{i.product.sku}</td>
              <td className={`${cell} whitespace-pre-line`}>{i.description}</td>
              <td className={cell}>{i.spec}</td>
              <td className={cell}>{i.product.unit}</td>
              <td className={cell}>{i.packSize}</td>
              <td className={num}>{i.qty.toLocaleString("en-US")}</td>
              <td className={num}>{bdt(i.unitCost)}</td>
              <td className={num}>{bdt(i.net)}</td>
              {withVat && <td className={num}>{bdt(i.vat)}</td>}
              {withVat && <td className={num}>{bdt(i.net + i.vat)}</td>}
              <td className={`${cell} text-[10px]`}>{day(po.expectedDate)}</td>
            </tr>
          ))}
          <tr className="break-inside-avoid">
            <td colSpan={7} />
            <td className="px-1 py-1 text-[10px]">Total</td>
            <td className={num}>{bdt(t.net)}</td>
            {withVat && <td className={num}>{bdt(t.vat)}</td>}
            {withVat && <td className={num}>{bdt(t.withVat)}</td>}
            <td />
          </tr>
          {sums.map(([label, value]) => (
            <tr key={label} className="break-inside-avoid">
              <td colSpan={7} />
              <td colSpan={withVat ? 3 : 1} className="px-1 py-1 text-[10px]">{label}</td>
              <td className={num}>{bdt(value)}</td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="mt-auto break-inside-avoid pt-16">
        <p className="max-w-[70mm] text-[11.5px] font-bold">For {company.name}</p>
        <p className="mt-14 w-[36mm] border-t border-black pt-1 text-[11.5px] font-bold">Authorized Signatory</p>
        <p className="mt-3 flex items-center gap-2 text-[13px] before:h-px before:flex-1 before:bg-black after:h-px after:flex-1 after:bg-black">
          <span className="underline underline-offset-4">{company.name}</span>
        </p>
      </footer>
    </div>
  );
}

"use client";

import { Mail, MapPin, Phone } from "lucide-react";
import type { ReactNode } from "react";
import type { PrintCompany } from "@/components/erp/print-doc";
import { cn } from "@/lib/cn";
import { takaInWords } from "@/lib/amount-words";
import { round2 } from "@/lib/money";

interface PrintedQuotation {
  no: string;
  revision: number;
  date: string;
  validUntil: string | null;
  discount: number;
  vatPct: number;
  aitPct: number;
  terms: string | null;
  company: PrintCompany;
  customer: { name: string; billingAddress: string | null };
  items: { id: string; lineNo: number; description: string; details: string | null; photo: string | null; qty: number; unitPrice: number }[];
  totals: { net: number; total: number };
}

const bdt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** CG-QT-26-00003 rev 1 → PL/QTD/2026/003-R1, with the short code of the company. */
export function quotationId(no: string, revision: number, code = "PL") {
  const [, year, serial] = /-(\d{2})-(\d+)$/.exec(no) ?? [];
  return `${year ? `${code}/QTD/20${year}/${String(Number(serial)).padStart(3, "0")}` : no}${revision ? `-R${revision}` : ""}`;
}

/** "17th day of December,2026" with the ending raised. */
function LongDate({ value }: { value: string }) {
  const d = new Date(value);
  const day = d.getUTCDate();
  const end = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return (
    <>
      {day}
      <sup>{end}</sup> day of {d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })},{d.getUTCFullYear()}
    </>
  );
}

/**
 * What the customer sees, with the VAT in every price or without it. The rounded unit price times the quantity
 * is the line total, so the lines add up; what is left to the agreed total is the discount.
 */
function printedPrices(q: PrintedQuotation, vatPct: number, agreed: number) {
  const lines = q.items.map((i) => {
    const total = round2(round2(i.unitPrice * i.qty) * (1 + vatPct / 100));
    return { ...i, total, unit: i.qty ? round2(total / i.qty) : 0 };
  });
  const sum = round2(lines.reduce((t, l) => t + l.total, 0));
  return { lines, sum, less: round2(sum - agreed) };
}

/** Quotation on the letterhead of its company: hidden on screen, printed instead of the page. */
export function QuotationPrint({ q, showVat }: { q: PrintedQuotation; showVat: boolean }) {
  const { company } = q;
  // The drawn letterhead is that of the main company; the others have their logo, or just their name.
  const letterhead = company.logoUrl ?? (company.isDefault ? "/brand/letterhead.svg" : null);
  const total = showVat ? q.totals.total : q.totals.net;
  const { lines, sum, less } = printedPrices(q, showVat ? q.vatPct : 0, total);
  const days = q.validUntil ? Math.round((Date.parse(q.validUntil) - Date.parse(q.date)) / 86_400_000) : null;
  const terms = (q.terms ?? "").replaceAll("{days}", days === null ? "15" : String(days)).replaceAll("{company}", company.name).split("\n").map((l) => l.trim().replace(/^\d+[.)]\s*/, "")).filter(Boolean);
  const taxes = [showVat && q.vatPct > 0 && "VAT", q.aitPct > 0 && "AIT"].filter(Boolean).join(" & ");
  const note = [taxes && `The Price is Included ${taxes}`, !showVat && "The Price is Excluding VAT"].filter(Boolean).join(". ");
  const address = (company.registeredAddress ?? company.address ?? "").split("\n").filter(Boolean);
  return (
    <div className="quotation-print hidden min-h-[297mm] flex-col bg-white pt-[7mm] pb-[9mm] font-[Calibri,Carlito,Arial,sans-serif] text-[14px] leading-[1.35] text-black [print-color-adjust:exact] print:flex">
      {letterhead ? (
        // eslint-disable-next-line @next/next/no-img-element -- printed at once; the optimizer cannot help an SVG or a private upload
        <img src={letterhead} alt={company.name} className="ml-[6mm] max-h-[30mm] w-[61mm] self-start object-contain object-left" />
      ) : (
        <p className="ml-[8.5mm] text-[30px] leading-tight font-bold">{company.name}</p>
      )}
      <div className="mt-[7mm] mr-[4.5mm] ml-[8.5mm] flex items-start justify-between gap-6">
        <div className="max-w-[90mm]">
          <p className="mb-2 font-[Arial,sans-serif] font-bold">To,</p>
          <p className="font-bold">{q.customer.name}</p>
          <p className="whitespace-pre-line">{q.customer.billingAddress}</p>
        </div>
        <div className="border-[1.5px] border-black pt-[7mm] pr-2 pb-1 pl-4 text-right font-bold">
          <p>Quotation:</p>
          <p>
            Date: <LongDate value={q.date} />
          </p>
          <p>ID: {quotationId(q.no, q.revision, company.code)}</p>
        </div>
      </div>
      <Gap className="max-h-[25mm]" />

      <div className="relative mx-[4.5mm]">
        {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
        {letterhead && <img src={letterhead} alt="" className="absolute top-[62%] left-[53%] w-[142mm] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-15" />}
        <table className="relative w-full border-collapse text-[13px]">
          <thead className="font-[Arial,sans-serif]">
            <tr className="h-[17mm] text-center font-bold">
              {HEAD.map(([label, width]) => (
                <th key={label} className={cn(cell, width)}>{label}</th>
              ))}
              <th className={cn(cell, "w-[21mm]")}>Unit Price{showVat ? q.vatPct > 0 && " (VAT Included)" : " (Excluding VAT)"}</th>
              <th className={cn(cell, "w-[27mm]")}>Total</th>
            </tr>
          </thead>
          <tbody className="font-bold">
            {lines.map((l, i) => (
              <tr key={l.id} className="break-inside-avoid text-center">
                <td className={cell}>{i + 1}</td>
                <td className={cell}>{l.description}</td>
                <td className={cn(cell, "h-[34mm] p-0.5")}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- private upload; the optimizer cannot fetch it */}
                  {l.photo && <img src={l.photo} alt={l.description} className="mx-auto max-h-[33mm] max-w-[25.5mm] object-contain" />}
                </td>
                <td className={cn(cell, "text-left align-top leading-[1.45] whitespace-pre-line")}>{l.details}</td>
                <td className={cell}>{l.qty.toLocaleString("en-US")}</td>
                <td className={cell}>{Number.isInteger(l.unit) ? l.unit.toLocaleString("en-US") : bdt(l.unit)}</td>
                <td className={cn(cell, "whitespace-nowrap")}>BDT {bdt(l.total)}</td>
              </tr>
            ))}
            {Math.abs(less) > 0.009 && (
              <>
                <SumRow label="Subtotal" value={sum} />
                <SumRow label={less > 0 ? "Discount" : "Rounding"} value={-less} />
              </>
            )}
            <SumRow label="Grand Total" value={total} />
            <tr className="break-inside-avoid text-center">
              <td colSpan={7} className={cell}>Amount (in words): {takaInWords(total)}</td>
            </tr>
            {note && (
              <tr className="break-inside-avoid text-center">
                <td colSpan={7} className={cell}>
                  <span className="text-[#ff0000]">Note:</span> {note}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Gap className="max-h-[17mm]" />

      {terms.length > 0 && (
        <div className="mx-[9.5mm] break-inside-avoid font-[Arial,sans-serif]">
          <p className="font-bold">Terms and Conditions:</p>
          {terms.map((t, i) => (
            <Term key={i} no={i + 1} text={t} />
          ))}
        </div>
      )}
      <Gap className="max-h-[25mm]" />

      <div className="mx-[9.5mm] break-inside-avoid font-[Arial,sans-serif]">
        <p>Thanking You,</p>
        <p>Operation Team</p>
        <p className="font-bold">{company.name}</p>
      </div>

      <div className="mt-auto break-inside-avoid pt-6">
        <p className="text-center font-[Arial,sans-serif] text-[15.5px]">Note: This is computer generate copy no need any seal or signature</p>
        <div className="mt-[6mm] flex items-start justify-between border-t-[2.5px] border-black pt-1 pr-[4mm] pl-[8.5mm]">
          <div className="flex flex-col pt-1 text-[18px] leading-[1.38]">
            {company.phone && <Contact icon={<Phone />}>{company.phone}</Contact>}
            {company.email && <Contact icon={<Mail />}>{company.email}</Contact>}
            {company.address && <Contact icon={<MapPin />}>{company.address}</Contact>}
          </div>
          {address.length > 0 && (
            <div className="text-[16.5px] leading-[1.25]">
              <p>Registered Address:</p>
              {address.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Column heads with their widths; the item details take what is left. */
const HEAD = [["Sl No", "w-[7.5mm]"], ["Item Name", "w-[25mm]"], ["Picture", "w-[27mm]"], ["Item Details", ""], ["Quantity", "w-[15mm]"]];
const cell = "border border-black px-0.5 py-1";

/** White space between two parts, up to its height; a long quotation uses less of it. */
const Gap = ({ className }: { className: string }) => <div className={cn("min-h-[4mm] flex-1", className)} />;

function SumRow({ label, value }: { label: string; value: number }) {
  return (
    <tr className="break-inside-avoid">
      <td className={cell} />
      <td colSpan={5} className={cn(cell, "text-right")}>{label}</td>
      <td className={cn(cell, "text-center whitespace-nowrap")}>BDT {bdt(value)}</td>
    </tr>
  );
}

/** One condition with its heading (up to the colon) in bold; the delivery time stands out in red. */
function Term({ no, text }: { no: number; text: string }) {
  const [, head, rest] = /^([^:]{2,40}:)\s*(.*)$/.exec(text) ?? ["", "", text];
  return (
    <p>
      <span className="font-bold">
        {no}. {head}{" "}
      </span>
      <span className={/^delivery/i.test(head) ? "font-bold text-[#ff0000]" : undefined}>{rest.split(/("[^"]+")/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))}</span>
    </p>
  );
}

function Contact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-3">
      <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-black text-[#4fb0e5] [&>svg]:size-[11px] [&>svg]:fill-current [&>svg]:stroke-black [&>svg]:stroke-1">{icon}</span>
      <span className="whitespace-pre-line">{children}</span>
    </p>
  );
}

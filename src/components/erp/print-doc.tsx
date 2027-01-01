"use client";

import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo-mark";
import { cn } from "@/lib/cn";
import { useApi } from "./kit";

/** The company of ours a document comes from. */
export interface PrintCompany {
  name: string;
  address: string | null;
  registeredAddress: string | null;
  phone: string | null;
  email: string | null;
  binNo: string | null;
  code?: string;
  logoUrl?: string | null;
  isDefault?: boolean;
}

export function useCompany() {
  return useApi<{ company: PrintCompany; gifts: { minMarginPct: number; defaultTerms: string } }>("/api/settings", { live: false }).data;
}

/**
 * Margins on every page of the paper, with the page number at the bottom. The empty boxes keep the
 * browser from printing its own address and date there. Other pages print without margins (globals.css).
 */
export const PageMargins = () => <style>{`@page { margin: 9mm 9mm 14mm; @top-left { content: "" } @top-center { content: "" } @top-right { content: "" } @bottom-left { content: "" } @bottom-center { content: "" } @bottom-right { content: "Page No: " counter(page) "/" counter(pages); font: 11px Arial, sans-serif; vertical-align: top } }`}</style>;

/**
 * Customer-facing document (quotation, challan, invoice, PO). Hidden on screen and printed
 * instead of the page (Print → Save as PDF gives the PDF).
 */
export function PrintDoc({
  company: own,
  title,
  meta,
  party,
  partyLabel = "To",
  children,
  footer,
  signatures = ["Prepared by", "Authorised signature"],
}: {
  /** Left out: the main company. */
  company?: PrintCompany | null;
  title: string;
  meta: [string, ReactNode][];
  party: { name: string; lines: (string | null | undefined)[] };
  partyLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  signatures?: string[];
}) {
  const main = useCompany()?.company;
  const company = own ?? main;
  return (
    <div className="hidden bg-white text-[12px] text-black print:block">
      <PageMargins />
      <header className="flex items-start justify-between border-b-2 border-[#12468a] pb-3">
        <div>
          <p className="flex items-center gap-2 text-xl font-bold text-[#0b2b5c]">
            {company?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- private upload; the optimizer cannot fetch it
              <img src={company.logoUrl} alt="" className="max-h-12 max-w-40 object-contain" />
            ) : (
              // The mark is that of the main company only.
              company?.isDefault !== false && <LogoMark className="[print-color-adjust:exact]" />
            )}
            {company?.name ?? "Pharma Logics"}
          </p>
          {company?.address && <p className="whitespace-pre-line">{company.address}</p>}
          <p>{[company?.phone, company?.email].filter(Boolean).join(" · ")}</p>
          {company?.binNo && <p>BIN: {company.binNo}</p>}
        </div>
        <div className="text-right">
          <p className="text-lg font-bold tracking-wide uppercase">{title}</p>
          <table className="ml-auto mt-1">
            <tbody>
              {meta.map(([k, v]) => (
                <tr key={k}>
                  <td className="pr-3 text-slate-600">{k}</td>
                  <td className="font-semibold">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </header>
      <section className="my-4">
        <p className="text-slate-600">{partyLabel}</p>
        <p className="font-semibold">{party.name}</p>
        {party.lines.filter(Boolean).map((l, i) => (
          <p key={i} className="whitespace-pre-line">
            {l}
          </p>
        ))}
      </section>
      {children}
      {footer && <section className="mt-4">{footer}</section>}
      <footer className="mt-16 grid gap-16" style={{ gridTemplateColumns: `repeat(${signatures.length}, 1fr)` }}>
        {signatures.map((s) => (
          <p key={s} className="border-t border-black pt-1 text-center">
            {s}
          </p>
        ))}
      </footer>
    </div>
  );
}

/** Table for printed documents. */
export function PrintTable({ head, rows, foot, numeric = [] }: { head: string[]; rows: ReactNode[][]; foot?: [string, ReactNode][]; numeric?: number[] }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="bg-slate-100">
          {head.map((h, i) => (
            <th key={h} className={cn("border border-slate-300 px-2 py-1 text-left", numeric.includes(i) && "text-right")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={cn("border border-slate-300 px-2 py-1 align-top", numeric.includes(j) && "text-right tabular-nums")}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {foot && (
        <tfoot>
          {foot.map(([k, v]) => (
            <tr key={k}>
              <td colSpan={head.length - 1} className="border border-slate-300 px-2 py-1 text-right font-semibold">
                {k}
              </td>
              <td className="border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums">{v}</td>
            </tr>
          ))}
        </tfoot>
      )}
    </table>
  );
}

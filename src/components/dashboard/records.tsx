"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { date, LineTable, Loaded, money, Panel, Status, Td, useApi } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import type { DashboardFilters } from "./filters";

interface Inquiry {
  id: string;
  no: string;
  date: string;
  status: string;
  dueDate: string | null;
  ownerId: string | null;
  ownerName: string | null;
  customer: { id: string; name: string };
}
interface Order {
  id: string;
  no: string;
  status: string;
  deliveryDate: string | null;
  deliveredPct: number;
  released: boolean;
  direct: boolean;
  total: number;
  customer: { id: string; name: string };
  owner: { id: string; name: string | null } | null;
}

// The same rules as the counts in features/dashboard/server.ts, so a list always matches its tile.
const INQUIRIES: Record<string, { title: string; anyDate?: boolean; statuses?: string[] }> = {
  received: { title: "Inquiries received in this period" },
  pending: { title: "Inquiries not quoted yet", statuses: ["NEW", "SOURCING"] },
  quoted: { title: "Quoted, waiting for the customer", statuses: ["QUOTED"] },
  won: { title: "Inquiries won", statuses: ["WON"] },
  lost: { title: "Inquiries lost", statuses: ["LOST"] },
  open: { title: "All open inquiries, any date", statuses: ["NEW", "SOURCING", "QUOTED"], anyDate: true },
};
const live = (o: Order) => o.status !== "CLOSED" && o.status !== "CANCELLED";
const ORDERS: Record<string, { title: string; match: (o: Order, today: string) => boolean }> = {
  withRfq: { title: "Open orders with RFQ", match: (o) => live(o) && !o.direct },
  direct: { title: "Open orders without RFQ", match: (o) => live(o) && o.direct },
  release: { title: "Orders to release", match: (o) => live(o) && !o.released && o.status !== "DELIVERED" },
  confirmed: { title: "Confirmed orders", match: (o) => o.status === "CONFIRMED" },
  purchasing: { title: "Orders being purchased", match: (o) => o.status === "IN_PROCUREMENT" },
  partly: { title: "Orders partly delivered", match: (o) => o.status === "PARTIALLY_DELIVERED" },
  delivered: { title: "Orders delivered, not closed", match: (o) => o.status === "DELIVERED" },
  late: {
    title: "Late deliveries",
    match: (o, today) => live(o) && !!o.deliveryDate && o.deliveryDate.slice(0, 10) < today && o.deliveredPct < 100,
  },
};

const FIRST = 8;

/** The records behind the clicked tile, when that tile is one of `of`. */
export function TileRecords({ f, of, onClose }: { f: DashboardFilters; of: "inquiries" | "orders"; onClose: () => void }) {
  if (of === "inquiries") return INQUIRIES[f.show] ? <InquiryRecords key={f.show} f={f} onClose={onClose} /> : null;
  return ORDERS[f.show] ? <OrderRecords key={f.show} f={f} onClose={onClose} /> : null;
}

function InquiryRecords({ f, onClose }: { f: DashboardFilters; onClose: () => void }) {
  const state = useApi<Inquiry[]>("/api/gifts/inquiries");
  const view = INQUIRIES[f.show];
  const match = (r: Inquiry) =>
    (!f.customerId || r.customer.id === f.customerId) &&
    (!f.ownerId || r.ownerId === f.ownerId) &&
    (view.anyDate || (r.date.slice(0, 10) >= f.from && r.date.slice(0, 10) <= f.to)) &&
    (!view.statuses || view.statuses.includes(r.status));
  return (
    <RecordsPanel title={view.title} onClose={onClose}>
      <Loaded state={state}>
        {(all) => (
          <Rows
            rows={all.filter(match)}
            head={["Inquiry", "Date", "Customer", "Employee", "Quotation Submission Due", "Status"]}
            row={(r) => (
              <tr key={r.id} className="hover:bg-grid-hover">
                <RecordLink href={`/gifts/inquiries/${r.id}`} no={r.no} />
                <Td className="whitespace-nowrap">{date(r.date)}</Td>
                <Td>{r.customer.name}</Td>
                <Td>{r.ownerName ?? "—"}</Td>
                <Td className="whitespace-nowrap">{r.dueDate ? date(r.dueDate) : "—"}</Td>
                <Td><Status status={r.status} /></Td>
              </tr>
            )}
          />
        )}
      </Loaded>
    </RecordsPanel>
  );
}

function OrderRecords({ f, onClose }: { f: DashboardFilters; onClose: () => void }) {
  const state = useApi<Order[]>("/api/gifts/orders");
  const view = ORDERS[f.show];
  const today = new Date().toISOString().slice(0, 10);
  const match = (o: Order) => (!f.customerId || o.customer.id === f.customerId) && (!f.ownerId || o.owner?.id === f.ownerId) && view.match(o, today);
  return (
    <RecordsPanel title={view.title} onClose={onClose}>
      <Loaded state={state}>
        {(all) => (
          <Rows
            rows={all.filter(match)}
            head={["Order", "Customer", "Delivery by", "Delivered", "Value", "Status"]}
            row={(o) => (
              <tr key={o.id} className="hover:bg-grid-hover">
                <RecordLink href={`/gifts/orders/${o.id}`} no={o.no} />
                <Td>{o.customer.name}</Td>
                <Td className="whitespace-nowrap">{o.deliveryDate ? date(o.deliveryDate) : "—"}</Td>
                <Td num>{o.deliveredPct}%</Td>
                <Td num>{money(o.total)}</Td>
                <Td><Status status={o.status} /></Td>
              </tr>
            )}
          />
        )}
      </Loaded>
    </RecordsPanel>
  );
}

function RecordsPanel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div id="tile-records">
      <Panel
        title={title}
        flush
        className="border-accent-strong"
        actions={
          <button type="button" aria-label="Close list" title="Close list" onClick={onClose} className="grid size-8 place-items-center rounded text-ink-muted hover:bg-control focus-visible:outline-2">
            <X aria-hidden="true" className="size-4" />
          </button>
        }
      >
        {children}
      </Panel>
    </div>
  );
}

function RecordLink({ href, no }: { href: string; no: string }) {
  return (
    <Td className="whitespace-nowrap">
      <Link href={href} className="rounded-sm text-xs font-semibold text-accent-strong hover:underline focus-visible:outline-2 dark:text-accent">
        {no}
      </Link>
    </Td>
  );
}

function Rows<T>({ rows, head, row }: { rows: T[]; head: string[]; row: (r: T) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return <p className="px-4 py-5 text-[13px] text-ink-muted">Nothing here with these filters.</p>;
  return (
    <>
      <LineTable head={head}>{(all ? rows : rows.slice(0, FIRST)).map(row)}</LineTable>
      {rows.length > FIRST && (
        <div className="border-t border-line p-2 text-center">
          <Button size="sm" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</Button>
        </div>
      )}
    </>
  );
}

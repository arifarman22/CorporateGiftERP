"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PrintDoc, PrintTable, type PrintCompany } from "@/components/erp/print-doc";
import { Activities, Attachments } from "@/components/erp/record-extras";
import { date, Facts, LineTable, Loaded, Panel, qty, Td, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";

interface Delivery {
  id: string;
  no: string;
  date: string;
  receivedBy: string | null;
  vehicleNo: string | null;
  podRef: string | null;
  notes: string | null;
  warehouse: { name: string };
  order: { id: string; no: string; customerPoNo: string | null; deliveryAddress: string | null; company: PrintCompany; customer: { name: string; billingAddress: string | null; deliveryAddress: string | null; phone: string | null } };
  items: { id: string; qty: number; freeQty: number; orderItem: { description: string; lineNo: number; qty: number; product: { unit: string } } }[];
}

/** "1,020 (1,000 + 20 free)" */
const pieces = (i: { qty: number; freeQty: number }) => (i.freeQty > 0 ? `${qty(i.qty)} (${qty(i.qty - i.freeQty)} + ${qty(i.freeQty)} free)` : qty(i.qty));

export default function DeliveryPage() {
  const { id } = useParams<{ id: string }>();
  const state = useApi<Delivery>(`/api/gifts/deliveries/${id}`, { live: false });
  return (
    <Loaded state={state}>
      {(d) => {
        const address = d.order.deliveryAddress ?? d.order.customer.deliveryAddress ?? d.order.customer.billingAddress;
        return (
          <>
            <div className="print:hidden">
              <PageContainer>
                <PageHead
                  title={d.no}
                  subtitle={`Delivery challan · ${d.order.customer.name} · by ${d.order.company.name}`}
                  actions={
                    <Button variant="primary" onClick={() => window.print()}>
                      <Printer aria-hidden="true" className="size-3.5" />
                      Print challan
                    </Button>
                  }
                />
                <div className="flex flex-col gap-4">
                  <Panel>
                    <Facts
                      items={[
                        ["Order", <Link key="o" href={`/gifts/orders/${d.order.id}`} className="text-accent-strong hover:underline">{d.order.no}</Link>],
                        ["Date", date(d.date)],
                        ["From warehouse", d.warehouse.name],
                        ["Customer PO", d.order.customerPoNo],
                        ["Deliver to", address],
                        ["Vehicle", d.vehicleNo],
                        ["Received by", d.receivedBy],
                        ["Proof of delivery", d.podRef],
                      ]}
                    />
                  </Panel>
                  <Panel title="Items" flush>
                    <LineTable head={["#", "Item", "Unit", "Delivered"]}>
                      {d.items.map((i) => (
                        <tr key={i.id}>
                          <Td className="text-ink-faint">{i.orderItem.lineNo}</Td>
                          <Td>{i.orderItem.description}</Td>
                          <Td>{i.orderItem.product.unit}</Td>
                          <Td num>{pieces(i)}</Td>
                        </tr>
                      ))}
                    </LineTable>
                  </Panel>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Attachments title="Proof of delivery" empty="No proof attached yet. Attach the signed challan or a photo (PDF or image, up to 8 MB)." entityType="GIFT_DELIVERY" entityId={d.id} />
                    <Activities entityType="GIFT_DELIVERY" entityId={d.id} />
                  </div>
                </div>
              </PageContainer>
            </div>
            <PrintDoc
              company={d.order.company}
              title="Delivery challan"
              meta={[
                ["Challan no.", d.no],
                ["Date", date(d.date)],
                ["Order", d.order.no],
                ...(d.order.customerPoNo ? ([["Your PO", d.order.customerPoNo]] as [string, string][]) : []),
              ]}
              party={{ name: d.order.customer.name, lines: [address, d.order.customer.phone] }}
              partyLabel="Deliver to"
              footer={<p>Vehicle: {d.vehicleNo ?? "________"} · Received the above goods in good condition.</p>}
              signatures={["Delivered by", "Received by (name, signature, seal)"]}
            >
              <PrintTable head={["#", "Description", "Unit", "Quantity"]} numeric={[3]} rows={d.items.map((i) => [i.orderItem.lineNo, i.orderItem.description, i.orderItem.product.unit, pieces(i)])} />
            </PrintDoc>
          </>
        );
      }}
    </Loaded>
  );
}

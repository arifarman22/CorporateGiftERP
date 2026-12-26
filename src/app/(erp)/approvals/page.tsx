"use client";

import Link from "next/link";
import { ApprovalSteps } from "@/components/approvals/approval-steps";
import { LineTable, Loaded, Panel, Td, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { managerRank, type ApprovalView } from "@/lib/approval-levels";
import { useSession } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";

interface Request extends ApprovalView {
  id: string;
  label: string;
  href: string;
  docNo: string;
  party: string | null;
  reason: string | null;
  requestedByName: string;
  createdAt: string;
}
type Lists = Record<"waiting" | "others" | "decided", Request[]>;

export default function ApprovalsPage() {
  const { user } = useSession();
  const state = useApi<Lists>("/api/approvals");
  const manager = managerRank(user?.role ?? "") > 0;
  const sectionsOf = (approver: boolean): { id: keyof Lists; title: string; empty: string }[] => [
    ...(approver ? [{ id: "waiting" as const, title: "Waiting for you", empty: "Nothing is waiting for your approval." }] : []),
    { id: "others", title: approver ? "Waiting for someone else" : "Your requests", empty: "No open requests." },
    { id: "decided", title: "Latest decisions", empty: "No decisions yet." },
  ];
  return (
    <PageContainer>
      <PageHead title="Approvals" subtitle="Quotations, purchase orders and changes of payments in their approval stages. Open a document to approve or reject it." />
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-4">
            {sectionsOf(manager || d.waiting.length > 0).map((s) => (
              <Panel key={s.id} title={`${s.title} (${d[s.id].length})`} flush>
                {d[s.id].length === 0 ? (
                  <p className="p-4 text-[13px] text-ink-faint">{s.empty}</p>
                ) : (
                  <LineTable head={["Document", "Customer / supplier", "Why", "Requested", "Stages"]}>
                    {d[s.id].map((r) => (
                      <tr key={r.id}>
                        <Td>
                          <Link href={r.href} className="font-semibold whitespace-nowrap text-accent-strong hover:underline">
                            {r.docNo}
                          </Link>
                          <span className="block text-xs text-ink-faint">{r.label}</span>
                        </Td>
                        <Td>{r.party}</Td>
                        <Td className="text-ink-muted">{r.reason}</Td>
                        <Td className="whitespace-nowrap">
                          {r.requestedByName}
                          <span className="block text-xs text-ink-faint">{formatDateTime(r.createdAt)}</span>
                        </Td>
                        <Td>
                          <ApprovalSteps approval={r} />
                        </Td>
                      </tr>
                    ))}
                  </LineTable>
                )}
              </Panel>
            ))}
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}

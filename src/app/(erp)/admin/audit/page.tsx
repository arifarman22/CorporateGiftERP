"use client";

import { useState } from "react";
import { LineTable, Panel, Td } from "@/components/erp/kit";
import { ReportPage } from "@/components/erp/report";
import { Tabs } from "@/components/ui/tabs";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";

interface Audit {
  audit: { id: string; at: string; userName: string; method: string; path: string; status: number; summary: string | null; payload: unknown; changes: { field: string; before: unknown; after: unknown }[] | null }[];
  approvals: { id: string; at: string; userName: string; entityType: string; entityId: string; action: string; decision: string; reason: string | null }[];
}
type Row = Audit["audit"][number];

const shown = (v: unknown) => (v === null || v === undefined || v === "" ? "(empty)" : String(v));
const changeText = (r: Row) => (r.changes ?? []).map((c) => `${c.field}: ${shown(c.before)} → ${shown(c.after)}`).join("\n");

/** Who changed what and when, and every approval decision with its reason (blueprint §07). */
export default function AuditPage() {
  const [tab, setTab] = useState<"changes" | "approvals">("changes");
  return (
    <ReportPage<Audit, Row>
      title="Audit trail"
      endpoint="/api/admin/audit"
      exportRows={(d) => ({
        rows: d.audit,
        columns: [
          { header: "When", value: (r) => formatDateTime(r.at) },
          { header: "User", value: (r) => r.userName },
          { header: "Action", value: (r) => `${r.method} ${r.path}` },
          { header: "Result", value: (r) => r.status },
          { header: "Summary", value: (r) => r.summary },
          { header: "Changes", value: changeText },
          { header: "Data", value: (r) => (r.payload ? JSON.stringify(r.payload) : "") },
        ],
      })}
    >
      {(d) => (
        <Tabs
          tabs={[
            { id: "changes", label: "Changes", badge: d.audit.length },
            { id: "approvals", label: "Approvals", badge: d.approvals.length },
          ]}
          value={tab}
          onChange={setTab}
          label="Audit sections"
        >
          {tab === "changes" ? (
            <Panel flush>
              <LineTable head={["When", "User", "Action", "Result", "Details"]}>
                {d.audit.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap">{formatDateTime(r.at)}</Td>
                    <Td>{r.userName}</Td>
                    <Td className="font-mono text-xs">{r.method} {r.path}</Td>
                    <Td className={cn("font-mono text-xs", r.status >= 400 ? "text-danger" : "text-success")}>{r.status}</Td>
                    <Td className="max-w-96">
                      {r.summary && <span className="block">{r.summary}</span>}
                      {r.changes?.length ? (
                        <details>
                          <summary className="cursor-pointer text-xs text-accent-strong">Before and after ({r.changes.length})</summary>
                          <pre className="mt-1 max-h-48 overflow-auto rounded bg-control p-2 text-[11px] whitespace-pre-wrap">{changeText(r)}</pre>
                        </details>
                      ) : null}
                      {r.payload ? (
                        <details>
                          <summary className="cursor-pointer text-xs text-accent-strong">Data sent</summary>
                          <pre className="mt-1 max-h-48 overflow-auto rounded bg-control p-2 text-[11px] whitespace-pre-wrap">{JSON.stringify(r.payload, null, 2)}</pre>
                        </details>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
          ) : (
            <Panel flush>
              <LineTable head={["When", "User", "Record", "Decision", "Reason"]}>
                {d.approvals.map((a) => (
                  <tr key={a.id}>
                    <Td className="whitespace-nowrap">{formatDateTime(a.at)}</Td>
                    <Td>{a.userName}</Td>
                    <Td className="text-xs">{a.entityType.replace(/_/g, " ").toLowerCase()} · {a.action}</Td>
                    <Td className={a.decision === "REJECTED" ? "text-danger" : "text-success"}>{a.decision.toLowerCase()}</Td>
                    <Td className="text-ink-muted">{a.reason ?? ""}</Td>
                  </tr>
                ))}
              </LineTable>
            </Panel>
          )}
        </Tabs>
      )}
    </ReportPage>
  );
}

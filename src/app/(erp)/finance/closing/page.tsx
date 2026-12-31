"use client";

import { Lock, LockOpen } from "lucide-react";
import { useState } from "react";
import { FormDialog, type Close } from "@/components/erp/form-dialog";
import { date, LineTable, Loaded, Panel, put, Stat, Td, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { TextAreaField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { todayIso } from "@/lib/validation";

interface Closing {
  closedTo: string | null;
  history: { id: string; action: string; reason: string | null; userName: string; at: string }[];
}

/** Last day of the month before this one. */
const lastMonthEnd = () => new Date(Date.UTC(Number(todayIso().slice(0, 4)), Number(todayIso().slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);

export default function ClosingPage() {
  const { can } = useSession();
  const state = useApi<Closing>("/api/finance/closing");
  const [dialog, setDialog] = useState<null | "close" | "open">(null);
  const close: Close = (saved) => {
    setDialog(null);
    if (saved) state.reload();
  };
  return (
    <PageContainer>
      <PageHead
        title="Closing"
        subtitle="Close the months that are checked. Nothing dated in them can be added, corrected or cancelled any more, so reports that were given out stay true."
        actions={
          can("finance:approve") &&
          state.data && (
            <>
              {state.data.closedTo && (
                <Button onClick={() => setDialog("open")}>
                  <LockOpen aria-hidden="true" className="size-3.5" />
                  Reopen
                </Button>
              )}
              <Button variant="primary" onClick={() => setDialog("close")}>
                <Lock aria-hidden="true" className="size-3.5" />
                Close a period
              </Button>
            </>
          )
        }
      />
      <Loaded state={state}>
        {(d) => (
          <div className="flex flex-col gap-4">
            <Stat label="Books are closed up to" value={d.closedTo ? date(d.closedTo) : "Nothing is closed"} hint={d.closedTo ? "Entries are possible from the next day" : "Entries are possible on any date"} />
            <Panel title="Before closing a month">
              <ol className="list-decimal space-y-1 pl-5 text-[13px] text-ink-muted">
                <li>Enter all office costs, supplier bills and the salary sheet of the month.</li>
                <li>Post the depreciation (Fixed Assets).</li>
                <li>Check every bank account with its statement (Bank Statement Check).</li>
                <li>Look through the Profit &amp; Loss and the Balance Sheet.</li>
              </ol>
            </Panel>
            <Panel title="History" flush>
              {d.history.length === 0 ? (
                <p className="p-4 text-[13px] text-ink-faint">Nothing was closed yet.</p>
              ) : (
                <LineTable head={["When", "What", "By", "Reason"]}>
                  {d.history.map((h) => (
                    <tr key={h.id}>
                      <Td className="whitespace-nowrap">{formatDateTime(h.at)}</Td>
                      <Td>{h.action}</Td>
                      <Td>{h.userName}</Td>
                      <Td className="text-ink-muted">{h.reason}</Td>
                    </tr>
                  ))}
                </LineTable>
              )}
            </Panel>
            {dialog && <ClosingDialog reopen={dialog === "open"} closedTo={d.closedTo} onClose={close} />}
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}

function ClosingDialog({ reopen, closedTo, onClose }: { reopen: boolean; closedTo: string | null; onClose: Close }) {
  const [f, setF] = useState({ closedTo: reopen ? "" : lastMonthEnd(), reason: "" });
  return (
    <FormDialog
      title={reopen ? "Reopen closed days" : "Close a period"}
      description={reopen ? `Closed up to ${date(closedTo)} now. Enter an earlier date to keep the days before it closed, or leave it empty to open everything.` : "Everything up to and with this day is locked."}
      button={reopen ? "Reopen" : "Close"}
      onSave={() => put("/api/finance/closing", f)}
      onClose={onClose}
    >
      <TextField label="Closed up to" type="date" required={!reopen} value={f.closedTo} onChange={(e) => setF({ ...f, closedTo: e.target.value })} />
      <TextAreaField label="Reason" required rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder={reopen ? "e.g. Late supplier bill" : "e.g. November checked"} className="md:col-span-2" />
    </FormDialog>
  );
}

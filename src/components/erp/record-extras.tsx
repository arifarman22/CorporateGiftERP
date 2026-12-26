"use client";

import { CalendarClock, Check, Paperclip, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, TextAreaField, TextField } from "@/components/ui/form-field";
import { useSession } from "@/lib/auth/session";
import { apiRequest } from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import { canAccessRecord, type EntityType } from "@/lib/record-access";
import { date, del, Panel, post, useAction, useApi } from "./kit";


interface Activity {
  id: string;
  note: string;
  followUpDate: string | null;
  done: boolean;
  userName: string;
  createdAt: string;
}

/** Notes and follow-up dates on a record (blueprint §03 activity history). */
export function Activities({ entityType, entityId }: { entityType: EntityType; entityId: string }) {
  const q = `entityType=${entityType}&entityId=${entityId}`;
  const state = useApi<Activity[]>(`/api/common/activities?${q}`, { live: false });
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState("");
  const { pending, act } = useAction();

  async function add() {
    const saved = await act("add", () => post("/api/common/activities", { entityType, entityId, note, followUpDate: followUp || null }), "Note added");
    if (saved) {
      setNote("");
      setFollowUp("");
      state.reload();
    }
  }

  return (
    <Panel title="Notes and follow-ups">
      <form
        className="mb-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) void add();
        }}
      >
        <TextAreaField label="Note" required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call summary, customer feedback, next step…" rows={2} />
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="Follow up on" type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} className="w-44" />
          <Button type="submit" variant="primary" loading={pending === "add"}>
            Add note
          </Button>
        </div>
      </form>
      {(state.data ?? []).length === 0 ? (
        <p className="text-[13px] text-ink-faint">{state.loading ? "Loading…" : "No notes yet."}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-line">
          {state.data!.map((a) => (
            <li key={a.id} className="flex gap-3 py-2.5">
              {a.followUpDate ? (
                <label className="flex size-6 shrink-0 items-center justify-center" title={a.done ? "Done" : "Mark done"}>
                  <Checkbox
                    checked={a.done}
                    aria-label={a.done ? "Follow-up done" : "Mark follow-up done"}
                    onChange={() => void act(a.id, () => post(`/api/common/activities/${a.id}`)).then(() => state.reload())}
                  />
                </label>
              ) : (
                <span className="size-6 shrink-0" />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className={cn("text-[13px] whitespace-pre-wrap text-ink", a.done && "text-ink-faint line-through")}>{a.note}</p>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-ink-faint">
                  <span>
                    {a.userName} · {formatDateTime(a.createdAt)}
                  </span>
                  {a.followUpDate && (
                    <span className={cn("inline-flex items-center gap-1", !a.done && new Date(a.followUpDate) <= new Date() && "font-medium text-danger")}>
                      {a.done ? <Check aria-hidden="true" className="size-3" /> : <CalendarClock aria-hidden="true" className="size-3" />}
                      Follow up {date(a.followUpDate)}
                    </span>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

interface FileRow {
  id: string;
  fileName: string;
  size: number;
  uploadedBy: string | null;
  createdAt: string;
}

/** Files on a record: artwork, customer PO, supplier quotes (blueprint §03 attachments). */
export function Attachments({ entityType, entityId, title = "Attachments", empty = "No files. Up to 8 MB each: PDF, images, Excel, Word." }: { entityType: EntityType; entityId: string; title?: string; empty?: string }) {
  const q = `entityType=${entityType}&entityId=${entityId}`;
  const state = useApi<FileRow[]>(`/api/common/attachments?${q}`, { live: false });
  const input = useRef<HTMLInputElement>(null);
  const { pending, act } = useAction();
  const { user } = useSession();
  const may = (action: "files" | "remove") => !!user && canAccessRecord(user.role, entityType, action);

  async function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    await act("upload", () => apiRequest(`/api/common/attachments?${q}`, { method: "POST", body: form }), "File attached");
    state.reload();
    if (input.current) input.current.value = "";
  }

  return (
    <Panel
      title={title}
      actions={may("files") && (
        <>
          <input ref={input} type="file" className="sr-only" aria-label="Choose a file to attach" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.docx,.doc,.csv,.txt" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          <Button size="sm" loading={pending === "upload"} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" className="size-3.5" />
            Attach file
          </Button>
        </>
      )}
    >
      {(state.data ?? []).length === 0 ? (
        <p className="text-[13px] text-ink-faint">{state.loading ? "Loading…" : empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {state.data!.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-1.5">
              <Paperclip aria-hidden="true" className="size-3.5 shrink-0 text-ink-faint" />
              <a href={`/api/common/attachments/${f.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[13px] text-accent-strong hover:underline">
                {f.fileName}
              </a>
              <span className="text-xs whitespace-nowrap text-ink-faint">{(f.size / 1024).toFixed(0)} KB</span>
              {may("remove") && (
                <Button variant="ghost" size="icon" aria-label={`Remove ${f.fileName}`} loading={pending === f.id} onClick={() => void act(f.id, () => del(`/api/common/attachments/${f.id}`), "File removed").then(() => state.reload())}>
                  <Trash2 className="size-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

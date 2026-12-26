"use client";

import { apiRequest } from "@/lib/api/client";
import type { EntityType } from "@/lib/record-access";

/** Attaches files to a saved record. Throws at the first one the server refuses. */
export async function uploadFiles(entityType: EntityType, entityId: string, files: File[]) {
  const saved: { id: string }[] = [];
  for (const file of files) {
    const form = new FormData();
    form.set("file", file);
    saved.push(await apiRequest<{ id: string }>(`/api/common/attachments?entityType=${entityType}&entityId=${entityId}`, { method: "POST", body: form }));
  }
  return saved;
}

/** Signed copies, bills and photos chosen while the record is still being entered. */
export function ProofFiles({ label = "Proof copy", hint, onChange }: { label?: string; hint: string; onChange: (files: File[]) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-ink-muted">
      {label}
      <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" className="text-[13px] font-normal text-ink file:mr-3 file:h-9 file:rounded file:border file:border-line-strong file:bg-surface file:px-3" onChange={(e) => onChange([...(e.target.files ?? [])])} />
      <span className="font-normal text-ink-faint">{hint} Up to 8 MB each. More can be attached later.</span>
    </label>
  );
}

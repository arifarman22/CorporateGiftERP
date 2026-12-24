"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { SelectField, TextAreaField } from "@/components/ui/form-field";
import { LOST_REASONS, OTHER_REASON } from "@/lib/lost-reasons";

/** Why an inquiry was lost: a reason from the list, so the report can group them, and any detail. */
export function LostDialog({ onClose }: { onClose: (reason?: string) => void }) {
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const other = reason === OTHER_REASON;
  return (
    <Dialog
      open
      title="Mark inquiry lost"
      description="Inquiry Results adds these up and shows what to do about each reason."
      onClose={() => onClose()}
      onSubmit={(e) => {
        e.preventDefault();
        if (reason && (!other || detail.trim())) onClose(detail.trim() ? `${reason}: ${detail.trim()}` : reason);
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant="danger">
            Mark lost
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <SelectField
          label="Why was it lost?"
          required
          value={reason}
          options={[{ value: "", label: "Choose a reason" }, ...[...LOST_REASONS.map((r) => r.name).sort(), OTHER_REASON].map((name) => ({ value: name, label: name }))]}
          onChange={(e) => setReason(e.target.value)}
        />
        <TextAreaField label="Details" required={other} value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} placeholder="Who won, at what price, what the customer said" />
      </div>
    </Dialog>
  );
}

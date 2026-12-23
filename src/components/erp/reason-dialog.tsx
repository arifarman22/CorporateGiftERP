"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TextAreaField } from "@/components/ui/form-field";

/** Asks for the reason a decision needs (lost, reject, cancel, close): blueprint §07 audit. */
export function ReasonDialog({
  onClose,
  title,
  label = "Reason",
  placeholder,
  confirm = "Confirm",
  optional = false,
  tone = "danger",
  busy = false,
}: {
  onClose: (reason?: string) => void;
  title: string;
  label?: string;
  placeholder?: string;
  confirm?: string;
  optional?: boolean;
  tone?: "danger" | "primary";
  busy?: boolean;
}) {
  const [reason, setReason] = useState("");
  const ready = optional || !!reason.trim();
  return (
    <Dialog
      open
      title={title}
      onClose={() => onClose()}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onClose(reason.trim());
      }}
      footer={
        <>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button type="submit" variant={tone} disabled={!ready} loading={busy}>
            {confirm}
          </Button>
        </>
      }
    >
      <TextAreaField label={label} required={!optional} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder={placeholder} />
    </Dialog>
  );
}

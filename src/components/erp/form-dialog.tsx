"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FieldGrid } from "@/components/ui/section";
import { useAction } from "./kit";

export type Close = (saved: boolean) => void;

/** A dialog with one form: saves, says so and closes; stays open with the server's message when it fails. */
export function FormDialog({ title, description, button, size = "lg", disabled, onSave, onClose, children, below }: { title: string; description?: string; button: string; size?: "lg" | "xl" | "2xl"; disabled?: boolean; onSave: () => Promise<unknown>; onClose: Close; children: ReactNode; /** Under the fields, full width. */ below?: ReactNode }) {
  const { pending, act } = useAction();
  return (
    <Dialog
      open
      size={size}
      title={title}
      description={description}
      onClose={() => onClose(false)}
      onSubmit={async () => {
        if (await act("save", async () => (await onSave()) ?? true, "Saved")) onClose(true);
      }}
      footer={
        <>
          <Button onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" variant="primary" loading={pending === "save"} disabled={disabled}>
            {button}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FieldGrid>{children}</FieldGrid>
        {below}
      </div>
    </Dialog>
  );
}

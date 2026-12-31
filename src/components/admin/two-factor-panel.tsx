"use client";

import { useState } from "react";
import { Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "@/components/ui/form-field";
import { ROLE_LABELS, TWO_FACTOR_ROLES, type TwoFactorRole } from "@/lib/permissions";

/** Saved on its own, apart from the other settings: only the owner may change it. */
export function TwoFactorPanel() {
  const state = useApi<{ twoFactorRoles: TwoFactorRole[] }>("/api/admin/security", { live: false });
  return (
    <Panel title="Two-factor login">
      <Loaded state={state}>{(s) => <RoleSwitches initial={s.twoFactorRoles} />}</Loaded>
    </Panel>
  );
}

function RoleSwitches({ initial }: { initial: TwoFactorRole[] }) {
  const { pending, act } = useAction();
  const [roles, setRoles] = useState(initial);
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-3xl text-[13px] text-ink-muted">
        Ticked roles enter a 6-digit code from an authenticator app after their password. Without a tick the password alone signs in. Turning it on for a role signs everyone with that role out, so they sign in again with a code.
      </p>
      {TWO_FACTOR_ROLES.map((role) => (
        <CheckboxField key={role} label={ROLE_LABELS[role]} checked={roles.includes(role)} onChange={(e) => setRoles(e.target.checked ? [...roles, role] : roles.filter((r) => r !== role))} />
      ))}
      <div>
        <Button loading={pending === "2fa"} onClick={() => void act("2fa", () => put("/api/admin/security", { twoFactorRoles: roles }), "Two-factor login saved")}>
          Save two-factor login
        </Button>
      </div>
    </div>
  );
}

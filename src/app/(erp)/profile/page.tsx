"use client";

import { LogOut } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Facts, Loaded, Panel, put, useAction, useApi } from "@/components/erp/kit";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { RequiredNote, TextField } from "@/components/ui/form-field";
import { apiRequest } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, type RoleName } from "@/lib/permissions";

interface Profile {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: RoleName;
  lastLoginAt: string | null;
  totpEnabledAt: string | null;
  sessions: number;
}

export default function ProfilePage() {
  // Not refreshed on focus: that would not touch what is being typed, but nothing here changes elsewhere either.
  const state = useApi<Profile>("/api/account/profile", { live: false });
  return (
    <PageContainer>
      <PageHead title="My profile" subtitle="Your name, contact details and password." />
      <Loaded state={state}>
        {(p) => (
          <div className="flex max-w-4xl flex-col gap-4">
            <RequiredNote />
            <Details profile={p} onSaved={state.reload} />
            <Password phone={p.phone} onSaved={state.reload} />
            <Security profile={p} onChanged={state.reload} />
          </div>
        )}
      </Loaded>
    </PageContainer>
  );
}

function Details({ profile, onSaved }: { profile: Profile; onSaved: () => void }) {
  const { refreshUser } = useSession();
  const { pending, act } = useAction();
  const [f, setF] = useState({ name: profile.name, phone: profile.phone, email: profile.email ?? "", currentPassword: "" });
  const newPhone = f.phone.trim() !== profile.phone;
  async function save(e: FormEvent) {
    e.preventDefault();
    const saved = await act("save", () => put<Profile>("/api/account/profile", { ...f, email: f.email.trim(), currentPassword: newPhone ? f.currentPassword : undefined }), "Profile saved");
    if (!saved) return;
    setF({ name: saved.name, phone: saved.phone, email: saved.email ?? "", currentPassword: "" });
    await refreshUser();
    onSaved();
  }
  return (
    <Panel title="My details">
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Name" required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <TextField label="Email" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          <TextField label="Mobile number" required type="tel" autoComplete="tel" pattern="\s*\+?\d{10,15}\s*" title="Enter 10 to 15 digits" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} hint="You sign in with this number" />
          {newPhone && (
            <TextField label="Current password" required type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} hint="Needed to change the number you sign in with" />
          )}
        </div>
        <div>
          <Button type="submit" variant="primary" loading={pending === "save"}>Save details</Button>
        </div>
      </form>
    </Panel>
  );
}

const NO_PASSWORD = { currentPassword: "", newPassword: "", repeat: "" };

function Password({ phone, onSaved }: { phone: string; onSaved: () => void }) {
  const { pending, act } = useAction();
  const [f, setF] = useState(NO_PASSWORD);
  const different = f.repeat !== "" && f.repeat !== f.newPassword;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (f.repeat !== f.newPassword) return;
    if (!(await act("password", () => put("/api/account/password", { currentPassword: f.currentPassword, newPassword: f.newPassword }), "Password changed. Other devices are signed out."))) return;
    setF(NO_PASSWORD);
    onSaved();
  }
  return (
    <Panel title="Change password">
      <form onSubmit={save} className="flex flex-col gap-4">
        {/* Tells password managers which login this is. */}
        <input type="text" name="username" autoComplete="username" value={phone} readOnly hidden />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Current password" required type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} />
          <TextField label="New password" required type="password" autoComplete="new-password" minLength={8} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} hint="At least 8 characters" />
          <TextField label="Repeat new password" required type="password" autoComplete="new-password" value={f.repeat} error={different ? "The two passwords are not the same" : undefined} onChange={(e) => setF({ ...f, repeat: e.target.value })} />
        </div>
        <div>
          <Button type="submit" variant="primary" loading={pending === "password"}>Change password</Button>
        </div>
      </form>
    </Panel>
  );
}

function Security({ profile, onChanged }: { profile: Profile; onChanged: () => void }) {
  const { pending, act } = useAction();
  const others = profile.sessions - 1;
  return (
    <Panel title="Account and sign-in">
      <Facts
        items={[
          ["Role", ROLE_LABELS[profile.role]],
          ["Two-factor login", profile.totpEnabledAt ? "On" : "Not used for your role"],
          ["Last sign-in", profile.lastLoginAt ? formatDateTime(profile.lastLoginAt) : "—"],
          ["Signed in on", others > 0 ? `This device and ${others} other${others === 1 ? "" : "s"}` : "This device only"],
        ]}
      />
      <p className="mt-3 text-xs text-ink-faint">Only an administrator can change your role.</p>
      {others > 0 && (
        <Button
          className="mt-3"
          loading={pending === "others"}
          onClick={() => void act("others", () => apiRequest<{ count: number }>("/api/account/sessions", { method: "DELETE" }), "Other devices are signed out").then((done) => done && onChanged())}
        >
          <LogOut aria-hidden="true" />
          Sign out other devices
        </Button>
      )}
    </Panel>
  );
}

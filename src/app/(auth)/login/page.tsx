"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { LogoMark } from "@/components/brand/logo-mark";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-field";
import { useSession, type LoginStep } from "@/lib/auth/session";

export default function LoginPage() {
  const { user, login } = useSession();
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [next, setNext] = useState<LoginStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const step = await login(phone, password, next ? code : undefined);
      if (step) {
        setNext(step);
        setCode("");
        setBusy(false);
        return;
      }
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col gap-1">
          <LogoMark className="mb-2 size-12" />
          <p className="text-xs font-semibold tracking-[0.2em] text-accent-strong">PHARMA LOGICS</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Integrated ERP</h1>
          <p className="text-[13px] text-ink-muted">Module 01 · Corporate Gifts</p>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded border border-line border-t-2 border-t-accent-strong bg-surface p-6 shadow-xs">
          {next ? (
            <>
              {next.step === "setup" && (
                <div className="flex flex-col items-center gap-3 text-[13px] text-ink-muted">
                  <p>Your role needs two-factor login. Scan this code with an authenticator app such as Google Authenticator or Microsoft Authenticator, then enter the 6 digits it shows.</p>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing to optimise */}
                  <img src={next.qr} alt="QR code for the authenticator app" width={200} height={200} className="rounded bg-white" />
                  <p className="text-center text-xs">
                    Or type this key: <span className="font-mono break-all text-ink select-all">{next.secret}</span>
                  </p>
                </div>
              )}
              <TextField label="Code from your authenticator app" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            </>
          ) : (
            <>
          <TextField label="Phone number" name="phone" inputMode="tel" autoComplete="username" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          <TextField label="Password" name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </>
          )}
          {error && (
            <p role="alert" className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" loading={busy} className="h-10 w-full text-[13px]">
            {next ? "Confirm code" : "Sign in"}
          </Button>
          {next && (
            <Button variant="ghost" onClick={() => { setNext(null); setCode(""); setError(null); }}>
              Back
            </Button>
          )}
        </form>
        <p className="mt-4 text-center text-xs text-ink-faint">Sessions end after 10 hours. Ask the owner to reset a forgotten password or a lost authenticator.</p>
      </div>
    </main>
  );
}

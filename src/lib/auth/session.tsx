"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Business } from "@/generated/prisma/client";
import { businessFromCookies, DEFAULT_BUSINESS } from "@/lib/business";
import { workspacesFor } from "@/lib/navigation/registry";
import type { Workspace } from "@/lib/navigation/types";
import { can as roleCan, type Permission } from "@/lib/permissions";

export interface SessionUser {
  id: string;
  name: string;
  phone: string;
  role: string;
  initials: string;
}

/** The password was right; an authenticator code is needed next ("setup": with a new QR code). */
export interface LoginStep {
  step: "code" | "setup";
  secret?: string;
  qr?: string;
}

interface SessionCtx {
  user: SessionUser | null;
  loading: boolean;
  /** Signs in, or answers the step still needed. */
  login: (phone: string, password: string, code?: string) => Promise<LoginStep | null>;
  logout: () => void;
  /** Reads the user again after they changed their own details. */
  refreshUser: () => Promise<void>;
  /** What the signed-in user may do; the server enforces the same rules on every request. */
  can: (permission: Permission) => boolean;
  /** The business picked in the navbar. */
  business: Business;
  /** The menus of that business, filtered to what the user may open. */
  workspaces: Workspace[];
}

const Ctx = createContext<SessionCtx | null>(null);
const AUTH_TIMEOUT_MS = 20_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [business, setBusiness] = useState<Business>(DEFAULT_BUSINESS);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store", signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setUser(data ?? null))
      .catch(() => setUser(null))
      .finally(() => {
        setBusiness(businessFromCookies(document.cookie));
        setLoading(false);
      });
  }, []);

  async function login(phone: string, password: string, code?: string): Promise<LoginStep | null> {
    let res: Response;
    try {
      res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password, code }),
        cache: "no-store",
        signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      });
    } catch (err) {
      throw new Error(
        err instanceof DOMException && err.name === "TimeoutError" ? "The server is taking too long to answer. Please try again." : "Could not reach the server. Check your connection and try again.",
      );
    }
    const data = await res.json().catch(() => null);
    if (data?.step) return data as LoginStep;
    if (!res.ok) throw new Error(data?.error ?? `Sign-in failed (${res.status}).`);
    setUser(data as SessionUser);
    return null;
  }

  async function refreshUser() {
    const res = await fetch("/api/auth/me", { cache: "no-store", signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) }).catch(() => null);
    if (res?.ok) setUser((await res.json()) as SessionUser);
  }

  /** Ends the session on the server, then a full reload drops every cached page of the user. */
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST", cache: "no-store" }).catch(() => undefined);
    setUser(null);
    window.location.replace("/login");
  }

  const can = useCallback((permission: Permission) => !!user && roleCan(user.role, permission), [user]);
  const workspaces = useMemo(() => workspacesFor(user?.role, business), [user, business]);

  return <Ctx.Provider value={{ user, loading, login, logout, refreshUser, can, business, workspaces }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { apiRequest } from "@/lib/api/client";
import { cn } from "@/lib/cn";
import { formatDateTime, timeAgo } from "@/lib/format";

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationList {
  unread: number;
  items: NotificationItem[];
}

const REFRESH_MS = 60_000;
/** Tells the bell that notifications were read somewhere else on the page. */
export const NOTIFICATIONS_CHANGED = "erp:notifications";

export async function markNotificationsRead(id?: string) {
  await apiRequest("/api/notifications/read", { method: "POST", body: JSON.stringify({ id }) });
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

/** One notification; opening it marks it as read. */
export function NotificationRow({ item, onOpen }: { item: NotificationItem; onOpen?: () => void }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        if (!item.readAt) void markNotificationsRead(item.id).catch(() => undefined);
        onOpen?.();
        if (item.href) router.push(item.href);
      }}
      className={cn("flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-control focus-visible:bg-control focus-visible:outline-none", !item.readAt && "bg-accent-soft/50")}
    >
      <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.readAt ? "bg-transparent" : "bg-accent-strong")} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("text-[13px] text-ink", !item.readAt && "font-semibold")}>
          {!item.readAt && <span className="sr-only">Unread: </span>}
          {item.title}
        </span>
        {item.body && <span className="text-xs text-ink-muted">{item.body}</span>}
        <span className="text-[11px] text-ink-faint" title={formatDateTime(item.createdAt)}>
          {timeAgo(item.createdAt)}
        </span>
      </span>
    </button>
  );
}

/** Bell in the top bar: unread count and the latest notifications, checked every minute. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const { data, error, reload } = useResource<NotificationList>("/api/notifications", () => apiRequest<NotificationList>("/api/notifications"), { refreshOnFocus: true, refreshInterval: REFRESH_MS });
  const unread = data?.unread ?? 0;

  // Moving to another page often follows an action that changes the list.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    reload();
  }, [pathname, reload]);
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, reload);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, reload);
  }, [reload]);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
          if (!open) reload();
        }}
        className="relative flex size-10 items-center justify-center rounded-md text-white/90 hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute top-full right-0 z-40 mt-1 flex w-[min(24rem,calc(100vw-1rem))] flex-col rounded border border-line bg-surface shadow-dropdown max-sm:-right-10">
          <div className="flex min-h-10 items-center justify-between border-b border-line px-3">
            <span className="text-[13px] font-semibold text-ink">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => void markNotificationsRead().catch(() => undefined)} className="text-xs font-medium text-accent-strong hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {data?.items.map((n) => (
              <li key={n.id}>
                <NotificationRow item={n} onOpen={() => setOpen(false)} />
              </li>
            ))}
          </ul>
          {!data?.items.length && <p className="px-3 py-6 text-center text-[13px] text-ink-faint">{error ? "Notifications could not be loaded." : data ? "Nothing new." : "Loading…"}</p>}
          <Link href="/notifications" onClick={() => setOpen(false)} className="border-t border-line px-3 py-2 text-center text-xs font-medium text-accent-strong hover:underline">
            See all
          </Link>
        </div>
      )}
    </div>
  );
}

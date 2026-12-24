"use client";

import { CheckCheck } from "lucide-react";
import { useEffect } from "react";
import { Loaded, Panel, useAction, useApi } from "@/components/erp/kit";
import { markNotificationsRead, NotificationRow, NOTIFICATIONS_CHANGED, type NotificationList } from "@/components/layout/notification-bell";
import { PageContainer, PageHead } from "@/components/layout/page";
import { Button } from "@/components/ui/button";

export default function NotificationsPage() {
  const state = useApi<NotificationList>("/api/notifications?limit=200");
  const { reload } = state;
  const { pending, act } = useAction();
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, reload);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, reload);
  }, [reload]);
  return (
    <PageContainer>
      <PageHead
        title="Notifications"
        subtitle="Approvals, assignments, orders, deliveries, payments and due dates that concern you."
        actions={
          !!state.data?.unread && (
            <Button loading={pending === "read"} onClick={() => void act("read", () => markNotificationsRead(), "All marked as read")}>
              <CheckCheck aria-hidden="true" className="size-3.5" />
              Mark all as read
            </Button>
          )
        }
      />
      <Loaded state={state}>
        {(d) => (
          <Panel flush>
            {d.items.length === 0 ? (
              <p className="p-4 text-[13px] text-ink-faint">No notifications yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {d.items.map((n) => (
                  <li key={n.id}>
                    <NotificationRow item={n} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </Loaded>
    </PageContainer>
  );
}

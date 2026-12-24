"use client";

import { Keyboard, LogOut, Moon, Sun, UserRound } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { applyTheme, readTheme } from "@/lib/theme";
import { useSession } from "@/lib/auth/session";
import { ROLE_LABELS, type RoleName } from "@/lib/permissions";

export const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ["Ctrl", "K"], action: "Search workspaces and pages (also Ctrl + G)" },
  { keys: ["Ctrl", "S"], action: "Save the open form" },
  { keys: ["Ctrl", "B"], action: "Shrink the menu to icons, or widen it" },
  { keys: ["Esc"], action: "Close a dialog or menu" },
];

/**
 * Avatar menu: who is signed in, their profile, dark mode, shortcuts and sign out.
 */
export function UserMenu() {
  const [showShortcuts, setShowShortcuts] = useState(false);
  const { user, logout } = useSession();

  return (
    <>
      <DropdownMenu
        items={[
          { label: "My profile", icon: <UserRound />, href: "/profile" },
          {
            label: "Toggle dark mode",
            icon: <ThemeIcon />,
            onSelect: () => applyTheme(readTheme() === "dark" ? "light" : "dark"),
          },
          { label: "Keyboard shortcuts", icon: <Keyboard />, onSelect: () => setShowShortcuts(true) },
          "separator",
          { label: `Sign out ${user?.name ?? ""} (${user ? ROLE_LABELS[user.role as RoleName] : ""})`, icon: <LogOut />, onSelect: logout },
        ]}
        trigger={user?.initials ?? "?"}
        triggerLabel="User menu"
        triggerClassName="flex size-8 items-center justify-center rounded-full bg-white text-xs font-semibold text-[#12468a] hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      />
      <Dialog open={showShortcuts} title="Keyboard shortcuts" onClose={() => setShowShortcuts(false)}>
        <dl className="flex flex-col divide-y divide-line text-sm">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.action} className="flex items-center justify-between gap-4 py-2">
              <dt className="text-ink-muted">{shortcut.action}</dt>
              <dd className="flex gap-1">
                {shortcut.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </>
  );
}

/** Both icons are rendered; CSS picks the one for the active theme (no hydration mismatch). */
function ThemeIcon() {
  return (
    <>
      <Moon className="dark:hidden" />
      <Sun className="hidden dark:block" />
    </>
  );
}

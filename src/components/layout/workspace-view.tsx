"use client";

import { ArrowUpRight, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useSession } from "@/lib/auth/session";
import { PageContainer, PageHead } from "./page";

/** Module landing page: shortcuts and grouped links the signed-in user may open. */
export function WorkspaceView({ id }: { id: string }) {
  const workspace = useSession().workspaces.find((w) => w.id === id);
  if (!workspace) return null;
  return (
    <PageContainer>
      <PageHead title={workspace.label} subtitle={workspace.description} />
      <div className="flex flex-col gap-5">
        {workspace.shortcuts && workspace.shortcuts.length > 0 && (
          <section aria-labelledby={`${id}-shortcuts`} className="flex flex-col gap-2">
            <h2 id={`${id}-shortcuts`} className="text-sm font-semibold text-ink">
              Shortcuts
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {workspace.shortcuts.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="group flex h-full min-h-11 items-center justify-between gap-2 rounded border border-l-4 border-line border-l-accent-strong bg-surface px-3.5 py-3 text-sm font-semibold text-ink shadow-xs transition-shadow hover:shadow-sm focus-visible:outline-2"
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden="true" className="size-4 text-ink-faint group-hover:text-accent-strong" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {workspace.cards && workspace.cards.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {workspace.cards.map((card) => (
              <section key={card.label} className="rounded border border-line bg-surface p-4 shadow-xs">
                <h2 className="mb-2 border-b border-line pb-2 text-sm font-semibold text-ink">{card.label}</h2>
                <ul className="flex flex-col">
                  {card.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className="group -mx-2 flex min-h-9 items-start gap-1 rounded px-2 py-1.5 hover:bg-control focus-visible:outline-2">
                        <span className="flex flex-1 flex-col">
                          <span className="text-sm text-ink group-hover:text-accent-strong">{link.label}</span>
                          {link.description && <span className="text-xs text-ink-faint">{link.description}</span>}
                        </span>
                        <ChevronRight aria-hidden="true" className="mt-0.5 size-4 text-ink-faint" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}

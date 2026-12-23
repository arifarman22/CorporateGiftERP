import type { LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/permissions";

export interface NavLink {
  label: string;
  href: string;
  description?: string;
  /** Extra search terms for the awesomebar. */
  keywords?: readonly string[];
  /** Highlight in the sidebar only on this exact path (not on pages under it). */
  exact?: boolean;
  /**
   * Kept out of the sidebar, the module page and search, but still a permission
   * feature (its APIs and the pages that link to it keep working).
   */
  hidden?: boolean;
  /** Needed to see the link (default: the workspace's permission). */
  permission?: Permission;
}

/** A titled group of links, shown as a card on the workspace page. */
export interface NavCard {
  label: string;
  /** Landing page of the group. When set, the group appears in its pages' breadcrumbs. */
  href?: string;
  links: readonly NavLink[];
}

/**
 * Page that is not linked from the menu (e.g. a record form), registered so the
 * navbar can show breadcrumbs. `pattern` uses Next.js segment syntax:
 * "/configuration/business-config/offices/[officeId]".
 */
export interface NavRoute {
  pattern: string;
  label: string;
  /** href of the page this one belongs to (usually the list view). */
  parent?: string;
}

/** An ERPNext-style workspace: one per module, listed in the sidebar. */
export interface Workspace {
  id: string;
  label: string;
  icon: LucideIcon;
  href: string;
  description: string;
  /** "planned" modules are shown greyed-out in the sidebar until they are built. */
  status: "active" | "planned";
  shortcuts?: readonly NavLink[];
  cards?: readonly NavCard[];
  /** When set, the sidebar lists these links flat instead of the card groups. */
  sidebarLinks?: readonly NavLink[];
  routes?: readonly NavRoute[];
  /** Needed to see the module at all. */
  permission?: Permission;
}

export interface Breadcrumb {
  label: string;
  href: string;
}

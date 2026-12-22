"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  CalendarClock, ChevronsLeft, ChevronsRight, Columns3, LayoutDashboard, LayoutGrid, Repeat, Settings, UserCog, Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { isManagement } from "@/lib/types";
import { useApp } from "./app-context";

export function Sidebar() {
  const { me } = useApp();
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const mgmt = isManagement(me.role);
  const items = [
    { href: "/dashboard", label: mgmt ? "Dashboard" : "My Dashboard", icon: LayoutDashboard },
    { href: "/board", label: "My Board", icon: Columns3 },
    ...(mgmt ? [{ href: "/team", label: "Team Board", icon: Users }] : []),
    { href: "/recurring", label: mgmt ? "Recurring Deliverables" : "My Recurring Tasks", icon: Repeat },
    ...(me.role === "admin" ? [{ href: "/users", label: "User Management", icon: UserCog }] : []),
    { href: "/settings", label: "Settings", icon: Settings },
  ];
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col bg-slate-900 text-slate-300 transition-[width] md:flex",
        collapsed ? "w-16" : "w-60",
      )}
    >
      <div className="flex h-14 items-center gap-2 px-4 text-white">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500">
          <LayoutGrid size={16} />
        </span>
        {!collapsed && <span className="font-semibold">TeamFlow</span>}
      </div>
      <nav className="flex-1 space-y-0.5 px-2 py-3" aria-label="Main">
        {items.map(({ href, label, icon: Icon }) => {
          const active = path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              title={label}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active ? "bg-slate-800 text-white" : "hover:bg-slate-800/60 hover:text-white",
              )}
            >
              <Icon size={18} className="shrink-0" />
              {!collapsed && label}
            </Link>
          );
        })}
      </nav>
      {!collapsed && (
        <div className="mx-3 mb-3 flex items-start gap-2 rounded-lg bg-slate-800/60 p-3 text-xs text-slate-400">
          <CalendarClock size={14} className="mt-0.5 shrink-0" />
          Recurring deliverables are generated automatically every 15 minutes.
        </div>
      )}
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="flex items-center gap-2 border-t border-slate-800 px-5 py-3 text-xs text-slate-400 hover:text-white"
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        {collapsed ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /> Collapse</>}
      </button>
    </aside>
  );
}

export function MobileNav() {
  const { me } = useApp();
  const path = usePathname();
  const items = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/board", label: "Board", icon: Columns3 },
    ...(isManagement(me.role) ? [{ href: "/team", label: "Team", icon: Users }] : []),
    { href: "/recurring", label: "Recurring", icon: Repeat },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white md:hidden" aria-label="Mobile">
      {items.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]",
            path.startsWith(href) ? "text-indigo-600" : "text-slate-500",
          )}
        >
          <Icon size={18} />
          {label}
        </Link>
      ))}
    </nav>
  );
}

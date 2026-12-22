"use client";
import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { KeyRound, LogOut, Plus, RefreshCw, Search } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/client";
import { isManagement } from "@/lib/types";
import { nowInTz, tzLabel } from "@/lib/dates";
import { format } from "date-fns";
import { useApp } from "./app-context";
import { Avatar, Button, Field, inputCls, Modal } from "./ui";
import { displayUsername } from "@/lib/usernames";
import { TaskForm } from "./task-form";
import { useToast } from "./toast";

const TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/board": "My Board",
  "/team": "Team Board",
  "/recurring": "Recurring Deliverables",
  "/users": "User Management",
  "/settings": "Settings",
};

export function Header() {
  const { me, org } = useApp();
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState({ a: "", b: "" });

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.a.length < 8) return toast({ kind: "error", message: "Password must be at least 8 characters" });
    if (pw.a !== pw.b) return toast({ kind: "error", message: "Passwords do not match" });
    const { error } = await getBrowserClient().auth.updateUser({ password: pw.a });
    if (error) return toast({ kind: "error", message: error.message });
    setPwOpen(false);
    setPw({ a: "", b: "" });
    toast({ kind: "success", message: "Password changed" });
  }
  const title = Object.entries(TITLES).find(([k]) => path.startsWith(k))?.[1] ?? "TeamFlow";

  async function sync() {
    setSyncing(true);
    const { data, error } = await getBrowserClient().rpc("sync_occurrences");
    setSyncing(false);
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: data ? `Sync complete: ${data} missing occurrence(s) created` : "Sync complete: everything is up to date" });
    router.refresh();
  }

  function search(q: string) {
    const target = path.startsWith("/team") || path.startsWith("/board") ? path : "/board";
    const next = new URLSearchParams(target === path ? params.toString() : "");
    if (q) next.set("q", q);
    else next.delete("q");
    router.push(`${target}?${next.toString()}`);
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6">
      <div className="min-w-0">
        <h1 className="truncate text-base font-semibold text-slate-900">{title}</h1>
        <p className="hidden text-xs text-slate-500 sm:block">{format(nowInTz(), "EEEE, MMMM d, yyyy")} · team time {tzLabel(org.timezone)}</p>
      </div>
      <form
        className="relative ml-auto hidden w-64 md:block"
        onSubmit={(e) => {
          e.preventDefault();
          search(String(new FormData(e.currentTarget).get("q") ?? ""));
        }}
      >
        <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
        <input
          name="q"
          defaultValue={params.get("q") ?? ""}
          placeholder="Search tasks..."
          aria-label="Search tasks"
          className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
      </form>
      <div className="ml-auto flex items-center gap-2 md:ml-0">
        {isManagement(me.role) && (
          <Button variant="secondary" size="sm" onClick={sync} disabled={syncing} title="Refresh data and create any missing scheduled occurrences">
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Sync</span>
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
          <Plus size={15} /> <span className="hidden sm:inline">Quick Add</span>
        </Button>
        <div className="relative">
          <button onClick={() => setMenu((m) => !m)} className="flex items-center rounded-full" aria-label="User menu" aria-expanded={menu}>
            <Avatar name={me.full_name} color={me.avatar_color} size={32} />
          </button>
          {menu && (
            <div className="absolute right-0 top-10 w-56 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
              <div className="px-3 py-2">
                <p className="truncate text-sm font-medium">{me.full_name}</p>
                <p className="truncate text-xs text-slate-500">{displayUsername(me.email)}</p>
                <p className="mt-1 text-xs capitalize text-indigo-600">{me.role.replace("_", " ")}</p>
              </div>
              <button
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                onClick={() => {
                  setMenu(false);
                  setPwOpen(true);
                }}
              >
                <KeyRound size={15} /> Change password
              </button>
              <button
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                onClick={async () => {
                  await getBrowserClient().auth.signOut();
                  router.replace("/login");
                  router.refresh();
                }}
              >
                <LogOut size={15} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Change password">
        <form className="space-y-4" onSubmit={changePassword}>
          <Field label="New password (at least 8 characters)">
            <input type="password" autoComplete="new-password" className={inputCls} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
          </Field>
          <Field label="Confirm new password">
            <input type="password" autoComplete="new-password" className={inputCls} value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPwOpen(false)}>Cancel</Button>
            <Button variant="primary">Change password</Button>
          </div>
        </form>
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="Quick add task" size="lg">
        <TaskForm onDone={() => setAdding(false)} />
      </Modal>
    </header>
  );
}

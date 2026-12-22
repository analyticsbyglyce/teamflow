"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Plus, UserCheck, UserX } from "lucide-react";
import { changeRole, createUser, resetPassword, setUserActive } from "@/app/(app)/users/actions";
import type { Profile, Role } from "@/lib/types";
import { displayUsername } from "@/lib/usernames";
import { TIMEZONES, tzLabel } from "@/lib/dates";
import { getBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { useApp } from "../app-context";
import { Avatar, Badge, Button, Card, Field, inputCls, Modal } from "../ui";
import { useToast } from "../toast";

const ROLE_LABEL: Record<Role, string> = { admin: "Administrator", senior_manager: "Senior Manager", supervisor: "Supervisor" };

function suggestPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join("");
}

export function UsersManager({ users, serviceKeyConfigured }: { users: Profile[]; serviceKeyConfigured: boolean }) {
  const { me, org } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<Profile | null>(null);
  const [form, setForm] = useState({ username: "", fullName: "", role: "supervisor" as Role, password: "" });
  const [newPw, setNewPw] = useState("");
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast({ kind: "error", message: r.error ?? "Something went wrong" });
      toast({ kind: "success", message: success });
      after?.();
      router.refresh();
    });

  return (
    <div className="space-y-4">
      {!serviceKeyConfigured && (
        <Card className="border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          User management needs the <code>SUPABASE_SERVICE_ROLE_KEY</code> environment variable on the server
          (Vercel → Settings → Environment Variables). It is never sent to the browser.
        </Card>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          People sign in with a username and password you set here. Share the password with them; they can change it from their profile menu.
        </p>
        <Button variant="primary" onClick={() => { setForm({ username: "", fullName: "", role: "supervisor", password: suggestPassword() }); setCreating(true); }}>
          <Plus size={15} /> Add user
        </Button>
      </div>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">Username</th>
              <th className="px-4 py-2 font-medium">Role</th>
              <th className="px-4 py-2 font-medium">Local time zone</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => {
              const self = u.id === me.id;
              return (
                <tr key={u.id} className={cn(!u.is_active && "opacity-60")}>
                  <td className="px-4 py-2.5">
                    <span className="flex items-center gap-2 font-medium"><Avatar name={u.full_name} color={u.avatar_color} size={26} />{u.full_name}{self && <span className="text-xs font-normal text-slate-400">(you)</span>}</span>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{displayUsername(u.email)}</td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Role of ${u.full_name}`}
                      value={u.role}
                      disabled={self || pending}
                      onChange={(e) => run(() => changeRole(u.id, e.target.value), "Role updated")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                    >
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Time zone of ${u.full_name}`}
                      value={u.timezone ?? ""}
                      disabled={pending}
                      onChange={(e) => run(async () => {
                        const { error } = await getBrowserClient().rpc("set_user_timezone", { p_user: u.id, p_timezone: e.target.value || null });
                        return error ? { ok: false, error: error.message } : { ok: true };
                      }, "Time zone updated")}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                    >
                      <option value="">Team time ({tzLabel(org.timezone)})</option>
                      {TIMEZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge className={u.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>{u.is_active ? "Active" : "Deactivated"}</Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setNewPw(suggestPassword()); setResetting(u); }}>
                        <KeyRound size={14} /> Reset password
                      </Button>
                      {!self && (
                        u.is_active ? (
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setUserActive(u.id, false), `${u.full_name} deactivated`)}>
                            <UserX size={14} /> Deactivate
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setUserActive(u.id, true), `${u.full_name} reactivated`)}>
                            <UserCheck size={14} /> Reactivate
                          </Button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Modal open={creating} onClose={() => setCreating(false)} title="Add user">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const snapshot = { ...form };
            run(() => createUser(snapshot), `${snapshot.fullName} added`, () => {
              setCreating(false);
              setCreated({ username: snapshot.username.trim().toLowerCase(), password: snapshot.password });
            });
          }}
        >
          <Field label="Full name">
            <input className={inputCls} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="e.g. Maria Santos" />
          </Field>
          <Field label="Username (used to sign in)">
            <input className={inputCls} required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase().replace(/\s/g, "") })} placeholder="e.g. supervisor.a" autoCapitalize="none" />
          </Field>
          <Field label="Role">
            <select className={inputCls} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </Field>
          <Field label="Temporary password (at least 8 characters)">
            <div className="flex gap-2">
              <input className={cn(inputCls, "font-mono")} required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <Button type="button" onClick={() => setForm({ ...form, password: suggestPassword() })}>New</Button>
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>
            <Button variant="primary" disabled={pending}>{pending ? "Creating..." : "Create user"}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!created} onClose={() => setCreated(null)} title="User created">
        {created && (
          <div className="space-y-4 text-sm">
            <p>Share these sign-in details with the user. The password is not shown again.</p>
            <div className="rounded-lg bg-slate-50 p-3 font-mono text-sm">
              <p>Username: {created.username}</p>
              <p>Password: {created.password}</p>
            </div>
            <div className="flex justify-end"><Button variant="primary" onClick={() => setCreated(null)}>Done</Button></div>
          </div>
        )}
      </Modal>

      <Modal open={!!resetting} onClose={() => setResetting(null)} title={`Reset password for ${resetting?.full_name ?? ""}`}>
        {resetting && (
          <form className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            const target = resetting;
            const pw = newPw;
            run(() => resetPassword(target.id, pw), "Password reset", () => {
              setResetting(null);
              setCreated({ username: displayUsername(target.email), password: pw });
            });
          }}>
            <Field label="New password (at least 8 characters)">
              <div className="flex gap-2">
                <input className={cn(inputCls, "font-mono")} required minLength={8} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
                <Button type="button" onClick={() => setNewPw(suggestPassword())}>New</Button>
              </div>
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setResetting(null)}>Cancel</Button>
              <Button variant="primary" disabled={pending}>Reset password</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pause, Pencil, Play, Plus, ShieldCheck } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { getBrowserClient } from "@/lib/supabase/client";
import { FREQUENCY_LABEL, isManagement, PRIORITY_STYLE, type Template } from "@/lib/types";
import { todayStr, tzLabel } from "@/lib/dates";
import { cn, shortName } from "@/lib/utils";
import { useApp } from "../app-context";
import { Avatar, Badge, Button, Card, Field, inputCls, Modal } from "../ui";
import { useToast } from "../toast";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function describe(t: Template, tz: string) {
  const [h, m] = t.due_time.split(":").map(Number);
  const time = `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"} ${tzLabel(tz)}`;
  if (t.frequency === "weekly") return `Weekly on ${(t.weekdays ?? []).map((d) => DAYS[d - 1]).join(", ")} · ${time}`;
  if (t.frequency === "monthly") return `Monthly on day ${t.month_day}${(t.month_day ?? 0) > 28 ? " (or last day)" : ""} · ${time}`;
  return `${FREQUENCY_LABEL[t.frequency]} · ${time}`;
}

export function RecurringManager({ templates }: { templates: Template[] }) {
  const { me, org, people } = useApp();
  const mgmt = isManagement(me.role);
  const router = useRouter();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [confirm, setConfirm] = useState<{ t: Template; state: "paused" | "archived" } | null>(null);
  const [reason, setReason] = useState("");
  const canChange = (t: Template) => mgmt || (t.source === "self" && t.assignee_id === me.id);

  async function setState(t: Template, state: "active" | "paused" | "archived", why: string | null) {
    const { error } = await getBrowserClient().rpc("set_template_state", { p_template: t.id, p_state: state, p_reason: why });
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: state === "active" ? "Resumed. Upcoming occurrences restored." : state === "paused" ? "Paused. Completed history is kept." : "Archived. Completed history is kept." });
    router.refresh();
  }

  const groups = new Map<string, Template[]>();
  for (const t of templates) groups.set(t.assignee_id, [...(groups.get(t.assignee_id) ?? []), t]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Each recurring deliverable creates a separate task for every scheduled day. Completed history is never reset or rewritten.
        </p>
        <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} /> New recurring</Button>
      </div>
      {[...groups.entries()].map(([assignee, list]) => {
        const p = people.find((x) => x.id === assignee);
        return (
          <Card key={assignee}>
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
              {p && <Avatar name={p.full_name} color={p.avatar_color} size={24} />}
              <h2 className="text-sm font-semibold">{p ? shortName(p.full_name) : "Unknown"}</h2>
              <span className="text-xs text-slate-500">{list.length} deliverables</span>
            </div>
            <ul className="divide-y divide-slate-50">
              {list.map((t) => (
                <li key={t.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", t.state === "paused" && "opacity-60")}>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      {t.title}
                      {t.is_required && <ShieldCheck size={13} className="text-indigo-500" aria-label="Required deliverable" />}
                    </p>
                    <p className="text-xs text-slate-500">
                      {describe(t, org.timezone)} · {t.source === "self" ? "Self-created" : "Assigned by management"}
                      {t.state === "paused" && ` · Paused${t.state_reason ? `: ${t.state_reason}` : ""}`}
                    </p>
                  </div>
                  <Badge className={PRIORITY_STYLE[t.priority]}>{t.priority}</Badge>
                  {canChange(t) && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(t)} aria-label={`Edit ${t.title}`}><Pencil size={14} /> Edit</Button>
                      {t.state === "active" ? (
                        <Button size="sm" variant="ghost" onClick={() => setConfirm({ t, state: "paused" })} aria-label={`Pause ${t.title}`}><Pause size={14} /> Pause</Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => setState(t, "active", null)} aria-label={`Resume ${t.title}`}><Play size={14} /> Resume</Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setConfirm({ t, state: "archived" })} aria-label={`Archive ${t.title}`}><Archive size={14} /></Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      {templates.length === 0 && <Card className="p-10 text-center text-sm text-slate-400">No recurring deliverables yet.</Card>}

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.state === "archived" ? "Archive recurring deliverable?" : "Pause recurring deliverable?"}>
        {confirm && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void setState(confirm.t, confirm.state, reason || null); setConfirm(null); setReason(""); }}>
            <p className="text-sm text-slate-600">
              <span className="font-medium text-slate-900">{confirm.t.title}</span> will stop generating new tasks.
              Future tasks that were not started are hidden. Completed and past tasks stay in history.
              {confirm.state === "archived" && " Archiving cannot be undone."}
            </p>
            <Field label="Reason (recommended)">
              <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Approved leave, process retired" />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
              <Button variant={confirm.state === "archived" ? "danger" : "primary"}>{confirm.state === "archived" ? "Archive" : "Pause"}</Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={creating} onClose={() => setCreating(false)} title="New recurring deliverable" size="lg">
        <TemplateForm onDone={() => setCreating(false)} />
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit recurring deliverable" size="lg">
        {editing && <TemplateForm key={editing.id} template={editing} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

const schema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(200),
    assignees: z.array(z.string()).min(1, "Choose at least one assignee"),
    frequency: z.enum(["daily", "working_days", "weekly", "monthly"]),
    weekdays: z.array(z.number()),
    month_day: z.number().int().min(1).max(31),
    due_time: z.string().min(1),
    start_date: z.string().min(1),
    end_date: z.string(),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    category_id: z.string(),
    is_required: z.boolean(),
    description: z.string().max(4000),
  })
  .refine((v) => v.frequency !== "weekly" || v.weekdays.length > 0, { path: ["weekdays"], message: "Pick at least one day" })
  .refine((v) => !v.end_date || v.end_date >= v.start_date, { path: ["end_date"], message: "End date must be after start" });
type Values = z.infer<typeof schema>;

function TemplateForm({ onDone, template }: { onDone: () => void; template?: Template }) {
  const { me, org, supervisors, categories } = useApp();
  const editing = !!template;
  const [scope, setScope] = useState<"today_and_future" | "future">("today_and_future");
  const mgmt = isManagement(me.role);
  const router = useRouter();
  const toast = useToast();
  const { register, handleSubmit, setValue, formState, control } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: template
      ? {
          title: template.title, assignees: [template.assignee_id], frequency: template.frequency,
          weekdays: template.weekdays ?? [1], month_day: template.month_day ?? 1, due_time: template.due_time.slice(0, 5),
          start_date: template.start_date, end_date: template.end_date ?? "", priority: template.priority,
          category_id: template.category_id ?? "", is_required: template.is_required, description: template.description ?? "",
        }
      : {
          title: "", assignees: mgmt ? supervisors.map((s) => s.id) : [me.id], frequency: "working_days",
          weekdays: [1], month_day: 1, due_time: "10:00", start_date: todayStr(), end_date: "",
          priority: "medium", category_id: "", is_required: mgmt, description: "",
        },
  });
  const freq = useWatch({ control, name: "frequency" });
  const weekdays = useWatch({ control, name: "weekdays" });
  const assignees = useWatch({ control, name: "assignees" });

  async function onSubmit(v: Values) {
    if (template) {
      const { error } = await getBrowserClient().rpc("update_recurring_template", {
        p_template: template.id,
        p_scope: scope,
        p_title: v.title,
        p_frequency: v.frequency,
        p_due_time: v.due_time,
        p_end_date: v.end_date || null,
        p_weekdays: v.frequency === "weekly" ? v.weekdays : null,
        p_month_day: v.frequency === "monthly" ? v.month_day : null,
        p_priority: v.priority,
        p_category_id: v.category_id || null,
        p_description: v.description || null,
        p_is_required: mgmt ? v.is_required : null,
      });
      if (error) return toast({ kind: "error", message: error.message });
      toast({ kind: "success", message: "Recurring deliverable updated. Completed history was not changed." });
      router.refresh();
      return onDone();
    }
    const { error } = await getBrowserClient().rpc("create_recurring_template", {
      p_title: v.title,
      p_assignee_ids: v.assignees,
      p_frequency: v.frequency,
      p_due_time: v.due_time,
      p_start_date: v.start_date,
      p_end_date: v.end_date || null,
      p_weekdays: v.frequency === "weekly" ? v.weekdays : null,
      p_month_day: v.frequency === "monthly" ? v.month_day : null,
      p_priority: v.priority,
      p_category_id: v.category_id || null,
      p_description: v.description || null,
      p_is_required: v.is_required,
    });
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: "Recurring deliverable created. Tasks are generated automatically." });
    router.refresh();
    onDone();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <Field label="Title" error={formState.errors.title?.message}>
        <input className={inputCls} {...register("title")} placeholder="e.g. Submit Daily Operations Report" />
      </Field>
      {mgmt && !editing && (
        <Field label="Assign to (one independent schedule per person)" error={formState.errors.assignees?.message}>
          <div className="flex flex-wrap gap-1.5">
            {supervisors.map((p) => {
              const on = assignees.includes(p.id);
              return (
                <button type="button" key={p.id} aria-pressed={on}
                  onClick={() => setValue("assignees", on ? assignees.filter((a) => a !== p.id) : [...assignees, p.id])}
                  className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}>
                  {shortName(p.full_name)}
                </button>
              );
            })}
          </div>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Repeats">
          <select className={inputCls} {...register("frequency")}>
            <option value="working_days">Every working day</option>
            <option value="daily">Every day</option>
            <option value="weekly">Weekly on selected days</option>
            <option value="monthly">Monthly on a date</option>
          </select>
        </Field>
        <Field label={`Deadline (team time, ${tzLabel(org.timezone)})`}>
          <input type="time" className={inputCls} {...register("due_time")} />
        </Field>
      </div>
      {freq === "weekly" && (
        <Field label="Days" error={formState.errors.weekdays?.message}>
          <div className="flex gap-1">
            {DAYS.map((d, i) => {
              const n = i + 1;
              const on = weekdays.includes(n);
              return (
                <button type="button" key={d} aria-pressed={on}
                  onClick={() => setValue("weekdays", on ? weekdays.filter((x) => x !== n) : [...weekdays, n].sort())}
                  className={`h-8 w-10 rounded-md border text-xs ${on ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}>
                  {d}
                </button>
              );
            })}
          </div>
        </Field>
      )}
      {freq === "monthly" && (
        <Field label="Day of month (29-31 fall on the last day of shorter months)">
          <input type="number" min={1} max={31} className={inputCls} {...register("month_day", { valueAsNumber: true })} />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Start date"><input type="date" className={inputCls} disabled={editing} {...register("start_date")} /></Field>
        <Field label="End date (optional)" error={formState.errors.end_date?.message}><input type="date" className={inputCls} {...register("end_date")} /></Field>
        <Field label="Priority">
          <select className={inputCls} {...register("priority")}>
            <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option>
          </select>
        </Field>
        <Field label="Category">
          <select className={inputCls} {...register("category_id")}>
            <option value="">None</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Description (optional)">
        <textarea rows={3} className={inputCls} {...register("description")} />
      </Field>
      {mgmt && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" {...register("is_required")} className="h-4 w-4" /> Required deliverable (official KPI)
        </label>
      )}
      {editing && (
        <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-medium text-slate-600">Apply changes to</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="scope" checked={scope === "today_and_future"} onChange={() => setScope("today_and_future")} className="mt-0.5" />
            <span>Today&apos;s and future tasks<span className="block text-xs text-slate-500">Includes today&apos;s task if it hasn&apos;t been started yet.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="scope" checked={scope === "future"} onChange={() => setScope("future")} className="mt-0.5" />
            <span>Future tasks only<span className="block text-xs text-slate-500">Starting tomorrow. Today&apos;s task stays as it is.</span></span>
          </label>
          <p className="text-xs text-slate-500">Tasks already started, blocked or completed are never changed, so past results and KPIs stay accurate. To change one day only, open that task on the board and edit its deadline.</p>
        </fieldset>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button variant="primary" disabled={formState.isSubmitting}>{editing ? "Save changes" : "Create"}</Button>
      </div>
    </form>
  );
}

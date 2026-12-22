"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Repeat, ShieldCheck } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/client";
import { fmtTime, tzLabel } from "@/lib/dates";
import { isManagement, PRIORITY_STYLE, STATUSES, STATUS_STYLE, type Priority, type Task, type TaskStatus } from "@/lib/types";
import { cn, isOverdue } from "@/lib/utils";
import { LocalTime, OrgTz, useApp } from "../app-context";
import { Avatar, Badge, Button, inputCls, Modal } from "../ui";
import { useToast } from "../toast";

type History = { id: number; from_status: TaskStatus | null; to_status: TaskStatus; note: string | null; changed_by: string | null; changed_at: string };
type Comment = { id: number; author_id: string; body: string; created_at: string };

export function TaskDrawer({
  task,
  onClose,
  onMove,
}: {
  task: Task | null;
  onClose: () => void;
  onMove: (t: Task, to: TaskStatus) => void;
}) {
  return (
    <Modal open={!!task} onClose={onClose} title="Task details" side>
      {task && <DrawerBody key={task.id} task={task} onMove={onMove} onClose={onClose} />}
    </Modal>
  );
}

function DrawerBody({ task, onMove, onClose }: { task: Task; onMove: (t: Task, to: TaskStatus) => void; onClose: () => void }) {
  const { me, org, people, categories } = useApp();
  const toast = useToast();
  const router = useRouter();
  const [history, setHistory] = useState<History[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [comment, setComment] = useState("");
  const [editing, setEditing] = useState(false);
  const [excuseReason, setExcuseReason] = useState("");
  const origDate = fmtTime(task.due_at, "yyyy-MM-dd");
  const origTime = fmtTime(task.due_at, "HH:mm");
  const [draft, setDraft] = useState({ title: task.title, description: task.description ?? "", priority: task.priority, category_id: task.category_id ?? "", due_date: origDate, due_time: origTime });
  const mgmt = isManagement(me.role);
  const canEdit = mgmt || (task.assignee_id === me.id && task.source === "self");
  const person = (id: string | null) => people.find((p) => p.id === id);
  const assignee = person(task.assignee_id);
  const category = categories.find((c) => c.id === task.category_id);

  useEffect(() => {
    const supabase = getBrowserClient();
    let live = true;
    Promise.all([
      supabase.from("task_status_history").select("*").eq("task_id", task.id).order("changed_at", { ascending: false }),
      supabase.from("task_comments").select("*").eq("task_id", task.id).order("created_at"),
    ]).then(([h, c]) => {
      if (!live) return;
      setHistory((h.data ?? []) as History[]);
      setComments((c.data ?? []) as Comment[]);
    });
    return () => {
      live = false;
    };
  }, [task.id, task.status]);

  async function addComment() {
    if (!comment.trim()) return;
    const { data, error } = await getBrowserClient().rpc("add_task_comment", { p_task: task.id, p_body: comment });
    if (error) return toast({ kind: "error", message: error.message });
    setComments((c) => [...c, data as Comment]);
    setComment("");
  }

  async function saveEdit() {
    const { error } = await getBrowserClient().rpc("update_task_details", {
      p_task: task.id,
      p_title: draft.title,
      p_description: draft.description || null,
      p_priority: draft.priority,
      p_category_id: draft.category_id || null,
    });
    if (error) return toast({ kind: "error", message: error.message });
    if (task.status !== "completed" && (draft.due_date !== origDate || draft.due_time !== origTime)) {
      const r = await getBrowserClient().rpc("reschedule_task", { p_task: task.id, p_due_date: draft.due_date, p_due_time: draft.due_time });
      if (r.error) return toast({ kind: "error", message: r.error.message });
    }
    setEditing(false);
    toast({ kind: "success", message: "Task updated" });
    router.refresh();
  }

  async function excuse() {
    const reason = excuseReason;
    if (!reason.trim()) return;
    const { error } = await getBrowserClient().rpc("excuse_task", { p_task: task.id, p_reason: reason });
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: "Deliverable excused" });
    onClose();
    router.refresh();
  }

  const late = task.completed_at && task.completed_at > task.due_at;

  return (
    <div className="space-y-6">
      {editing ? (
        <div className="space-y-3">
          <input className={inputCls} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} aria-label="Title" />
          <textarea className={inputCls} rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} aria-label="Description" />
          <div className="grid grid-cols-2 gap-2">
            <select className={inputCls} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Priority })} aria-label="Priority">
              {(["low", "medium", "high", "urgent"] as const).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className={inputCls} value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })} aria-label="Category">
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          {task.status !== "completed" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500">Due date
                <input type="date" className={inputCls} value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value })} />
              </label>
              <label className="text-xs text-slate-500">Due time ({tzLabel(org.timezone)})
                <input type="time" className={inputCls} value={draft.due_time} onChange={(e) => setDraft({ ...draft, due_time: e.target.value })} />
              </label>
              {task.template_id && <p className="col-span-2 text-xs text-slate-500">Changing the deadline here affects this day only. Edit the recurring deliverable to change every day.</p>}
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="primary" size="sm" onClick={saveEdit}>Save</Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div>
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-lg font-semibold leading-snug">{task.title}</h3>
            {canEdit && <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>}
          </div>
          {task.description && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{task.description}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Badge className={STATUS_STYLE[task.status].badge}>{STATUSES.find((s) => s.key === task.status)?.label}</Badge>
            <Badge className={PRIORITY_STYLE[task.priority]}>{task.priority}</Badge>
            {category && <Badge className="bg-slate-100 text-slate-600">{category.name}</Badge>}
            {task.template_id && <Badge className="bg-slate-100 text-slate-600"><Repeat size={11} /> Recurring</Badge>}
            {task.is_required && <Badge className="bg-indigo-50 text-indigo-700"><ShieldCheck size={11} /> Required</Badge>}
            <Badge className="bg-slate-100 text-slate-600">{task.source === "self" ? "Self-created" : "Assigned by management"}</Badge>
          </div>
        </div>
      )}

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Status</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STATUSES.map((s) => (
            <button
              key={s.key}
              onClick={() => onMove(task, s.key)}
              aria-pressed={task.status === s.key}
              className={cn(
                "rounded-lg border px-2 py-2 text-xs font-medium",
                task.status === s.key ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600 hover:bg-slate-50",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {task.status === "blocked" && task.blocker_reason && (
          <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">Blocked: {task.blocker_reason}</p>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">Assignee</dt>
          <dd className="mt-0.5 flex items-center gap-1.5">{assignee && <Avatar name={assignee.full_name} color={assignee.avatar_color} size={20} />}{assignee?.full_name}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Due</dt>
          <dd className={cn("mt-0.5", isOverdue(task) && "font-medium text-red-600")}>{fmtTime(task.due_at, "EEE, MMM d · h:mm a")}<OrgTz />{isOverdue(task) && " (overdue)"}
            <LocalTime iso={task.due_at} pattern="EEE, MMM d · h:mm a" className="block text-xs font-normal text-slate-500" prefix="Your time: " /></dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">First started</dt>
          <dd className="mt-0.5">{fmtTime(task.first_started_at, "MMM d · h:mm a") || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Completed</dt>
          <dd className={cn("mt-0.5", late && "text-red-600")}>
            {task.completed_at ? <>{fmtTime(task.completed_at, "MMM d · h:mm a")}<OrgTz />{late ? " (late)" : " (on time)"}<LocalTime iso={task.completed_at} pattern="MMM d · h:mm a" className="block text-xs text-slate-500" prefix="Your time: " /></> : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Created by</dt>
          <dd className="mt-0.5">{person(task.created_by)?.full_name}</dd>
        </div>
        {task.reopen_reason && (
          <div>
            <dt className="text-xs text-slate-500">Last reopened</dt>
            <dd className="mt-0.5">{fmtTime(task.reopened_at, "MMM d · h:mm a")}: {task.reopen_reason}</dd>
          </div>
        )}
      </dl>

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Comments</p>
        <div className="space-y-2">
          {comments.map((c) => {
            const a = person(c.author_id);
            return (
              <div key={c.id} className="rounded-lg bg-slate-50 p-2.5 text-sm">
                <p className="text-xs text-slate-500">{a?.full_name} · {fmtTime(c.created_at, "MMM d, h:mm a")}</p>
                <p className="mt-0.5 whitespace-pre-wrap">{c.body}</p>
              </div>
            );
          })}
          <div className="flex gap-2">
            <input className={inputCls} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment or link..." aria-label="New comment"
              onKeyDown={(e) => e.key === "Enter" && addComment()} />
            <Button onClick={addComment} disabled={!comment.trim()}>Post</Button>
          </div>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">History</p>
        <ol className="space-y-1.5 text-xs text-slate-600">
          {history.map((h) => (
            <li key={h.id}>
              <span className="text-slate-400">{fmtTime(h.changed_at, "MMM d, h:mm a")}</span>{" "}
              {person(h.changed_by)?.full_name ?? "System"} moved to{" "}
              <span className="font-medium">{STATUSES.find((s) => s.key === h.to_status)?.label}</span>
              {h.note && <span className="text-slate-500">: {h.note}</span>}
            </li>
          ))}
          {history.length === 0 && <li className="text-slate-400">No status changes yet.</li>}
        </ol>
      </div>

      {mgmt && task.status !== "completed" && (
        <div className="border-t border-slate-100 pt-4">
          <p className="mb-2 text-xs text-slate-500">Excuse this deliverable (approved leave or cancellation). It is excluded from KPIs.</p>
          <div className="flex gap-2">
            <input className={inputCls} value={excuseReason} onChange={(e) => setExcuseReason(e.target.value)} placeholder="Reason, e.g. Approved leave" aria-label="Excuse reason" />
            <Button onClick={excuse} disabled={!excuseReason.trim()}>Excuse</Button>
          </div>
        </div>
      )}
    </div>
  );
}

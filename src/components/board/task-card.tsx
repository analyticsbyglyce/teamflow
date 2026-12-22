"use client";
import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { AlertTriangle, Check, Clock, Repeat, ShieldCheck } from "lucide-react";
import { PRIORITY_STYLE, STATUSES, type Task, type TaskStatus } from "@/lib/types";
import { fmtTime, todayStr } from "@/lib/dates";
import { cn, isDueSoon, isOverdue } from "@/lib/utils";
import { LocalTime, OrgTz, useApp } from "../app-context";
import { Avatar, Badge } from "../ui";

export function TaskCard({
  task,
  showAssignee,
  onOpen,
  onMove,
}: {
  task: Task;
  showAssignee: boolean;
  onOpen: (t: Task) => void;
  onMove: (t: Task, to: TaskStatus) => void;
}) {
  const { people, categories } = useApp();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });
  const assignee = people.find((p) => p.id === task.assignee_id);
  const category = categories.find((c) => c.id === task.category_id);
  const overdue = isOverdue(task);
  const soon = isDueSoon(task);
  const done = task.status === "completed";
  const late = done && task.completed_at && task.completed_at > task.due_at;
  const dueLabel =
    task.due_date === todayStr() ? fmtTime(task.due_at) : fmtTime(task.due_at, "MMM d, h:mm a");

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        "group relative rounded-lg border bg-white p-3 shadow-sm transition-shadow hover:shadow-md",
        overdue ? "border-red-200" : "border-slate-200",
        isDragging && "z-50 opacity-80 shadow-lg",
      )}
    >
      {/* drag handle = whole card surface; clicking opens details */}
      <div
        {...listeners}
        {...attributes}
        role="button"
        aria-roledescription="Draggable task"
        aria-label={`${task.title}. Press space to pick up and move with arrow keys, or Enter to open.`}
        onClick={() => onOpen(task)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onOpen(task);
          else listeners?.onKeyDown?.(e);
        }}
        className="cursor-grab touch-manipulation pr-7 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 active:cursor-grabbing"
      >
        <p className={cn("text-sm font-medium leading-snug text-slate-900", done && "text-slate-500 line-through decoration-slate-300")}>
          {task.title}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Badge className={PRIORITY_STYLE[task.priority]}>{task.priority}</Badge>
          {category && (
            <Badge className="bg-slate-50 text-slate-600">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: category.color }} />
              {category.name}
            </Badge>
          )}
          {task.template_id && <Repeat size={12} className="text-slate-400" aria-label="Recurring" />}
          {task.is_required && <ShieldCheck size={12} className="text-indigo-500" aria-label="Required deliverable" />}
        </div>
        {task.status === "blocked" && task.blocker_reason && (
          <p className="mt-2 flex gap-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {task.blocker_reason}
          </p>
        )}
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span
            className={cn(
              "flex items-center gap-1",
              overdue ? "font-medium text-red-600" : soon ? "font-medium text-amber-600" : "text-slate-500",
            )}
          >
            <Clock size={12} />
            {overdue ? `Overdue · ${dueLabel}` : soon ? `Due soon · ${dueLabel}` : dueLabel}
            <OrgTz />
            {late && <span className="text-red-600">· late</span>}
          </span>
          {showAssignee && assignee && <Avatar name={assignee.full_name} color={assignee.avatar_color} size={22} />}
        </div>
        <LocalTime iso={task.due_at} className="mt-0.5 block text-[11px] text-slate-400" prefix="Your time: " />
      </div>

      {/* one-click complete (also works on touch, no dragging needed) */}
      {!done && (
        <button
          onClick={() => onMove(task, "completed")}
          className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 text-transparent hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-600 focus-visible:text-emerald-600"
          aria-label={`Mark "${task.title}" completed`}
          title="Mark completed"
        >
          <Check size={14} />
        </button>
      )}
      {done && (
        <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check size={14} />
        </span>
      )}
      <label className="sr-only" htmlFor={`st-${task.id}`}>Change status</label>
      <select
        id={`st-${task.id}`}
        value={task.status}
        onChange={(e) => onMove(task, e.target.value as TaskStatus)}
        className="mt-2 w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600 md:hidden"
      >
        {STATUSES.map((s) => (
          <option key={s.key} value={s.key}>{s.label}</option>
        ))}
      </select>
    </div>
  );
}

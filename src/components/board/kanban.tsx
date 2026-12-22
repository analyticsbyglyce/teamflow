"use client";
import { useMemo, useState } from "react";
import {
  DndContext, KeyboardSensor, PointerSensor, TouchSensor, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { STATUSES, STATUS_STYLE, type Task, type TaskStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { TaskCard } from "./task-card";
import { useTaskActions } from "./use-task-actions";
import { StatusPrompts } from "./status-prompts";
import { TaskDrawer } from "./task-drawer";
import { Modal } from "../ui";
import { TaskForm } from "../task-form";

function Column({
  status,
  tasks,
  collapsed,
  onToggle,
  onAdd,
  children,
}: {
  status: TaskStatus;
  tasks: Task[];
  collapsed: boolean;
  onToggle: () => void;
  onAdd?: () => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const label = STATUSES.find((s) => s.key === status)!.label;
  return (
    <section
      ref={setNodeRef}
      aria-label={`${label} column`}
      className={cn(
        "flex min-w-0 flex-col rounded-xl bg-slate-100/70 p-2 transition-colors",
        isOver && "bg-indigo-50 ring-2 ring-indigo-200",
        collapsed ? "md:w-14 md:flex-none" : "md:flex-1",
      )}
    >
      <header className="flex items-center gap-2 px-1.5 py-1.5">
        <button onClick={onToggle} className="text-slate-400 hover:text-slate-700" aria-label={collapsed ? `Expand ${label}` : `Collapse ${label}`}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        </button>
        <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_STYLE[status].dot)} />
        {!collapsed && <h3 className="text-sm font-semibold text-slate-700">{label}</h3>}
        <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-500">{tasks.length}</span>
        {!collapsed && onAdd && (
          <button onClick={onAdd} className="ml-auto rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700" aria-label={`Add task to ${label}`}>
            <Plus size={16} />
          </button>
        )}
      </header>
      {!collapsed && <div className="flex min-h-24 flex-col gap-2 p-0.5">{children}</div>}
    </section>
  );
}

export function Kanban({
  tasks: initial,
  showAssignee = false,
  allowQuickAdd = true,
  defaultAssignee,
}: {
  tasks: Task[];
  showAssignee?: boolean;
  allowQuickAdd?: boolean;
  defaultAssignee?: string;
}) {
  const { tasks, move, apply, prompt, setPrompt } = useTaskActions(initial);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<TaskStatus | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const byStatus = useMemo(() => {
    const m: Record<TaskStatus, Task[]> = { not_started: [], in_progress: [], blocked: [], completed: [] };
    for (const t of tasks) m[t.status].push(t);
    return m;
  }, [tasks]);
  const open = tasks.find((t) => t.id === openId) ?? null;

  function onDragEnd(e: DragEndEvent) {
    const task = e.active.data.current?.task as Task | undefined;
    const to = e.over?.id as TaskStatus | undefined;
    if (task && to) move(task, to);
  }

  return (
    <>
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="flex flex-col gap-3 md:flex-row md:items-start">
          {STATUSES.map(({ key }) => (
            <Column
              key={key}
              status={key}
              tasks={byStatus[key]}
              collapsed={!!collapsed[key]}
              onToggle={() => setCollapsed((c) => ({ ...c, [key]: !c[key] }))}
              onAdd={allowQuickAdd && key !== "blocked" ? () => setAdding(key) : undefined}
            >
              {byStatus[key].length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">
                  Nothing here
                </p>
              )}
              {byStatus[key].map((t) => (
                <TaskCard key={t.id} task={t} showAssignee={showAssignee} onOpen={(x) => setOpenId(x.id)} onMove={move} />
              ))}
            </Column>
          ))}
        </div>
      </DndContext>
      <TaskDrawer task={open} onClose={() => setOpenId(null)} onMove={move} />
      <StatusPrompts prompt={prompt} onCancel={() => setPrompt(null)} onConfirm={(task, to, note) => { setPrompt(null); void apply(task, to, note); }} />
      <Modal open={!!adding} onClose={() => setAdding(null)} title="New task" size="lg">
        <TaskForm onDone={() => setAdding(null)} initialStatus={adding ?? undefined} defaultAssignee={defaultAssignee} />
      </Modal>
    </>
  );
}

"use client";
import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Columns3, List } from "lucide-react";
import { BOARD_VIEWS } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useApp } from "../app-context";
import { Kanban } from "./kanban";
import { TaskTable } from "./task-table";

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

export function useFilteredTasks(tasks: Task[]) {
  const params = useSearchParams();
  return useMemo(() => {
    const q = params.get("q")?.toLowerCase() ?? "";
    const priority = params.get("priority");
    const category = params.get("category");
    const source = params.get("source");
    const required = params.get("required") === "1";
    const recurring = params.get("recurring");
    const sort = params.get("sort") ?? "due";
    const out = tasks.filter(
      (t) =>
        (!q || t.title.toLowerCase().includes(q)) &&
        (!priority || t.priority === priority) &&
        (!category || t.category_id === category) &&
        (!source || t.source === source) &&
        (!required || t.is_required) &&
        (!recurring || (recurring === "1" ? !!t.template_id : !t.template_id)),
    );
    if (sort === "priority") out.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.due_at.localeCompare(b.due_at));
    else if (sort === "title") out.sort((a, b) => a.title.localeCompare(b.title));
    return out;
  }, [tasks, params]);
}

export function BoardToolbar({ showViews = true, showMode = true }: { showViews?: boolean; showMode?: boolean }) {
  const { categories } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  const view = params.get("view") ?? "today";
  const mode = params.get("mode") ?? "board";
  const sel = "h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {showViews && (
        <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Date range">
          {BOARD_VIEWS.map((v) => (
            <button
              key={v.key}
              role="tab"
              aria-selected={view === v.key}
              onClick={() => set("view", v.key === "today" ? null : v.key)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium",
                view === v.key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50",
              )}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}
      <select aria-label="Priority" className={sel} value={params.get("priority") ?? ""} onChange={(e) => set("priority", e.target.value || null)}>
        <option value="">All priorities</option>
        <option value="urgent">Urgent</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </select>
      <select aria-label="Category" className={sel} value={params.get("category") ?? ""} onChange={(e) => set("category", e.target.value || null)}>
        <option value="">All categories</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <select aria-label="Source" className={sel} value={params.get("source") ?? ""} onChange={(e) => set("source", e.target.value || null)}>
        <option value="">All sources</option>
        <option value="management">Assigned by management</option>
        <option value="self">Self-created</option>
      </select>
      <select aria-label="Recurrence" className={sel} value={params.get("recurring") ?? ""} onChange={(e) => set("recurring", e.target.value || null)}>
        <option value="">Recurring and one-time</option>
        <option value="1">Recurring only</option>
        <option value="0">One-time only</option>
      </select>
      <label className="flex items-center gap-1.5 text-xs text-slate-600">
        <input type="checkbox" checked={params.get("required") === "1"} onChange={(e) => set("required", e.target.checked ? "1" : null)} />
        Required only
      </label>
      <select aria-label="Sort" className={sel} value={params.get("sort") ?? "due"} onChange={(e) => set("sort", e.target.value === "due" ? null : e.target.value)}>
        <option value="due">Sort: due time</option>
        <option value="priority">Sort: priority</option>
        <option value="title">Sort: title</option>
      </select>
      {params.get("q") && (
        <Link href={path} className="text-xs text-indigo-600 hover:underline">Clear search &quot;{params.get("q")}&quot;</Link>
      )}
      {showMode && <div className="ml-auto flex rounded-lg border border-slate-200 bg-white p-0.5">
        <button aria-label="Board view" aria-pressed={mode === "board"} onClick={() => set("mode", null)} className={cn("rounded-md p-1.5", mode === "board" ? "bg-slate-100 text-slate-900" : "text-slate-400")}>
          <Columns3 size={15} />
        </button>
        <button aria-label="List view" aria-pressed={mode === "list"} onClick={() => set("mode", "list")} className={cn("rounded-md p-1.5", mode === "list" ? "bg-slate-100 text-slate-900" : "text-slate-400")}>
          <List size={15} />
        </button>
      </div>}
    </div>
  );
}

export function BoardView({ tasks, showAssignee, defaultAssignee }: { tasks: Task[]; showAssignee: boolean; defaultAssignee?: string }) {
  const filtered = useFilteredTasks(tasks);
  const params = useSearchParams();
  return params.get("mode") === "list" ? (
    <TaskTable tasks={filtered} showAssignee={showAssignee} />
  ) : (
    <Kanban tasks={filtered} showAssignee={showAssignee} defaultAssignee={defaultAssignee} />
  );
}

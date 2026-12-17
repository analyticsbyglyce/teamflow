"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { STATUSES, STATUS_STYLE, type Task } from "@/lib/types";
import { cn, isOverdue, shortName } from "@/lib/utils";
import { useApp } from "../app-context";
import { Avatar, Card } from "../ui";
import { Kanban } from "./kanban";
import { TaskTable } from "./task-table";
import { useFilteredTasks } from "./board-view";

const LAYOUTS = [
  { key: "swimlanes", label: "Supervisor swimlanes" },
  { key: "kanban", label: "Consolidated Kanban" },
  { key: "table", label: "Management table" },
] as const;

export function TeamBoard({ tasks }: { tasks: Task[] }) {
  const { supervisors } = useApp();
  const filtered = useFilteredTasks(tasks);
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const layout = params.get("layout") ?? "swimlanes";
  const [open, setOpen] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-4">
      <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 sm:w-fit" role="tablist" aria-label="Team board layout">
        {LAYOUTS.map((l) => (
          <button
            key={l.key}
            role="tab"
            aria-selected={layout === l.key}
            onClick={() => {
              const next = new URLSearchParams(params.toString());
              if (l.key === "swimlanes") next.delete("layout");
              else next.set("layout", l.key);
              router.replace(`${path}?${next.toString()}`, { scroll: false });
            }}
            className={cn("flex-1 rounded-md px-3 py-1.5 text-xs font-medium", layout === l.key ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-50")}
          >
            {l.label}
          </button>
        ))}
      </div>

      {layout === "kanban" && <Kanban tasks={filtered} showAssignee allowQuickAdd={false} />}
      {layout === "table" && <TaskTable tasks={filtered} showAssignee />}
      {layout === "swimlanes" && (
        <Card className="overflow-hidden">
          <div className="hidden grid-cols-[minmax(180px,1.5fr)_repeat(5,1fr)] border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500 md:grid">
            <span>Supervisor</span>
            {STATUSES.map((s) => <span key={s.key} className="text-center">{s.label}</span>)}
            <span className="text-center">Overdue</span>
          </div>
          {supervisors.map((s) => {
            const mine = filtered.filter((t) => t.assignee_id === s.id);
            const count = (k: string) => mine.filter((t) => t.status === k).length;
            const overdue = mine.filter(isOverdue).length;
            const expanded = !!open[s.id];
            return (
              <div key={s.id} className="border-b border-slate-100 last:border-0">
                <button
                  onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}
                  aria-expanded={expanded}
                  className="grid w-full grid-cols-2 items-center gap-2 px-4 py-3 text-left hover:bg-slate-50 md:grid-cols-[minmax(180px,1.5fr)_repeat(5,1fr)]"
                >
                  <span className="col-span-2 flex items-center gap-2 font-medium md:col-span-1">
                    {expanded ? <ChevronDown size={16} className="text-slate-400" /> : <ChevronRight size={16} className="text-slate-400" />}
                    <Avatar name={s.full_name} color={s.avatar_color} size={28} />
                    {shortName(s.full_name)}
                  </span>
                  {STATUSES.map((st) => (
                    <span key={st.key} className="flex items-center gap-1.5 text-sm md:justify-center">
                      <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[st.key].dot)} />
                      <span className="md:hidden text-xs text-slate-500">{st.label}</span>
                      <span className="font-semibold tabular-nums">{count(st.key)}</span>
                    </span>
                  ))}
                  <span className={cn("flex items-center gap-1 text-sm font-semibold tabular-nums md:justify-center", overdue ? "text-red-600" : "text-slate-400")}>
                    {overdue > 0 && <AlertTriangle size={13} />}
                    <span className="md:hidden text-xs font-normal">Overdue</span> {overdue}
                  </span>
                </button>
                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50/50 p-3">
                    <div className="mb-2 flex gap-3 text-xs">
                      <Link className="text-indigo-600 hover:underline" href={`/board?user=${s.id}`}>Open full board</Link>
                      <Link className="text-indigo-600 hover:underline" href={`/dashboard?user=${s.id}`}>Performance</Link>
                    </div>
                    <Kanban tasks={mine} allowQuickAdd={false} />
                  </div>
                )}
              </div>
            );
          })}
          {supervisors.length === 0 && <p className="p-6 text-center text-sm text-slate-400">No supervisors in your team yet.</p>}
        </Card>
      )}
    </div>
  );
}

"use client";
import { useState } from "react";
import { fmtTime } from "@/lib/dates";
import { STATUSES, STATUS_STYLE, PRIORITY_STYLE, type Task, type TaskStatus } from "@/lib/types";
import { cn, isOverdue, shortName } from "@/lib/utils";
import { LocalTime, OrgTz, useApp } from "../app-context";
import { Avatar, Badge, Button, Card } from "../ui";
import { useTaskActions } from "./use-task-actions";
import { StatusPrompts } from "./status-prompts";
import { TaskDrawer } from "./task-drawer";

const PAGE = 50;

export function TaskTable({ tasks: initial, showAssignee }: { tasks: Task[]; showAssignee: boolean }) {
  const { people, categories } = useApp();
  const { tasks, move, apply, prompt, setPrompt } = useTaskActions(initial);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = tasks.slice(page * PAGE, page * PAGE + PAGE);
  const pages = Math.max(1, Math.ceil(tasks.length / PAGE));

  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
            <tr>
              {showAssignee && <th className="px-3 py-2 font-medium">Supervisor</th>}
              <th className="px-3 py-2 font-medium">Deliverable</th>
              <th className="px-3 py-2 font-medium">Category</th>
              <th className="px-3 py-2 font-medium">Priority</th>
              <th className="px-3 py-2 font-medium">Frequency</th>
              <th className="px-3 py-2 font-medium">Due</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Completed</th>
              <th className="px-3 py-2 font-medium">Timeliness</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((t) => {
              const a = people.find((p) => p.id === t.assignee_id);
              const late = t.completed_at && t.completed_at > t.due_at;
              return (
                <tr key={t.id} className="hover:bg-slate-50">
                  {showAssignee && (
                    <td className="px-3 py-2">
                      {a && <span className="flex items-center gap-1.5 whitespace-nowrap"><Avatar name={a.full_name} color={a.avatar_color} size={20} />{shortName(a.full_name)}</span>}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <button className="text-left font-medium text-slate-900 hover:text-indigo-600" onClick={() => setOpenId(t.id)}>{t.title}</button>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{categories.find((c) => c.id === t.category_id)?.name ?? "—"}</td>
                  <td className="px-3 py-2"><Badge className={PRIORITY_STYLE[t.priority]}>{t.priority}</Badge></td>
                  <td className="px-3 py-2 text-slate-600">{t.template_id ? "Recurring" : "One-time"}</td>
                  <td className={cn("whitespace-nowrap px-3 py-2", isOverdue(t) ? "font-medium text-red-600" : "text-slate-600")}>
                    {fmtTime(t.due_at, "MMM d, h:mm a")}<OrgTz />
                    <LocalTime iso={t.due_at} pattern="MMM d, h:mm a" className="block text-[11px] font-normal text-slate-400" />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      aria-label={`Status of ${t.title}`}
                      value={t.status}
                      onChange={(e) => move(t, e.target.value as TaskStatus)}
                      className={cn("rounded-md border-0 px-2 py-1 text-xs font-medium", STATUS_STYLE[t.status].badge)}
                    >
                      {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fmtTime(t.completed_at, "MMM d, h:mm a") || "—"}</td>
                  <td className="px-3 py-2 text-xs">
                    {t.status === "completed" ? (
                      late ? <span className="text-red-600">Late</span> : <span className="text-emerald-600">On time</span>
                    ) : isOverdue(t) ? <span className="text-red-600">Overdue</span> : <span className="text-slate-400">Pending</span>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-10 text-center text-sm text-slate-400">No tasks match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          <span>{tasks.length} tasks · page {page + 1} of {pages}</span>
          <div className="flex gap-1">
            <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      )}
      <TaskDrawer task={tasks.find((t) => t.id === openId) ?? null} onClose={() => setOpenId(null)} onMove={move} />
      <StatusPrompts prompt={prompt} onCancel={() => setPrompt(null)} onConfirm={(task, to, note) => { setPrompt(null); void apply(task, to, note); }} />
    </Card>
  );
}

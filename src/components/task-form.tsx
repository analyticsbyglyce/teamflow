"use client";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { getBrowserClient } from "@/lib/supabase/client";
import { isManagement, type TaskStatus } from "@/lib/types";
import { todayStr, tzLabel } from "@/lib/dates";
import { shortName } from "@/lib/utils";
import { useApp } from "./app-context";
import { Button, Field, inputCls } from "./ui";
import { useToast } from "./toast";

const schema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().max(4000).optional(),
  assignees: z.array(z.string()),
  due_date: z.string().min(1, "Due date is required"),
  due_time: z.string().min(1),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  category_id: z.string().optional(),
  is_required: z.boolean(),
});
type Values = z.infer<typeof schema>;

export function TaskForm({
  onDone,
  defaultAssignee,
  initialStatus,
}: {
  onDone: () => void;
  defaultAssignee?: string;
  initialStatus?: TaskStatus;
}) {
  const { me, org, supervisors, categories } = useApp();
  const mgmt = isManagement(me.role);
  const router = useRouter();
  const toast = useToast();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      description: "",
      assignees: [defaultAssignee ?? me.id],
      due_date: todayStr(),
      due_time: "17:00",
      priority: "medium",
      category_id: "",
      is_required: mgmt,
    },
  });
  const { register, handleSubmit, formState, setValue, control } = form;
  const assignees = useWatch({ control, name: "assignees" });

  async function onSubmit(v: Values) {
    if (!v.assignees.length) {
      form.setError("assignees", { message: "Choose at least one assignee" });
      return;
    }
    const supabase = getBrowserClient();
    const { data, error } = await supabase.rpc("create_task", {
      p_title: v.title,
      p_assignee_ids: v.assignees,
      p_due_date: v.due_date,
      p_due_time: v.due_time,
      p_priority: v.priority,
      p_category_id: v.category_id || null,
      p_description: v.description || null,
      p_is_required: v.is_required,
    });
    if (error) return toast({ kind: "error", message: error.message });
    if (initialStatus && initialStatus !== "not_started" && Array.isArray(data)) {
      for (const t of data as { id: string }[]) {
        await supabase.rpc("set_task_status", { p_task: t.id, p_status: initialStatus, p_note: null });
      }
    }
    toast({ kind: "success", message: `Task created${v.assignees.length > 1 ? ` for ${v.assignees.length} people` : ""}` });
    router.refresh();
    onDone();
  }

  const assignable = mgmt ? supervisors : [];
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <Field label="Title" error={formState.errors.title?.message}>
        <input className={inputCls} placeholder="e.g. Submit staffing plan" {...register("title")} autoFocus />
      </Field>
      {mgmt && (
        <Field label="Assign to (one task per person)" error={formState.errors.assignees?.message}>
          <div className="flex flex-wrap gap-1.5">
            {[me, ...assignable].map((p) => {
              const on = assignees.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  aria-pressed={on}
                  onClick={() =>
                    setValue("assignees", on ? assignees.filter((a) => a !== p.id) : [...assignees, p.id])
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}
                >
                  {p.id === me.id ? "Me" : shortName(p.full_name)}
                </button>
              );
            })}
            {assignable.length > 1 && (
              <button
                type="button"
                className="px-1 text-xs text-indigo-600 hover:underline"
                onClick={() => setValue("assignees", assignable.map((p) => p.id))}
              >
                All supervisors
              </button>
            )}
          </div>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Due date" error={formState.errors.due_date?.message}>
          <input type="date" className={inputCls} {...register("due_date")} />
        </Field>
        <Field label={`Due time (team time, ${tzLabel(org.timezone)})`}>
          <input type="time" className={inputCls} {...register("due_time")} />
        </Field>
        <Field label="Priority">
          <select className={inputCls} {...register("priority")}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
        </Field>
        <Field label="Category">
          <select className={inputCls} {...register("category_id")}>
            <option value="">None</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description (optional)">
        <textarea rows={5} className={inputCls} {...register("description")} />
      </Field>
      {mgmt && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" {...register("is_required")} className="h-4 w-4 rounded border-slate-300" />
          Required deliverable (counts toward official compliance KPIs)
        </label>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button variant="primary" disabled={formState.isSubmitting}>Create task</Button>
      </div>
    </form>
  );
}

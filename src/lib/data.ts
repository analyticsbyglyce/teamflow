import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Category, Organization, Profile, Task } from "@/lib/types";
import { TZDate } from "@date-fns/tz";
import { boardRange, type BoardView, getOrgTz, nowInTz, setTimezones, todayStr } from "@/lib/dates";

export const getContext = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: me }, { data: people }, { data: categories }, { data: org }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    supabase.from("profiles").select("*").eq("is_active", true).order("full_name").returns<Profile[]>(),
    supabase.from("task_categories").select("id,name,color").order("name").returns<Category[]>(),
    supabase.from("organizations").select("id,name,timezone,working_days").maybeSingle<Organization>(),
  ]);
  if (!me || !org) redirect("/login?error=no-profile");
  setTimezones(org.timezone, me.timezone);
  return { supabase, me, org, people: people ?? [], categories: categories ?? [] };
});

/** Supervisors visible to the current user (management sees their team / org). */
export async function getVisibleSupervisors() {
  const { me, people } = await getContext();
  if (me.role === "supervisor") return people.filter((p) => p.id === me.id);
  return people.filter(
    (p) => p.role === "supervisor" && (me.role === "admin" || p.team_id === me.team_id),
  );
}

/**
 * Tasks for a board view. "Today" also pulls in unfinished overdue work from
 * earlier days and tasks completed today that were due earlier, so nothing slips.
 */
export async function getBoardTasks(assigneeIds: string[], view: BoardView): Promise<Task[]> {
  const { supabase } = await getContext();
  if (!assigneeIds.length) return [];
  const { from, to } = boardRange(view);
  const today = todayStr();
  const base = () =>
    supabase
      .from("tasks")
      .select("*")
      .in("assignee_id", assigneeIds)
      .is("archived_at", null)
      .is("excused_at", null);

  const queries = [];
  if (view === "overdue") {
    queries.push(base().neq("status", "completed").lt("due_at", new Date().toISOString()).gte("due_date", from));
  } else if (view === "completed") {
    queries.push(base().eq("status", "completed").gte("due_date", from).lte("due_date", to));
  } else {
    queries.push(base().gte("due_date", from).lte("due_date", to));
    if (view === "today" || view === "week" || view === "all") {
      // carry-over backlog: unfinished from earlier days (last 60 days)
      queries.push(base().neq("status", "completed").lt("due_date", from).gte("due_date", boardRange("overdue").from));
    }
    if (view === "today") {
      queries.push(base().eq("status", "completed").lt("due_date", today).gte("completed_at", startOfTodayIso()));
    }
  }
  const results = await Promise.all(queries.map((q) => q.order("due_at").limit(1000)));
  const map = new Map<string, Task>();
  for (const r of results) for (const t of (r.data ?? []) as Task[]) map.set(t.id, t);
  return [...map.values()].sort((a, b) => a.due_at.localeCompare(b.due_at));
}

function startOfTodayIso() {
  // midnight in the org timezone, as UTC
  const n = nowInTz();
  return new TZDate(n.getFullYear(), n.getMonth(), n.getDate(), getOrgTz()).toISOString();
}

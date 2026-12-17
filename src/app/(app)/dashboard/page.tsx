import { Suspense } from "react";
import Link from "next/link";
import { format, parseISO, subDays } from "date-fns";
import { AlertTriangle, ArrowRight, Ban, Clock, Flame, Info, Repeat, Sun } from "lucide-react";
import { getContext, getVisibleSupervisors } from "@/lib/data";
import { fmtTime, nowInTz, PERIODS, periodRange, todayStr, ymd, type Period } from "@/lib/dates";
import {
  completionRate, deadlineCompliance, formatRate, onTimeRate, rate, sumCounts, toCounts, type MetricCounts,
} from "@/lib/kpi";
import { isManagement, STATUSES, type Profile, type Task, type TaskStatus } from "@/lib/types";
import { cn, shortName } from "@/lib/utils";
import { Avatar, Card } from "@/components/ui";
import { CompletionTrend, RateBySupervisor } from "@/components/dashboard/charts";
import { DashboardFilters } from "@/components/dashboard/filters";

type Supabase = Awaited<ReturnType<typeof getContext>>["supabase"];

async function metrics(supabase: Supabase, from: string, to: string, required: boolean, assignee: string | null) {
  const { data, error } = await supabase.rpc("task_metrics", {
    p_from: from, p_to: to, p_required_only: required, p_assignee: assignee,
  });
  if (error) throw new Error(error.message);
  return new Map<string, MetricCounts>(((data ?? []) as Record<string, unknown>[]).map((r) => [String(r.assignee_id), toCounts(r)]));
}

async function trend(supabase: Supabase, from: string, to: string, required: boolean, assignee: string | null) {
  const { data } = await supabase.rpc("task_daily_trend", { p_from: from, p_to: to, p_required_only: required, p_assignee: assignee });
  return ((data ?? []) as { day: string; expected: number; completed: number; completed_on_time: number }[])
    .filter((d) => Number(d.expected) > 0)
    .map((d) => ({
      day: d.day,
      label: format(parseISO(d.day), "MMM d"),
      expected: Number(d.expected),
      completed: Number(d.completed),
      on_time: Number(d.completed_on_time),
      rate: rate(Number(d.completed), Number(d.expected)),
    }));
}

function Kpi({ label, value, sub, href, tone, help }: { label: string; value: string | number; sub?: string; href?: string; tone?: string; help?: string }) {
  const body = (
    <Card className={cn("h-full p-4 transition-shadow", href && "hover:shadow-md")}>
      <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
        {label}
        {help && <span title={help} aria-label={help}><Info size={12} className="text-slate-300" /></span>}
      </p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </Card>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

function Delta({ now, prev }: { now: number | null; prev: number | null }) {
  if (now === null || prev === null) return <span className="text-slate-400">—</span>;
  const d = now - prev;
  return (
    <span className={cn("tabular-nums", d > 0.05 ? "text-emerald-600" : d < -0.05 ? "text-red-600" : "text-slate-500")}>
      {d > 0 ? "+" : ""}{d.toFixed(1)} pts
    </span>
  );
}

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const sp = await searchParams;
  const { supabase, me, people } = await getContext();
  const supervisors = await getVisibleSupervisors();
  const mgmt = isManagement(me.role);
  const userParam = typeof sp.user === "string" && supervisors.some((s) => s.id === sp.user) ? sp.user : null;
  const subject: Profile | null = mgmt ? (userParam ? people.find((p) => p.id === userParam) ?? null : null) : me;

  if (subject) return <PersonalDashboard supabase={supabase} subject={subject} viewer={me} />;

  const period = (PERIODS.some((p) => p.key === sp.period) ? sp.period : "today") as Period;
  // management compliance reporting defaults to official required deliverables
  const required = sp.required !== "0";
  const range = periodRange(period);
  const [cur, prev] = await Promise.all([
    metrics(supabase, range.from, range.to, required, null),
    metrics(supabase, range.prevFrom, range.prevTo, required, null),
  ]);
  const team = sumCounts(supervisors.map((s) => cur.get(s.id) ?? {}));
  const trendFrom = range.from === range.to ? ymd(subDays(nowInTz(), 13)) : range.from;
  const trendTo = range.to > todayStr() ? todayStr() : range.to;
  const trendData = await trend(supabase, trendFrom, trendTo, required, null);

  const now = new Date();
  const inHour = new Date(now.getTime() + 3600_000).toISOString();
  const recent = ymd(subDays(nowInTz(), 60));
  const open = () =>
    supabase.from("tasks").select("*").is("archived_at", null).is("excused_at", null).neq("status", "completed").gte("due_date", recent);
  const [overdueQ, blockedQ, soonQ, hotQ, missQ, activityQ] = await Promise.all([
    open().lt("due_at", now.toISOString()).order("due_at", { ascending: false }).limit(8),
    open().eq("status", "blocked").order("due_at").limit(8),
    open().gte("due_at", now.toISOString()).lte("due_at", inHour).order("due_at").limit(8),
    open().in("priority", ["high", "urgent"]).eq("due_date", todayStr()).order("due_at").limit(8),
    supabase.from("tasks").select("template_id,title,assignee_id,status,completed_at,due_at")
      .not("template_id", "is", null).is("excused_at", null).is("archived_at", null)
      .gte("due_date", ymd(subDays(nowInTz(), 14))).lt("due_at", now.toISOString()),
    supabase.from("task_status_history").select("id,to_status,note,changed_at,changed_by,task:tasks(id,title,assignee_id,due_at)")
      .order("changed_at", { ascending: false }).limit(15),
  ]);
  const overdue = (overdueQ.data ?? []) as Task[];
  const blocked = (blockedQ.data ?? []) as Task[];
  const soon = (soonQ.data ?? []) as Task[];
  const hot = (hotQ.data ?? []) as Task[];
  const missedByTemplate = new Map<string, { title: string; assignee_id: string; n: number }>();
  for (const t of (missQ.data ?? []) as Task[]) {
    const missedDeadline = t.status !== "completed" || (t.completed_at ?? "") > t.due_at;
    if (!missedDeadline || !t.template_id) continue;
    const m = missedByTemplate.get(t.template_id) ?? { title: t.title, assignee_id: t.assignee_id, n: 0 };
    m.n++;
    missedByTemplate.set(t.template_id, m);
  }
  const repeatMissed = [...missedByTemplate.values()].filter((m) => m.n >= 3).sort((a, b) => b.n - a.n).slice(0, 6);
  const name = (id: string) => shortName(people.find((p) => p.id === id)?.full_name ?? "");
  const tableHref = (view: string) => `/team?layout=table&view=${view}${required ? "&required=1" : ""}`;
  const cr = completionRate(team);
  const dc = deadlineCompliance(team);
  const periodLabel = PERIODS.find((p) => p.key === period)!.label;

  return (
    <div className="space-y-5">
      <Suspense>
        <DashboardFilters period={period} required={required} />
      </Suspense>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Expected deliverables" value={team.expected} sub={periodLabel} href={tableHref(period === "today" ? "today" : "week")} help="All non-excused tasks due in the selected period" />
        <Kpi label="Completed" value={team.completed} sub={`${team.completed_on_time} on time · ${team.completed_late} late`} href={tableHref("completed")} tone="text-emerald-600" />
        <Kpi label="Completion rate" value={formatRate(cr)} sub={`${team.completed} / ${team.expected}`} help="Completed ÷ expected, weighted across the team" />
        <Kpi label="Deadline compliance" value={formatRate(dc)} sub={`${team.completed_on_time} / ${team.expected} on time`} help="Completed on or before the deadline ÷ expected" />
        <Kpi label="On-time completion" value={formatRate(onTimeRate(team))} sub={`${team.completed_on_time} / ${team.completed} completed`} help="Completed on time ÷ completed" />
        <Kpi label="In progress" value={team.in_progress} href={tableHref(period === "today" ? "today" : "week")} tone="text-blue-600" />
        <Kpi label="Not started" value={team.not_started} href={tableHref(period === "today" ? "today" : "week")} />
        <Kpi label="Blocked" value={team.blocked} href={tableHref("today")} tone="text-amber-600" />
        <Kpi label="Overdue" value={team.overdue} sub="Incomplete past deadline" href={tableHref("overdue")} tone="text-red-600" help="Incomplete deliverables in this period whose deadline has passed. Overlaps with workflow statuses." />
        <Kpi label="Completed late" value={team.completed_late} tone="text-red-600" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold">Needs attention</h2>
            <span className="text-xs text-slate-500">Live</span>
          </div>
          <div className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2">
            <AttentionList icon={<AlertTriangle size={14} className="text-red-600" />} title="Overdue" tasks={overdue} name={name} detail={(t) => `due ${fmtTime(t.due_at, "MMM d, h:mm a")}`} />
            <AttentionList icon={<Ban size={14} className="text-amber-600" />} title="Blocked" tasks={blocked} name={name} detail={(t) => t.blocker_reason ?? ""} />
            <AttentionList icon={<Clock size={14} className="text-amber-600" />} title="Due within the hour" tasks={soon} name={name} detail={(t) => `due ${fmtTime(t.due_at)}`} />
            <AttentionList icon={<Flame size={14} className="text-orange-600" />} title="High priority, unfinished today" tasks={hot} name={name} detail={(t) => `${t.priority} · due ${fmtTime(t.due_at)}`} />
            <div className="sm:col-span-2">
              <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Repeat size={14} className="text-red-600" /> Repeatedly missed deadlines (last 14 days)
              </h3>
              {repeatMissed.length === 0 ? <p className="text-sm text-slate-400">None</p> : (
                <ul className="space-y-1 text-sm">
                  {repeatMissed.map((m) => (
                    <li key={m.title + m.assignee_id}>
                      <span className="font-medium">{m.title}</span> <span className="text-slate-500">· {name(m.assignee_id)} · missed or late {m.n}×</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>

        <Card>
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold">Live activity</h2>
          </div>
          <ol className="max-h-[420px] divide-y divide-slate-50 overflow-y-auto">
            {((activityQ.data ?? []) as unknown as Activity[]).map((a) => <ActivityItem key={a.id} a={a} people={people} />)}
          </ol>
        </Card>
      </div>

      <Card>
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold">Supervisor performance · {periodLabel}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr className="text-right">
                <th className="px-4 py-2 text-left font-medium">Supervisor</th>
                <th className="px-3 py-2 font-medium">Expected</th>
                <th className="px-3 py-2 font-medium">Done</th>
                <th className="px-3 py-2 font-medium">In prog.</th>
                <th className="px-3 py-2 font-medium">Not started</th>
                <th className="px-3 py-2 font-medium">Blocked</th>
                <th className="px-3 py-2 font-medium">Overdue</th>
                <th className="px-3 py-2 font-medium">On time</th>
                <th className="px-3 py-2 font-medium">Late</th>
                <th className="px-3 py-2 text-left font-medium">Completion</th>
                <th className="px-3 py-2 font-medium">Compliance</th>
                <th className="px-3 py-2 font-medium" title="Change in completion rate versus the previous comparable period">vs prev.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {supervisors.map((s) => {
                const m = cur.get(s.id) ?? sumCounts([]);
                const p = prev.get(s.id) ?? sumCounts([]);
                const r = completionRate(m);
                return (
                  <tr key={s.id} className="text-right tabular-nums hover:bg-slate-50">
                    <td className="px-4 py-2 text-left">
                      <Link href={`/dashboard?user=${s.id}`} className="flex items-center gap-2 font-medium hover:text-indigo-600">
                        <Avatar name={s.full_name} color={s.avatar_color} size={24} /> {shortName(s.full_name)}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{m.expected}</td>
                    <td className="px-3 py-2">{m.completed}</td>
                    <td className="px-3 py-2">{m.in_progress}</td>
                    <td className="px-3 py-2">{m.not_started}</td>
                    <td className="px-3 py-2">{m.blocked}</td>
                    <td className={cn("px-3 py-2", m.overdue && "text-red-600")}>{m.overdue}</td>
                    <td className="px-3 py-2">{m.completed_on_time}</td>
                    <td className="px-3 py-2">{m.completed_late}</td>
                    <td className="px-3 py-2 text-left">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${r ?? 0}%` }} />
                        </div>
                        <span>{formatRate(r)}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2">{formatRate(deadlineCompliance(m))}</td>
                    <td className="px-3 py-2 text-xs"><Delta now={r} prev={completionRate(p)} /></td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 text-right font-medium tabular-nums">
                <td className="px-4 py-2 text-left">Team (weighted)</td>
                <td className="px-3 py-2">{team.expected}</td>
                <td className="px-3 py-2">{team.completed}</td>
                <td className="px-3 py-2">{team.in_progress}</td>
                <td className="px-3 py-2">{team.not_started}</td>
                <td className="px-3 py-2">{team.blocked}</td>
                <td className="px-3 py-2">{team.overdue}</td>
                <td className="px-3 py-2">{team.completed_on_time}</td>
                <td className="px-3 py-2">{team.completed_late}</td>
                <td className="px-3 py-2 text-left">{formatRate(cr)}</td>
                <td className="px-3 py-2">{formatRate(dc)}</td>
                <td className="px-3 py-2 text-xs"><Delta now={cr} prev={completionRate(sumCounts([...prev.values()]))} /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Team completion rate by day</h2>
          <p className="mb-2 text-xs text-slate-500">Completed ÷ expected for deliverables due each day{range.from === range.to ? " (last 14 days)" : ""}</p>
          {trendData.length ? <CompletionTrend data={trendData} /> : <p className="py-16 text-center text-sm text-slate-400">No deliverables in this range</p>}
        </Card>
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Completion rate by supervisor</h2>
          <p className="mb-2 text-xs text-slate-500">{periodLabel}</p>
          <RateBySupervisor
            data={supervisors.map((s) => {
              const m = cur.get(s.id) ?? sumCounts([]);
              return { name: shortName(s.full_name), rate: completionRate(m), completed: m.completed, expected: m.expected };
            })}
          />
        </Card>
      </div>
    </div>
  );
}

function AttentionList({ icon, title, tasks, name, detail }: { icon: React.ReactNode; title: string; tasks: Task[]; name: (id: string) => string; detail: (t: Task) => string }) {
  return (
    <div>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {icon} {title} <span className="font-normal">({tasks.length}{tasks.length === 8 ? "+" : ""})</span>
      </h3>
      {tasks.length === 0 ? <p className="text-sm text-slate-400">None</p> : (
        <ul className="space-y-1.5 text-sm">
          {tasks.map((t) => (
            <li key={t.id} className="leading-tight">
              <Link href={`/board?user=${t.assignee_id}&view=${t.due_date < todayStr() ? "overdue" : "today"}`} className="font-medium hover:text-indigo-600">{t.title}</Link>
              <span className="block text-xs text-slate-500">{name(t.assignee_id)} · {detail(t)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Activity = { id: number; to_status: TaskStatus; note: string | null; changed_at: string; changed_by: string | null; task: { id: string; title: string; assignee_id: string; due_at: string } | null };

function ActivityItem({ a, people }: { a: Activity; people: Profile[] }) {
  const who = people.find((p) => p.id === a.changed_by);
  const label = STATUSES.find((s) => s.key === a.to_status)?.label;
  const verb = a.to_status === "completed" ? "completed" : a.to_status === "in_progress" ? "started" : a.to_status === "blocked" ? "marked as Blocked" : `moved to ${label}`;
  const late = a.to_status === "completed" && a.task && a.changed_at > a.task.due_at;
  return (
    <li className="flex gap-2.5 px-4 py-2.5">
      {who && <Avatar name={who.full_name} color={who.avatar_color} size={24} />}
      <div className="min-w-0 text-sm">
        <p className="leading-snug">
          <span className="font-medium">{shortName(who?.full_name ?? "Someone")}</span> {verb}{" "}
          {a.task && <Link href={`/board?user=${a.task.assignee_id}&view=completed`} className="text-indigo-700 hover:underline">{a.task.title}</Link>}
          {late && <span className="text-red-600"> (late)</span>}
        </p>
        {a.note && <p className="truncate text-xs text-slate-500">{a.note}</p>}
        <p className="text-xs text-slate-400">{fmtTime(a.changed_at, "MMM d, h:mm a")}</p>
      </div>
    </li>
  );
}

async function PersonalDashboard({ supabase, subject, viewer }: { supabase: Supabase; subject: Profile; viewer: Profile }) {
  const today = todayStr();
  const week = periodRange("this_week");
  const month = periodRange("this_month");
  const [todayM, weekM, monthM, trendData, upcomingQ, recentQ, overdueQ, blockedQ] = await Promise.all([
    metrics(supabase, today, today, false, subject.id),
    metrics(supabase, week.from, today, false, subject.id),
    metrics(supabase, month.from, today, false, subject.id),
    trend(supabase, ymd(subDays(nowInTz(), 29)), today, false, subject.id),
    supabase.from("tasks").select("*").eq("assignee_id", subject.id).is("archived_at", null).is("excused_at", null)
      .neq("status", "completed").gte("due_at", new Date().toISOString()).order("due_at").limit(6),
    supabase.from("tasks").select("*").eq("assignee_id", subject.id).eq("status", "completed")
      .order("completed_at", { ascending: false }).limit(6),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("assignee_id", subject.id).is("archived_at", null)
      .is("excused_at", null).neq("status", "completed").lt("due_at", new Date().toISOString()).gte("due_date", ymd(subDays(nowInTz(), 60))),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("assignee_id", subject.id).is("archived_at", null)
      .is("excused_at", null).eq("status", "blocked"),
  ]);
  const t = todayM.get(subject.id) ?? sumCounts([]);
  const w = weekM.get(subject.id) ?? sumCounts([]);
  const m = monthM.get(subject.id) ?? sumCounts([]);
  const own = subject.id === viewer.id;
  const boardHref = own ? "/board" : `/board?user=${subject.id}`;
  const progress = completionRate(t);

  return (
    <div className="space-y-5">
      {!own && (
        <Suspense>
          <DashboardFilters period="today" required={false} personal subjectId={subject.id} />
        </Suspense>
      )}
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex-1">
          <p className="text-sm text-slate-500">{own ? `Good day, ${shortName(subject.full_name).split(" ")[0]}` : shortName(subject.full_name)}</p>
          <p className="mt-0.5 text-lg font-semibold">
            {t.expected === 0 ? "No deliverables due today" : `${t.completed} of ${t.expected} deliverables done today`}
          </p>
          <div className="mt-2 h-2 w-full max-w-md overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round(progress ?? 0)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${progress ?? 0}%` }} />
          </div>
        </div>
        <Link href={boardHref} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">
          <Sun size={16} /> {own ? "Start my day" : "Open board"} <ArrowRight size={16} />
        </Link>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Due today" value={t.expected} href={boardHref} />
        <Kpi label="Completed today" value={t.completed} tone="text-emerald-600" />
        <Kpi label="Remaining today" value={t.expected - t.completed} href={boardHref} />
        <Kpi label="Overdue" value={overdueQ.count ?? 0} tone="text-red-600" href={`${boardHref}${own ? "?" : "&"}view=overdue`} sub="All open past deadline" />
        <Kpi label="Blocked" value={blockedQ.count ?? 0} tone="text-amber-600" />
        <Kpi label="In progress" value={t.in_progress} tone="text-blue-600" />
        <Kpi label="Weekly completion" value={formatRate(completionRate(w))} sub={`${w.completed} / ${w.expected} this week so far`} />
        <Kpi label="Monthly completion" value={formatRate(completionRate(m))} sub={`${m.completed} / ${m.expected} this month so far`} />
        <Kpi label="On-time rate (month)" value={formatRate(onTimeRate(m))} sub={`${m.completed_on_time} / ${m.completed} completed`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold">Completion rate by day (last 30 days)</h2>
          <p className="mb-2 text-xs text-slate-500">Completed ÷ expected for deliverables due each day</p>
          {trendData.length ? <CompletionTrend data={trendData} /> : <p className="py-16 text-center text-sm text-slate-400">No history yet</p>}
        </Card>
        <div className="space-y-4">
          <Card>
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Upcoming deadlines</h2>
            <ul className="divide-y divide-slate-50 text-sm">
              {((upcomingQ.data ?? []) as Task[]).map((x) => (
                <li key={x.id} className="flex justify-between gap-2 px-4 py-2"><span className="truncate">{x.title}</span><span className="shrink-0 text-xs text-slate-500">{fmtTime(x.due_at, "EEE h:mm a")}</span></li>
              ))}
              {!upcomingQ.data?.length && <li className="px-4 py-3 text-slate-400">Nothing upcoming</li>}
            </ul>
          </Card>
          <Card>
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Recently completed</h2>
            <ul className="divide-y divide-slate-50 text-sm">
              {((recentQ.data ?? []) as Task[]).map((x) => {
                const late = (x.completed_at ?? "") > x.due_at;
                return (
                  <li key={x.id} className="flex justify-between gap-2 px-4 py-2">
                    <span className="truncate">{x.title}</span>
                    <span className={cn("shrink-0 text-xs", late ? "text-red-600" : "text-emerald-600")}>{fmtTime(x.completed_at, "MMM d, h:mm a")}{late ? " late" : ""}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

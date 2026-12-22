export type Role = "admin" | "senior_manager" | "supervisor";
export type TaskStatus = "not_started" | "in_progress" | "blocked" | "completed";
export type Priority = "low" | "medium" | "high" | "urgent";
export type Frequency = "daily" | "working_days" | "weekly" | "monthly";

export type Profile = {
  id: string;
  org_id: string;
  team_id: string | null;
  full_name: string;
  email: string;
  role: Role;
  avatar_color: string;
  is_active: boolean;
  timezone: string | null;
};

export type Organization = { id: string; name: string; timezone: string; working_days: number[] };

export type Category = { id: string; name: string; color: string };

export type Task = {
  id: string;
  title: string;
  description: string | null;
  assignee_id: string;
  created_by: string;
  source: "self" | "management";
  category_id: string | null;
  priority: Priority;
  is_required: boolean;
  status: TaskStatus;
  due_date: string;
  due_at: string;
  template_id: string | null;
  blocker_reason: string | null;
  first_started_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
  excused_at: string | null;
  updated_at: string;
};

export type Template = {
  id: string;
  title: string;
  description: string | null;
  assignee_id: string;
  source: "self" | "management";
  category_id: string | null;
  priority: Priority;
  is_required: boolean;
  frequency: Frequency;
  weekdays: number[] | null;
  month_day: number | null;
  due_time: string;
  start_date: string;
  end_date: string | null;
  state: "active" | "paused" | "archived";
  state_reason: string | null;
};

export const STATUSES: { key: TaskStatus; label: string }[] = [
  { key: "not_started", label: "Not Started" },
  { key: "in_progress", label: "In Progress" },
  { key: "blocked", label: "Blocked" },
  { key: "completed", label: "Completed" },
];

export const STATUS_STYLE: Record<TaskStatus, { dot: string; badge: string; bar: string }> = {
  not_started: { dot: "bg-slate-400", badge: "bg-slate-100 text-slate-700", bar: "#94a3b8" },
  in_progress: { dot: "bg-blue-500", badge: "bg-blue-50 text-blue-700", bar: "#3b82f6" },
  blocked: { dot: "bg-amber-500", badge: "bg-amber-50 text-amber-800", bar: "#f59e0b" },
  completed: { dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700", bar: "#10b981" },
};

export const PRIORITY_STYLE: Record<Priority, string> = {
  low: "bg-slate-100 text-slate-600",
  medium: "bg-sky-50 text-sky-700",
  high: "bg-orange-50 text-orange-700",
  urgent: "bg-red-100 text-red-700",
};

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  daily: "Every day",
  working_days: "Every working day",
  weekly: "Weekly",
  monthly: "Monthly",
};

export const isManagement = (role: Role) => role === "admin" || role === "senior_manager";

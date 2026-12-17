import { TZDate } from "@date-fns/tz";
import {
  addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subDays, subMonths, subWeeks,
} from "date-fns";

export const ORG_TZ = process.env.NEXT_PUBLIC_ORG_TIMEZONE ?? "Asia/Manila";

export const nowInTz = () => new TZDate(Date.now(), ORG_TZ);
export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const todayStr = () => ymd(nowInTz());

/** Format a UTC timestamp in the organization timezone. */
export function fmtTime(iso: string | null | undefined, pattern = "h:mm a") {
  if (!iso) return "";
  return format(new TZDate(new Date(iso).getTime(), ORG_TZ), pattern);
}

export type Period =
  | "today" | "yesterday" | "this_week" | "last_week" | "this_month" | "last_month" | "last_30";

export const PERIODS: { key: Period; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "this_week", label: "This Week" },
  { key: "last_week", label: "Last Week" },
  { key: "this_month", label: "This Month" },
  { key: "last_month", label: "Last Month" },
  { key: "last_30", label: "Last 30 Days" },
];

const wk = { weekStartsOn: 1 as const };

/** Inclusive [from, to] local date range for a period, plus the previous comparable range. */
export function periodRange(p: Period): { from: string; to: string; prevFrom: string; prevTo: string } {
  const n = nowInTz();
  switch (p) {
    case "today":
      return { from: ymd(n), to: ymd(n), prevFrom: ymd(subDays(n, 1)), prevTo: ymd(subDays(n, 1)) };
    case "yesterday":
      return { from: ymd(subDays(n, 1)), to: ymd(subDays(n, 1)), prevFrom: ymd(subDays(n, 2)), prevTo: ymd(subDays(n, 2)) };
    case "this_week":
      return {
        from: ymd(startOfWeek(n, wk)), to: ymd(endOfWeek(n, wk)),
        prevFrom: ymd(startOfWeek(subWeeks(n, 1), wk)), prevTo: ymd(endOfWeek(subWeeks(n, 1), wk)),
      };
    case "last_week":
      return {
        from: ymd(startOfWeek(subWeeks(n, 1), wk)), to: ymd(endOfWeek(subWeeks(n, 1), wk)),
        prevFrom: ymd(startOfWeek(subWeeks(n, 2), wk)), prevTo: ymd(endOfWeek(subWeeks(n, 2), wk)),
      };
    case "this_month":
      return {
        from: ymd(startOfMonth(n)), to: ymd(endOfMonth(n)),
        prevFrom: ymd(startOfMonth(subMonths(n, 1))), prevTo: ymd(endOfMonth(subMonths(n, 1))),
      };
    case "last_month":
      return {
        from: ymd(startOfMonth(subMonths(n, 1))), to: ymd(endOfMonth(subMonths(n, 1))),
        prevFrom: ymd(startOfMonth(subMonths(n, 2))), prevTo: ymd(endOfMonth(subMonths(n, 2))),
      };
    case "last_30":
      return { from: ymd(subDays(n, 29)), to: ymd(n), prevFrom: ymd(subDays(n, 59)), prevTo: ymd(subDays(n, 30)) };
  }
}

export type BoardView = "today" | "tomorrow" | "week" | "overdue" | "completed" | "all";
export const BOARD_VIEWS: { key: BoardView; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "week", label: "This Week" },
  { key: "overdue", label: "Overdue" },
  { key: "completed", label: "Completed" },
  { key: "all", label: "Next 7 days" },
];

export function boardRange(v: BoardView) {
  const n = nowInTz();
  switch (v) {
    case "today": return { from: ymd(n), to: ymd(n) };
    case "tomorrow": return { from: ymd(addDays(n, 1)), to: ymd(addDays(n, 1)) };
    case "week": return { from: ymd(startOfWeek(n, wk)), to: ymd(endOfWeek(n, wk)) };
    case "overdue": return { from: ymd(subDays(n, 60)), to: ymd(n) };
    case "completed": return { from: ymd(subDays(n, 7)), to: ymd(n) };
    case "all": return { from: ymd(n), to: ymd(addDays(n, 7)) };
  }
}

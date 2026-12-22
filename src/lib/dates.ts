import { TZDate } from "@date-fns/tz";
import {
  addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subDays, subMonths, subWeeks,
} from "date-fns";

// The organization time zone defines work hours, "today", deadlines and recurring
// generation. It is read from the organizations table on each request (server) and
// when the app shell renders (browser). This app serves one organization.
let orgTz = process.env.NEXT_PUBLIC_ORG_TIMEZONE ?? "America/New_York";
// The signed-in person's own time zone, used only to show a converted local time.
let userTz: string | null = null;

export function setTimezones(org: string, user: string | null) {
  orgTz = org;
  userTz = user && user !== org ? user : null;
}
export const getOrgTz = () => orgTz;
export const getUserTz = () => userTz;

export const nowInTz = () => new TZDate(Date.now(), orgTz);
export const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const todayStr = () => ymd(nowInTz());

/** Format a UTC timestamp in the organization time zone. */
export function fmtTime(iso: string | null | undefined, pattern = "h:mm a", tz = orgTz) {
  if (!iso) return "";
  return format(new TZDate(new Date(iso).getTime(), tz), pattern);
}

const FRIENDLY: Record<string, string> = {
  "Asia/Manila": "PHT",
  "America/New_York": "ET",
  "America/Chicago": "CT",
  "America/Denver": "MT",
  "America/Los_Angeles": "PT",
  "America/Phoenix": "MST",
  "UTC": "UTC",
};

/** Short label for a time zone, e.g. "ET" or "PHT". */
export function tzLabel(tz: string) {
  if (FRIENDLY[tz]) return FRIENDLY[tz];
  const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? tz;
}

/**
 * The same instant in the viewer's own time zone, when it differs from the
 * organization's, e.g. "11:00 PM PHT". Empty when no conversion is needed.
 */
export function fmtLocal(iso: string | null | undefined, pattern = "h:mm a") {
  if (!iso || !userTz) return "";
  const local = new TZDate(new Date(iso).getTime(), userTz);
  const org = new TZDate(new Date(iso).getTime(), orgTz);
  const dayShift = format(local, "yyyy-MM-dd") !== format(org, "yyyy-MM-dd");
  return `${format(local, dayShift && pattern === "h:mm a" ? "EEE h:mm a" : pattern)} ${tzLabel(userTz)}`;
}

/** Common time zones offered in settings. */
export const TIMEZONES: { value: string; label: string }[] = [
  { value: "America/New_York", label: "US Eastern (New York)" },
  { value: "America/Chicago", label: "US Central (Chicago)" },
  { value: "America/Denver", label: "US Mountain (Denver)" },
  { value: "America/Phoenix", label: "US Arizona (Phoenix)" },
  { value: "America/Los_Angeles", label: "US Pacific (Los Angeles)" },
  { value: "Asia/Manila", label: "Philippines (Manila)" },
  { value: "Europe/London", label: "UK (London)" },
  { value: "Asia/Singapore", label: "Singapore" },
  { value: "Australia/Sydney", label: "Australia Eastern (Sydney)" },
  { value: "UTC", label: "UTC" },
];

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

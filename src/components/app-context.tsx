"use client";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Category, Organization, Profile } from "@/lib/types";
import { fmtLocal, fmtTime, getOrgTz, getUserTz, setTimezones, tzLabel } from "@/lib/dates";

type AppCtx = { me: Profile; org: Organization; people: Profile[]; categories: Category[]; supervisors: Profile[] };
const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ value, children }: { value: AppCtx; children: ReactNode }) {
  // date helpers in the browser follow the organization's time zone
  setTimezones(value.org.timezone, value.me.timezone);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

const noop = () => () => {};
/** True only in the browser after hydration. */
export const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/** The viewer's own local time for a timestamp, when their time zone differs from the team's. */
export function LocalTime({ iso, pattern, className, prefix = "" }: { iso: string | null | undefined; pattern?: string; className?: string; prefix?: string }) {
  const client = useIsClient();
  if (!client) return null;
  const text = fmtLocal(iso, pattern);
  if (!text) return null;
  return <span className={className}>{prefix}{text}</span>;
}

/** " ET"-style suffix for team times, shown only to people in another time zone. */
export function OrgTz() {
  const client = useIsClient();
  if (!client || !getUserTz()) return null;
  return <> {tzLabel(getOrgTz())}</>;
}

// ticks every 15 seconds so clocks stay current without re-rendering the page
const subscribeClock = (cb: () => void) => {
  const id = setInterval(cb, 15_000);
  return () => clearInterval(id);
};
const minuteNow = () => Math.floor(Date.now() / 60_000);

/** Live team clock, e.g. "Tuesday, December 22, 2026 · 2:44 PM ET (your time 3:44 AM PHT)". */
export function TeamClock() {
  const minute = useSyncExternalStore(subscribeClock, minuteNow, () => 0);
  if (!minute) return <span>&nbsp;</span>;
  const iso = new Date(minute * 60_000).toISOString();
  const local = fmtLocal(iso, "EEE h:mm a");
  return (
    <span>
      {fmtTime(iso, "EEEE, MMMM d, yyyy")} · <span className="font-medium text-slate-700">{fmtTime(iso)} {tzLabel(getOrgTz())}</span> team time
      {local && <span className="text-slate-400"> (your time {local})</span>}
    </span>
  );
}

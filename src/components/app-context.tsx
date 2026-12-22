"use client";
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { Category, Organization, Profile } from "@/lib/types";
import { fmtLocal, getOrgTz, getUserTz, setTimezones, tzLabel } from "@/lib/dates";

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

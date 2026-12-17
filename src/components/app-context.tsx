"use client";
import { createContext, useContext, type ReactNode } from "react";
import type { Category, Profile } from "@/lib/types";

type AppCtx = { me: Profile; people: Profile[]; categories: Category[]; supervisors: Profile[] };
const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ value, children }: { value: AppCtx; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

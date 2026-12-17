"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PERIODS, type Period } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PersonSwitcher } from "../person-switcher";

export function DashboardFilters({
  period,
  required,
  personal = false,
  subjectId = null,
}: {
  period: Period;
  required: boolean;
  personal?: boolean;
  subjectId?: string | null;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v === null) next.delete(k);
    else next.set(k, v);
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  return (
    <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/95 px-4 py-2 backdrop-blur md:-mx-6 md:px-6">
      <PersonSwitcher current={subjectId} allowAll />
      {!personal && (
        <>
          <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5" role="tablist" aria-label="Period">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                role="tab"
                aria-selected={period === p.key}
                onClick={() => set("period", p.key === "today" ? null : p.key)}
                className={cn("rounded-md px-2.5 py-1 text-xs font-medium", period === p.key ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50")}
              >
                {p.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-600" title="Official required deliverables only. Untick to include all tasks, including self-created ones.">
            <input type="checkbox" checked={required} onChange={(e) => set("required", e.target.checked ? null : "0")} />
            Required deliverables only
          </label>
        </>
      )}
    </div>
  );
}

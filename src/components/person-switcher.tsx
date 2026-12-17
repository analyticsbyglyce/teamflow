"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { shortName } from "@/lib/utils";
import { useApp } from "./app-context";
import { Avatar } from "./ui";

/** Lets management open any visible supervisor's board or dashboard. */
export function PersonSwitcher({ current, allowAll = false }: { current: string | null; allowAll?: boolean }) {
  const { me, supervisors, people } = useApp();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const person = people.find((p) => p.id === current);
  return (
    <div className="flex items-center gap-2">
      {person && <Avatar name={person.full_name} color={person.avatar_color} size={28} />}
      <select
        aria-label="Choose person"
        className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium"
        value={current ?? ""}
        onChange={(e) => {
          const next = new URLSearchParams(params.toString());
          if (e.target.value && e.target.value !== (allowAll ? "" : me.id)) next.set("user", e.target.value);
          else next.delete("user");
          router.push(`${path}?${next.toString()}`);
        }}
      >
        {allowAll ? <option value="">Whole team</option> : <option value={me.id}>My own tasks</option>}
        {supervisors.map((s) => (
          <option key={s.id} value={s.id}>{shortName(s.full_name)}</option>
        ))}
      </select>
    </div>
  );
}

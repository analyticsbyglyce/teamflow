"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { getBrowserClient } from "@/lib/supabase/client";
import { fmtTime, TIMEZONES, tzLabel } from "@/lib/dates";
import { useApp } from "../app-context";
import { Button, Card, Field, inputCls } from "../ui";
import { useToast } from "../toast";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function zoneOptions(current: string | null) {
  const list = [...TIMEZONES];
  if (current && !list.some((z) => z.value === current)) list.unshift({ value: current, label: current });
  return list;
}

export function SettingsForm() {
  const { me, org } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [myTz, setMyTz] = useState(me.timezone ?? "");
  const [orgTz, setOrgTz] = useState(org.timezone);
  const [days, setDays] = useState<number[]>(org.working_days);
  const [saving, setSaving] = useState(false);
  const now = new Date().toISOString();

  async function saveMine() {
    setSaving(true);
    const { error } = await getBrowserClient().rpc("set_my_timezone", { p_timezone: myTz || null });
    setSaving(false);
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: "Your time zone was saved" });
    router.refresh();
  }

  async function saveOrg() {
    setSaving(true);
    const { error } = await getBrowserClient().rpc("update_org_settings", { p_timezone: orgTz, p_working_days: days });
    setSaving(false);
    if (error) return toast({ kind: "error", message: error.message });
    toast({ kind: "success", message: "Team settings saved. Open tasks keep their deadline times in the new time zone." });
    router.refresh();
  }

  return (
    <div className="max-w-2xl space-y-5">
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-sm font-semibold">My time zone</h2>
          <p className="mt-1 text-sm text-slate-600">
            Deadlines always follow team time ({tzLabel(org.timezone)}). If you live somewhere else, choose your time zone
            and every deadline also shows your local time.
          </p>
        </div>
        <Field label="Show my local time in">
          <select className={inputCls} value={myTz} onChange={(e) => setMyTz(e.target.value)}>
            <option value="">Same as team time ({tzLabel(org.timezone)})</option>
            {zoneOptions(me.timezone).map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
          </select>
        </Field>
        {myTz && myTz !== org.timezone && (
          <p className="text-xs text-slate-500">
            Right now: {fmtTime(now, "EEE h:mm a", org.timezone)} {tzLabel(org.timezone)} = {fmtTime(now, "EEE h:mm a", myTz)} {tzLabel(myTz)}
          </p>
        )}
        <Button variant="primary" onClick={saveMine} disabled={saving}>Save</Button>
      </Card>

      {me.role === "admin" && (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="text-sm font-semibold">Team working hours</h2>
            <p className="mt-1 text-sm text-slate-600">
              The team time zone decides when &quot;today&quot; starts, when tasks become overdue, and when recurring
              deliverables are created. Everyone&apos;s deadlines follow it, wherever they live.
            </p>
          </div>
          <Field label="Team time zone">
            <select className={inputCls} value={orgTz} onChange={(e) => setOrgTz(e.target.value)}>
              {zoneOptions(org.timezone).map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
            </select>
          </Field>
          <Field label="Working days (used by 'Every working day')">
            <div className="flex gap-1">
              {DAYS.map((d, i) => {
                const n = i + 1;
                const on = days.includes(n);
                return (
                  <button type="button" key={d} aria-pressed={on}
                    onClick={() => setDays(on ? days.filter((x) => x !== n) : [...days, n].sort())}
                    className={`h-8 w-11 rounded-md border text-xs ${on ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}>
                    {d}
                  </button>
                );
              })}
            </div>
          </Field>
          {orgTz !== org.timezone && (
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
              Open tasks from yesterday onward keep their clock time and move to {tzLabel(orgTz)}. For example, a 10:00 AM
              deadline stays 10:00 AM, now in {tzLabel(orgTz)}. Completed and older tasks are not changed.
            </p>
          )}
          <Button variant="primary" onClick={saveOrg} disabled={saving || days.length === 0}>Save team settings</Button>
        </Card>
      )}
    </div>
  );
}

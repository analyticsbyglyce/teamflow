import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { actAs, actAsAdminDb, connect, generate, insertTemplate, occurrences, ORG, USERS } from "./helpers";

let c: Client;
beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
});
afterEach(async () => {
  await c.query("rollback");
});

const q1 = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows[0];
const today = async () => (await q1("select to_char(org_today($1),'YYYY-MM-DD') d", [ORG])).d as string;
const shift = async (d: string, n: number) => (await q1("select to_char($1::date + $2::int,'YYYY-MM-DD') d", [d, n])).d as string;

async function edit(id: string, scope: string, overrides: Record<string, unknown> = {}) {
  const v = { title: "Edited title", frequency: "daily", due_time: "15:30", weekdays: null, month_day: null, priority: "urgent", ...overrides };
  return c.query(
    `select (update_recurring_template($1, $2, $3, $4::recurrence_frequency, $5::time, null, $6::smallint[], $7::smallint, $8::task_priority)).*`,
    [id, scope, v.title, v.frequency, v.due_time, v.weekdays, v.month_day, v.priority],
  );
}

describe("editing recurring deliverables", () => {
  it("'today and future' updates unstarted occurrences from today and never touches history", async () => {
    const t = await today();
    const start = await shift(t, -2);
    const id = await insertTemplate(c, { frequency: "daily", startDate: start, title: "Original" });
    await generate(c, start, await shift(t, 3));
    const occ = await occurrences(c, id);
    // yesterday completed, the day before missed, a future one already started
    await c.query("update tasks set status='completed', completed_at=now(), completed_by=assignee_id where id=$1", [occ[1].id]);
    await c.query("update tasks set status='in_progress', first_started_at=now() where id=$1", [occ[4].id]);

    await actAs(c, USERS.manager);
    await edit(id, "today_and_future");
    await actAsAdminDb(c);
    const { rows } = await c.query(
      "select to_char(occurrence_date,'YYYY-MM-DD') d, title, priority, status, to_char(due_at at time zone 'America/New_York','HH24:MI') hm from tasks where template_id=$1 and archived_at is null order by occurrence_date", [id]);
    const byDay = Object.fromEntries(rows.map((r) => [r.d, r]));
    expect(byDay[start]).toMatchObject({ title: "Original", hm: "10:00" }); // past missed: unchanged
    expect(byDay[occ[1].d]).toMatchObject({ title: "Original", status: "completed" }); // completed: unchanged
    expect(byDay[t]).toMatchObject({ title: "Edited title", priority: "urgent", hm: "15:30" }); // today: changed
    expect(byDay[occ[4].d]).toMatchObject({ title: "Original", status: "in_progress" }); // started: unchanged
    expect(byDay[occ[5].d]).toMatchObject({ title: "Edited title", hm: "15:30" }); // future: changed
  });

  it("'future only' leaves today's task as it was", async () => {
    const t = await today();
    const id = await insertTemplate(c, { frequency: "daily", startDate: t, title: "Original" });
    await generate(c, t, await shift(t, 2));
    await actAs(c, USERS.manager);
    await edit(id, "future");
    await actAsAdminDb(c);
    const { rows } = await c.query("select title from tasks where template_id=$1 order by occurrence_date", [id]);
    expect(rows.slice(0, 3).map((r) => r.title)).toEqual(["Original", "Edited title", "Edited title"]);
    expect(rows.slice(1).every((r) => r.title === "Edited title")).toBe(true);
  });

  it("changing the schedule hides dates that no longer match and creates new ones without duplicates", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: await today() });
    const t = await today();
    await generate(c, t, await shift(t, 7));
    await actAs(c, USERS.manager);
    await edit(id, "today_and_future", { frequency: "weekly", weekdays: [1, 3] });
    await actAsAdminDb(c);
    const { rows } = await c.query(
      "select extract(isodow from occurrence_date)::int dow from tasks where template_id=$1 and archived_at is null", [id]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.dow === 1 || r.dow === 3)).toBe(true);
    const dup = await q1("select count(*)::int n, count(distinct occurrence_date)::int d from tasks where template_id=$1", [id]);
    expect(dup.n).toBe(dup.d);
  });

  it("supervisors cannot edit management-assigned deliverables", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-01" });
    await actAs(c, USERS.supA);
    await expect(edit(id, "future")).rejects.toThrow(/management/i);
  });
});

describe("rescheduling one task", () => {
  it("management can move a single occurrence; supervisors cannot move assigned work", async () => {
    const t = await today();
    const id = await insertTemplate(c, { frequency: "daily", startDate: t });
    await generate(c, t, t);
    const [o] = await occurrences(c, id);
    await actAs(c, USERS.supA);
    await c.query("savepoint s");
    await expect(c.query("select reschedule_task($1, $2::date, '18:00')", [o.id, t])).rejects.toThrow(/management/i);
    await c.query("rollback to savepoint s");
    await actAs(c, USERS.manager);
    await c.query("select reschedule_task($1, $2::date, '18:00')", [o.id, t]);
    const r = await q1("select to_char(due_at at time zone 'America/New_York','HH24:MI') hm from tasks where id=$1", [o.id]);
    expect(r.hm).toBe("18:00");
  });
});

describe("team time zone", () => {
  it("only admins can change it, and open tasks keep their clock time in the new zone", async () => {
    const t = await today();
    const id = await insertTemplate(c, { frequency: "daily", startDate: t, dueTime: "10:00" });
    await generate(c, t, await shift(t, 1));
    const [first] = await occurrences(c, id);
    await c.query("update tasks set status='completed', completed_at=now(), completed_by=assignee_id where id=$1", [first.id]);
    const before = await q1("select due_at from tasks where id=$1", [first.id]);

    await actAs(c, USERS.manager);
    await c.query("savepoint s");
    await expect(c.query("select update_org_settings('Asia/Manila', '{1,2,3,4,5}')")).rejects.toThrow(/administrators/i);
    await c.query("rollback to savepoint s");

    await actAs(c, USERS.admin);
    await c.query("select update_org_settings('America/Chicago', '{1,2,3,4,5}')");
    await actAsAdminDb(c);
    const open = await q1(
      "select to_char(due_at at time zone 'America/Chicago','HH24:MI') hm from tasks where template_id=$1 and status <> 'completed' order by occurrence_date limit 1", [id]);
    expect(open.hm).toBe("10:00");
    const after = await q1("select due_at from tasks where id=$1", [first.id]);
    expect(after.due_at.getTime()).toBe(before.due_at.getTime()); // completed history untouched
  });

  it("people can set their own display time zone, but not someone else's", async () => {
    await actAs(c, USERS.supA);
    const r = await q1("select (set_my_timezone('Asia/Manila')).timezone tz");
    expect(r.tz).toBe("Asia/Manila");
    await expect(c.query("select set_user_timezone($1, 'UTC')", [USERS.supB])).rejects.toThrow(/administrators/i);
  });
});

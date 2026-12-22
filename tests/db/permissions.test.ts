import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { actAs, actAsAdminDb, connect, ORG, USERS } from "./helpers";
import { completionRate, sumCounts, toCounts } from "@/lib/kpi";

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

/** One-off task due `minutesFromNow` minutes from now, inserted as the DB owner. */
async function oneOff(assignee: string, minutesFromNow: number, source = "management"): Promise<string> {
  const { rows } = await c.query(
    `insert into tasks (org_id, title, assignee_id, created_by, source, is_required, due_date, due_at)
     values ($1, 'Perm test', $2, $3, $4, true,
       ((now() + make_interval(mins => $5)) at time zone 'America/New_York')::date,
       now() + make_interval(mins => $5)) returning id`,
    [ORG, assignee, source === "self" ? assignee : USERS.manager, source, minutesFromNow],
  );
  return rows[0].id;
}

describe("row level security", () => {
  it("a supervisor only sees their own tasks", async () => {
    await actAs(c, USERS.supA);
    const { rows } = await c.query("select distinct assignee_id from tasks");
    expect(rows.map((r) => r.assignee_id)).toEqual([USERS.supA]);
  });

  it("a supervisor cannot read another supervisor's task by id", async () => {
    const other = await oneOff(USERS.supB, 60);
    await actAs(c, USERS.supA);
    const { rows } = await c.query("select * from tasks where id = $1", [other]);
    expect(rows).toHaveLength(0);
    await expect(c.query("select set_task_status($1, 'completed')", [other])).rejects.toThrow(/not found/i);
  });

  it("management can see all supervisors in their team", async () => {
    for (const who of [USERS.manager, USERS.admin]) {
      await actAs(c, who);
      const { rows } = await c.query("select count(distinct assignee_id)::int n from tasks");
      expect(rows[0].n).toBe(4);
    }
  });

  it("clients cannot write tasks directly or forge timestamps", async () => {
    const id = await oneOff(USERS.supA, 60);
    await actAs(c, USERS.supA);
    await c.query("savepoint s");
    await expect(
      c.query("update tasks set completed_at = now() - interval '1 day', status='completed' where id = $1", [id]),
    ).rejects.toThrow(/permission denied/i);
    await c.query("rollback to savepoint s");
    await expect(
      c.query("insert into task_status_history (task_id, to_status) values ($1, 'completed')", [id]),
    ).rejects.toThrow(/permission denied/i);
  });

  it("anonymous users see nothing", async () => {
    await c.query("set local role anon");
    await expect(c.query("select * from tasks")).rejects.toThrow(/permission denied/i);
  });

  it("supervisors cannot assign tasks to others or mark them required", async () => {
    await actAs(c, USERS.supA);
    await c.query("savepoint s");
    await expect(
      c.query("select create_task('x', array[$1]::uuid[], current_date)", [USERS.supB]),
    ).rejects.toThrow(/not allowed/i);
    await c.query("rollback to savepoint s");
    const { rows } = await c.query("select * from create_task('mine', null, current_date, '12:00', 'high', null, null, true)");
    expect(rows[0].source).toBe("self");
    expect(rows[0].is_required).toBe(false);
  });

  it("management bulk-assigns one independent task per supervisor", async () => {
    await actAs(c, USERS.manager);
    const { rows } = await c.query(
      "select * from create_task('Bulk', array[$1,$2]::uuid[], current_date, '15:00', 'high', null, null, true)",
      [USERS.supA, USERS.supB],
    );
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
    expect(rows.every((r) => r.source === "management" && r.is_required)).toBe(true);
  });

  it("supervisors cannot edit management-assigned task details", async () => {
    const id = await oneOff(USERS.supA, 60);
    await actAs(c, USERS.supA);
    await expect(
      c.query("select update_task_details($1, 'renamed', null, 'low', null)", [id]),
    ).rejects.toThrow(/management/i);
  });
});

describe("status transitions", () => {
  it("records start, completion, completing user and history server-side", async () => {
    const id = await oneOff(USERS.supA, 120);
    await actAs(c, USERS.supA);
    await c.query("select set_task_status($1, 'in_progress')", [id]);
    await c.query("select set_task_status($1, 'completed')", [id]);
    const { rows } = await c.query("select * from tasks where id=$1", [id]);
    expect(rows[0].first_started_at).not.toBeNull();
    expect(rows[0].completed_at).not.toBeNull();
    expect(rows[0].completed_by).toBe(USERS.supA);
    const { rows: h } = await c.query("select from_status, to_status from task_status_history where task_id=$1 order by id", [id]);
    expect(h).toEqual([
      { from_status: "not_started", to_status: "in_progress" },
      { from_status: "in_progress", to_status: "completed" },
    ]);
  });

  it("allows completing directly from Not Started", async () => {
    const id = await oneOff(USERS.supA, 120);
    await actAs(c, USERS.supA);
    const { rows } = await c.query("select (set_task_status($1, 'completed')).*", [id]);
    expect(rows[0].status).toBe("completed");
    expect(rows[0].first_started_at).toBeNull();
  });

  it("requires a blocker reason", async () => {
    const id = await oneOff(USERS.supA, 120);
    await actAs(c, USERS.supA);
    await c.query("savepoint s");
    await expect(c.query("select set_task_status($1, 'blocked', '  ')", [id])).rejects.toThrow(/blocker reason/i);
    await c.query("rollback to savepoint s");
    const { rows } = await c.query("select (set_task_status($1, 'blocked', 'Waiting on HR')).*", [id]);
    expect(rows[0].blocker_reason).toBe("Waiting on HR");
  });

  it("completing after the deadline is recorded as late", async () => {
    const id = await oneOff(USERS.supA, -30);
    await actAs(c, USERS.supA);
    await c.query("select set_task_status($1, 'completed')", [id]);
    const { rows } = await c.query(
      "select completed_late, completed_on_time from task_metrics(current_date - 2, current_date + 2, false, $1)",
      [USERS.supA],
    );
    const { rows: t } = await c.query("select completed_at > due_at as late from tasks where id=$1", [id]);
    expect(t[0].late).toBe(true);
    expect(Number(rows[0].completed_late)).toBeGreaterThan(0);
  });

  it("reopening keeps prior completion in history and needs a reason from management", async () => {
    const id = await oneOff(USERS.supA, 60);
    await actAs(c, USERS.supA);
    await c.query("select set_task_status($1, 'completed')", [id]);
    await actAs(c, USERS.manager);
    await c.query("savepoint s");
    await expect(c.query("select set_task_status($1, 'in_progress')", [id])).rejects.toThrow(/reason/i);
    await c.query("rollback to savepoint s");
    await c.query("select set_task_status($1, 'in_progress', 'Report missing a section')", [id]);
    const { rows } = await c.query("select status, reopen_reason, completed_at from tasks where id=$1", [id]);
    expect(rows[0]).toMatchObject({ status: "in_progress", reopen_reason: "Report missing a section", completed_at: null });
    const { rows: h } = await c.query("select to_status from task_status_history where task_id=$1 order by id", [id]);
    expect(h.map((r) => r.to_status)).toEqual(["completed", "in_progress"]);
  });

  it("supervisors cannot reopen old completions", async () => {
    const id = await oneOff(USERS.supA, 60);
    await c.query("update tasks set status='completed', completed_at = now() - interval '2 hours', completed_by=assignee_id where id=$1", [id]);
    await actAs(c, USERS.supA);
    await expect(c.query("select set_task_status($1, 'not_started')", [id])).rejects.toThrow(/only management/i);
  });
});

describe("analytics integrity", () => {
  it("metrics match the underlying task rows", async () => {
    await actAsAdminDb(c);
    const { rows: m } = await c.query(
      "select sum(expected)::int e, sum(completed)::int c from task_metrics(current_date - 30, current_date)");
    const { rows: raw } = await c.query(
      `select count(*)::int e, count(*) filter (where status='completed')::int c from tasks
       where due_date between current_date - 30 and current_date and excused_at is null and archived_at is null`);
    expect(m[0]).toEqual(raw[0]);
  });

  it("group completion rate is weighted by task totals, not averaged", async () => {
    await actAs(c, USERS.manager);
    const { rows } = await c.query("select * from task_metrics(current_date - 30, current_date - 1)");
    const group = sumCounts(rows.map(toCounts));
    const weighted = completionRate(group)!;
    const totalC = rows.reduce((a, r) => a + Number(r.completed), 0);
    const totalE = rows.reduce((a, r) => a + Number(r.expected), 0);
    expect(weighted).toBeCloseTo((totalC / totalE) * 100, 10);
  });

  it("excused tasks are excluded from expected deliverables", async () => {
    const id = await oneOff(USERS.supA, -60);
    const q = "select expected::int from task_metrics(current_date - 2, current_date + 2, true, $1)";
    await actAs(c, USERS.manager);
    const before = (await c.query(q, [USERS.supA])).rows[0].expected;
    await c.query("select excuse_task($1, 'Approved leave')", [id]);
    const after = (await c.query(q, [USERS.supA])).rows[0].expected;
    expect(after).toBe(before - 1);
  });

  it("supervisors only get their own metrics", async () => {
    await actAs(c, USERS.supA);
    const { rows } = await c.query("select assignee_id from task_metrics(current_date - 30, current_date)");
    expect(rows.map((r) => r.assignee_id)).toEqual([USERS.supA]);
  });
});

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { actAs, actAsAdminDb, connect, DB_URL, generate, insertTemplate, occurrences, ORG, USERS } from "./helpers";

let c: Client;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
// every test runs in a transaction that is rolled back, so the seed stays intact
beforeEach(async () => {
  await c.query("begin");
});
afterEach(async () => {
  await c.query("rollback");
});

async function today(): Promise<string> {
  const { rows } = await c.query("select to_char(org_today($1), 'YYYY-MM-DD') as d", [ORG]);
  return rows[0].d;
}
async function shift(d: string, days: number): Promise<string> {
  const { rows } = await c.query("select to_char($1::date + $2::int, 'YYYY-MM-DD') as d", [d, days]);
  return rows[0].d;
}

describe("recurrence rules", () => {
  it("excludes weekends for 'every working day' (Mon 2027-03-01 .. Sun 2027-03-14)", async () => {
    const id = await insertTemplate(c, { frequency: "working_days", startDate: "2027-03-01" });
    await generate(c, "2027-03-01", "2027-03-14");
    const days = (await occurrences(c, id)).map((o) => o.d);
    expect(days).toEqual([
      "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05",
      "2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11", "2027-03-12",
    ]);
  });

  it("supports weekly rules on selected weekdays", async () => {
    const id = await insertTemplate(c, { frequency: "weekly", weekdays: [1, 3], startDate: "2027-03-01" });
    await generate(c, "2027-03-01", "2027-03-14");
    expect((await occurrences(c, id)).map((o) => o.d)).toEqual([
      "2027-03-01", "2027-03-03", "2027-03-08", "2027-03-10",
    ]);
  });

  it("moves day 31 to the last day of short months and handles leap years", async () => {
    const id = await insertTemplate(c, { frequency: "monthly", monthDay: 31, startDate: "2027-12-01" });
    await generate(c, "2027-12-01", "2028-04-30");
    expect((await occurrences(c, id)).map((o) => o.d)).toEqual([
      "2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30",
    ]);
    const id2 = await insertTemplate(c, { frequency: "monthly", monthDay: 30, startDate: "2027-02-01" });
    await generate(c, "2027-02-01", "2027-03-31");
    expect((await occurrences(c, id2)).map((o) => o.d)).toEqual(["2027-02-28", "2027-03-30"]);
  });

  it("respects start and end dates", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-03", endDate: "2027-03-05" });
    await generate(c, "2027-03-01", "2027-03-10");
    expect((await occurrences(c, id)).map((o) => o.d)).toEqual(["2027-03-03", "2027-03-04", "2027-03-05"]);
  });

  it("stores due_at in UTC from the org time zone, including daylight saving (US Eastern)", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-12", dueTime: "10:00" });
    await generate(c, "2027-03-12", "2027-03-15"); // DST starts Sun 2027-03-14
    const occ = await occurrences(c, id);
    expect(occ[0].due_at.toISOString()).toBe("2027-03-12T15:00:00.000Z"); // EST, UTC-5
    expect(occ[3].due_at.toISOString()).toBe("2027-03-15T14:00:00.000Z"); // EDT, UTC-4
  });
});

describe("idempotent generation", () => {
  it("running the job twice creates no duplicates", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-01" });
    await generate(c, "2027-03-01", "2027-03-07");
    expect(await occurrences(c, id)).toHaveLength(7);
    const second = await generate(c, "2027-03-01", "2027-03-07");
    expect(second).toBe(0); // nothing new for any template in the org
    expect(await occurrences(c, id)).toHaveLength(7);
  });

  it("recovers days missed while the job was down", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-01" });
    await generate(c, "2027-03-01", "2027-03-02");
    // job "down" for 3 days, then a run with a lookback window fills the gap
    expect(await occurrences(c, id)).toHaveLength(2);
    await generate(c, "2027-03-01", "2027-03-06");
    expect((await occurrences(c, id)).map((o) => o.d)).toEqual([
      "2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-06",
    ]);
  });

  it("never modifies existing (completed) occurrences", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-01" });
    await generate(c, "2027-03-01", "2027-03-02");
    const [first] = await occurrences(c, id);
    await c.query("update tasks set status='completed', completed_at=now(), completed_by=assignee_id where id=$1", [first.id]);
    await generate(c, "2027-03-01", "2027-03-05");
    const after = await occurrences(c, id);
    expect(after[0].status).toBe("completed");
    expect(after).toHaveLength(5);
  });
});

describe("daily loop", () => {
  it("today completed, tomorrow appears as not started, yesterday's record kept, missed stays overdue", async () => {
    const t = await today();
    const y = await shift(t, -1);
    const tm = await shift(t, 1);
    const id = await insertTemplate(c, { frequency: "daily", startDate: y, dueTime: "00:01" });
    await generate(c, y, t);
    let occ = await occurrences(c, id);
    expect(occ.map((o) => o.d)).toEqual([y, t]);

    // supervisor misses yesterday and completes today's task
    await actAs(c, USERS.supA);
    await c.query("select set_task_status($1, 'completed')", [occ[1].id]);
    await actAsAdminDb(c);

    // the scheduled job runs again: tomorrow is created independently
    await generate(c, y, tm);
    occ = await occurrences(c, id);
    expect(occ.map((o) => [o.d, o.status])).toEqual([
      [y, "not_started"],
      [t, "completed"],
      [tm, "not_started"],
    ]);
    // yesterday's missed task is still visible and overdue
    expect(occ[0].due_at.getTime()).toBeLessThan(Date.now());
    expect(occ[1].completed_at).not.toBeNull();
  });
});

describe("concurrency", () => {
  it("concurrent jobs create no duplicates", async () => {
    // needs committed data and separate connections, so it does its own cleanup
    await c.query("rollback");
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-05-01" });
    try {
      const clients = await Promise.all([connect(), connect(), connect(), connect()]);
      await Promise.all(clients.map((x) => generate(x, "2027-05-01", "2027-05-31")));
      await Promise.all(clients.map((x) => x.end()));
      const { rows } = await c.query(
        "select count(*)::int n, count(distinct occurrence_date)::int d from tasks where template_id=$1", [id]);
      expect(rows[0]).toEqual({ n: 31, d: 31 });
      expect(await occurrences(c, id)).toHaveLength(31);
    } finally {
      await c.query("delete from tasks where template_id = $1", [id]);
      await c.query("delete from recurring_task_templates where id = $1", [id]);
      await c.query("begin"); // afterEach rolls back
    }
  });
});

describe("template lifecycle", () => {
  it("pausing hides future unstarted occurrences, and keeps history", async () => {
    const t = await today();
    const start = await shift(t, -3);
    const id = await insertTemplate(c, { frequency: "daily", startDate: start });
    await generate(c, start, await shift(t, 3));
    const occ = await occurrences(c, id);
    await c.query("update tasks set status='completed', completed_at=now(), completed_by=assignee_id where id=$1", [occ[0].id]);

    await actAs(c, USERS.manager);
    await c.query("select set_template_state($1, 'paused', 'Testing')", [id]);
    await actAsAdminDb(c);
    const { rows: visible } = await c.query(
      "select to_char(occurrence_date,'YYYY-MM-DD') d from tasks where template_id=$1 and archived_at is null order by 1", [id]);
    expect(visible.map((r) => r.d)).toEqual(occ.slice(0, 4).map((o) => o.d)); // past + today stay
    const { rows: comp } = await c.query("select status from tasks where id=$1", [occ[0].id]);
    expect(comp[0].status).toBe("completed");

    await actAs(c, USERS.manager);
    await c.query("select set_template_state($1, 'active')", [id]);
    await actAsAdminDb(c);
    const { rows: after } = await c.query(
      "select count(*)::int n, count(distinct occurrence_date)::int d from tasks where template_id=$1 and archived_at is null", [id]);
    expect(after[0].n).toBe(after[0].d); // no duplicates after resume
    expect(after[0].n).toBeGreaterThanOrEqual(occ.length); // future occurrences restored (up to the horizon)
  });

  it("resuming does not backfill days skipped while paused", async () => {
    const t = await today();
    const start = await shift(t, -4);
    const id = await insertTemplate(c, { frequency: "daily", startDate: start });
    await generate(c, start, await shift(t, -3)); // two days generated, then paused
    await actAs(c, USERS.manager);
    await c.query("select set_template_state($1, 'paused', 'Leave')", [id]);
    await c.query("select set_template_state($1, 'active')", [id]);
    await actAsAdminDb(c);
    await generate(c, start, t); // the scheduled job's lookback window
    const days = (await occurrences(c, id)).map((o) => o.d);
    expect(days).not.toContain(await shift(t, -2));
    expect(days).not.toContain(await shift(t, -1));
    expect(days).toContain(t);
  });

  it("supervisors cannot pause management-assigned deliverables", async () => {
    const id = await insertTemplate(c, { frequency: "daily", startDate: "2027-03-01" });
    await actAs(c, USERS.supA);
    await expect(c.query("select set_template_state($1, 'paused')", [id])).rejects.toThrow(/management/i);
  });
});

it("uses the local test database", () => {
  expect(DB_URL).toContain("127.0.0.1");
});

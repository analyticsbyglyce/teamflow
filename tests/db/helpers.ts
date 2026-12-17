import { Client, type ClientBase } from "pg";

export const DB_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export const ORG = "00000000-0000-4000-a000-000000000001";
export const USERS = {
  admin: "10000000-0000-4000-a000-000000000001",
  manager: "10000000-0000-4000-a000-000000000002",
  supA: "10000000-0000-4000-a000-000000000003",
  supB: "10000000-0000-4000-a000-000000000004",
} as const;

export async function connect(): Promise<Client> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  return c;
}

/** Act as a signed-in Supabase user for the rest of the current transaction. */
export async function actAs(c: ClientBase, userId: string) {
  await c.query("reset role");
  await c.query("select set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  await c.query("set local role authenticated");
}

export async function actAsAdminDb(c: ClientBase) {
  await c.query("reset role");
}

/** Insert a recurring template directly (as the database owner) for engine tests. */
export async function insertTemplate(
  c: ClientBase,
  opts: {
    title?: string;
    assignee?: string;
    frequency: "daily" | "working_days" | "weekly" | "monthly";
    weekdays?: number[] | null;
    monthDay?: number | null;
    startDate: string;
    endDate?: string | null;
    dueTime?: string;
  },
): Promise<string> {
  const { rows } = await c.query(
    `insert into recurring_task_templates (org_id, title, assignee_id, created_by, source, frequency,
       weekdays, month_day, due_time, start_date, end_date, active_since, is_required)
     values ($1, $2, $3, $4, 'management', $5, $6, $7, $8, $9, $10, $9, true) returning id`,
    [
      ORG,
      opts.title ?? `Test template ${Math.random().toString(36).slice(2, 8)}`,
      opts.assignee ?? USERS.supA,
      USERS.manager,
      opts.frequency,
      opts.weekdays ?? null,
      opts.monthDay ?? null,
      opts.dueTime ?? "10:00",
      opts.startDate,
      opts.endDate ?? null,
    ],
  );
  return rows[0].id;
}

export async function generate(c: ClientBase, from: string, to: string) {
  const { rows } = await c.query(
    "select public.generate_task_occurrences($1, $2::date, $3::date) as n",
    [ORG, from, to],
  );
  return Number(rows[0].n);
}

export async function occurrences(c: ClientBase, templateId: string) {
  const { rows } = await c.query(
    "select id, to_char(occurrence_date, 'YYYY-MM-DD') as d, status, completed_at, due_at from tasks where template_id = $1 order by occurrence_date",
    [templateId],
  );
  return rows as { id: string; d: string; status: string; completed_at: Date | null; due_at: Date }[];
}

# TeamFlow (MVP)

Internal Kanban and deliverables tracker for a department: supervisors work from a personal board,
recurring deliverables appear automatically every day, and management sees everything live with
KPIs that come straight from the database.

This is the **trimmed 2–3 hour MVP** of the full TeamFlow spec. See `PROGRESS.md` for what is built and
what is deferred.

## Stack

Next.js 16 (App Router, TypeScript strict) · Tailwind CSS 4 · Supabase (Postgres, Auth, RLS, Realtime,
pg_cron) · dnd-kit · Recharts · React Hook Form + Zod · date-fns/tz · Vitest · Playwright (smoke test).

## How it works

- **Data model** (`supabase/migrations/`): `organizations`, `teams`, `profiles`, `task_categories`,
  `recurring_task_templates`, `tasks` (one row per occurrence), `task_status_history`, `task_comments`,
  `scheduled_job_logs`.
- **Security**: every table has Row Level Security. Clients can only `SELECT`; all writes go through
  `SECURITY DEFINER` functions (`set_task_status`, `create_task`, `create_recurring_template`, ...)
  that check permissions and set timestamps server-side. Supervisors cannot forge completion times,
  edit management-assigned work, or see other supervisors' tasks. Realtime events respect RLS.
- **Recurring engine**: `generate_task_occurrences()` creates one task per template per day inside a
  look-back/horizon window (default 14 days back, 7 ahead). A unique constraint on
  `(template_id, occurrence_date)` plus `ON CONFLICT DO NOTHING` makes it idempotent and safe under
  concurrent runs; existing tasks are never modified, so completed history is never reset. pg_cron
  runs it every 15 minutes; the look-back window recovers missed runs. Management also has a **Sync**
  button.
- **Time zones**: timestamps are stored in UTC. The **team time zone** (Settings, admin only; default
  US Eastern, Mon–Fri) decides "today", deadlines, overdue status and when recurring tasks are created.
  Each person can also set their **own** time zone (Settings, or the admin on User Management); they
  then see every deadline in team time plus "Your time: …" in their local zone. Changing the team time
  zone keeps the clock time of open tasks (10:00 AM stays 10:00 AM in the new zone) and never rewrites
  completed or older tasks.
- **Editing recurring deliverables**: choose *Today's and future tasks* or *Future tasks only*.
  Only not-started occurrences are updated; started, blocked, completed and past ones are never
  changed. To change a single day, open that task and edit its deadline.

## Local development

Requirements: Node 20+, Docker (for the local Supabase stack).

```bash
npm install
npm run db:start          # starts local Supabase (db, auth, rest, realtime)
npm run db:reset          # applies migrations + loads demo seed data
cp .env.example .env.local
# set NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY from `npx supabase status`
# optional: NEXT_PUBLIC_SHOW_DEMO_LOGINS=true to show demo-account shortcuts on the login page
npm run dev               # http://localhost:3000
```

Demo usernames (development seed only, password `teamflow-demo`):

| Role | Email |
|---|---|
| Administrator | admin |
| Senior Manager | manager |
| Supervisors A–D | supervisor.a … supervisor.d |

The seed creates 11 recurring deliverables per supervisor and ~60 days of history with on-time, late,
overdue, blocked, in-progress, and excused (approved leave / cancelled) outcomes.

## Tests

```bash
npm test             # 32 database tests (needs the local Supabase stack running)
npm run typecheck
npm run lint
npm run build
npm run test:e2e     # browser smoke test against a running app (needs Chrome; set CHROME_PATH)
```

The database tests cover recurrence rules (working days, weekly, monthly on 31st → short months/leap
years, start/end dates, time zone), idempotency, concurrent runs, missed-job recovery, the daily loop
(today completed, tomorrow generated, yesterday missed stays overdue), pause/resume without backfill,
RLS isolation, management visibility, forged-timestamp prevention, status transition rules (blocker
reason, reopen with reason, history preserved, late completion), excused tasks, and weighted group KPIs.

## Deployment

1. **Create a Supabase project** (free tier is fine).
2. **Create the tables**: open *SQL Editor*, paste `supabase/setup/1-schema.sql`, Run.
   (Or with the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.)
   This also schedules the pg_cron job and turns on Realtime for tasks. If pg_cron was not enabled,
   enable it under *Database → Extensions* and schedule `select public.generate_task_occurrences();`
   every 15 minutes in *Integrations → Cron*.
3. **Create the first administrator**: in *Authentication → Users → Add user*, create
   `admin@teamflow.local` with a strong password and tick *Auto Confirm User*. Then run
   `supabase/setup/2-organization-and-users.sql` in the SQL Editor. Do **not** load `seed.sql` in production.
4. **Deploy the app** (e.g. Vercel, import the GitHub repo) with these environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the anon / publishable key
   - `SUPABASE_SERVICE_ROLE_KEY` = the service_role / secret key (server-only; used only by User Management)
5. In Supabase *Authentication → URL Configuration*, set the Site URL to your deployed address.
6. Sign in with username `admin`, open **User Management**, and add everyone else.

### Upgrading an existing database

If your database was created before 2026-12-22, run `supabase/setup/upgrade-2026-12-22.sql` once in the
SQL Editor, then set the team time zone in **Settings**.

### Logins and user management

People sign in with a **username and password**; no real email is needed. Usernames are stored in
Supabase Auth as `username@teamflow.local` (change with `NEXT_PUBLIC_LOGIN_DOMAIN` before creating users).
Administrators create users, set temporary passwords, reset passwords, change roles, and
deactivate/reactivate accounts in **User Management**. Deactivated users cannot sign in, their history
is kept, and no new occurrences are generated for them. Everyone can change their own password from the
profile menu. These actions run as server actions that re-check the caller is an active administrator
before using the service-role key, which never reaches the browser.

## Supervisor quick start

1. Sign in. **My Dashboard** shows today's progress; press **Start my day** to open your board.
2. Your scheduled deliverables are already on the board. Click the circle on a card to complete it in
   one click, or drag cards between columns. On a phone, use the status dropdown on each card.
3. Moving a card to **Blocked** asks for a short reason, which management sees immediately.
4. Click a card to see details, add comments or links, and view its history.
5. Completed by mistake? Use **Undo** in the confirmation toast (available for 30 minutes).
6. Add your own tasks with **Quick Add** or the **+** on a column; set up your own repeating tasks
   under **My Recurring Tasks**.

## Administrator / manager guide

- **Dashboard**: KPI cards (click to open the underlying tasks), Needs Attention (overdue, blocked,
  due within the hour, high priority, repeatedly missed), live activity, supervisor performance with
  change versus the previous period, and two trend charts. "Required deliverables only" is on by default.
- **Team Board**: the same task records as the supervisor boards, in three layouts: supervisor
  swimlanes, consolidated Kanban, and a management table. It updates live.
- **Quick Add** can assign one task to several supervisors at once (one independent task each).
- **Recurring Deliverables**: create schedules for one or many supervisors; pause, resume, or archive
  them with a reason. Pausing hides future unstarted occurrences and never touches history; resuming
  does not backfill the paused days.
- **Excuse** a deliverable (approved leave / cancellation) from the task drawer: it is excluded from KPIs.
- **Reopen** a completed task by moving it out of Completed; a reason is required and the original
  completion stays in the history.
- **Sync** (header) creates any missing scheduled occurrences immediately. It never duplicates or resets.

## KPI definitions

All counts come from `task_metrics()` (SQL) and are combined in `src/lib/kpi.ts`.

| Metric | Definition |
|---|---|
| Expected | Non-excused, non-archived tasks whose due date (org time zone) is in the period |
| Completion rate | Completed ÷ Expected |
| On-time completion rate | Completed on or before deadline ÷ Completed |
| Deadline compliance | Completed on or before deadline ÷ Expected |
| Overdue | Not completed and deadline has passed (an indicator; overlaps workflow statuses) |
| Completed late | Completed after the deadline |
| Group / team rates | Sum of counts across supervisors, then divide (weighted, never an average of percentages) |

Rates show **N/A** when the denominator is 0, and cards show numerator / denominator.

Business rules: completing directly from Not Started is allowed (no start time recorded); first move to
In Progress records `first_started_at`; completion records `completed_at` and `completed_by`;
blocked requires a reason; supervisors can only reopen their own completion within 30 minutes (undo),
management can reopen any time with a reason.

## Known limitations (deferred from the full spec)

Calendar, notifications and reminders, Reports section with CSV/Excel/PDF exports, end-of-day
snapshots and as-of reporting, holidays/leave calendars and shift schedules, attachments and checklists, audit log UI, an org settings screen,
dark mode, and a full Playwright suite. Working days are configurable per organization in the
database (`organizations.working_days`), not yet in the UI.

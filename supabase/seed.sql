-- DEVELOPMENT / DEMO DATA ONLY. Do not run against production.
-- Creates one org, 6 users (password for all: teamflow-demo), recurring
-- deliverables and ~60 days of realistic history. Deterministic (setseed).

select setseed(0.42);

-- the team works US Eastern hours; three supervisors live in the Philippines
insert into public.organizations (id, name, timezone) values
  ('00000000-0000-4000-a000-000000000001', 'TeamFlow Demo Org', 'America/New_York');

insert into public.teams (id, org_id, name) values
  ('00000000-0000-4000-b000-000000000001', '00000000-0000-4000-a000-000000000001', 'Operations');

-- users: (id, email, name, role, color)
create temp table demo_users (id uuid, email text, full_name text, role public.app_role, color text, bias float);
insert into demo_users values
  ('10000000-0000-4000-a000-000000000001', 'admin@teamflow.local',     'Alex Admin',      'admin',          '#0f172a', 0),
  ('10000000-0000-4000-a000-000000000002', 'manager@teamflow.local',   'Morgan Manager',  'senior_manager', '#4f46e5', 0),
  ('10000000-0000-4000-a000-000000000003', 'supervisor.a@teamflow.local', 'Sam Santos (Supervisor A)', 'supervisor', '#0891b2', -0.05),
  ('10000000-0000-4000-a000-000000000004', 'supervisor.b@teamflow.local', 'Bea Reyes (Supervisor B)',  'supervisor', '#7c3aed', 0.02),
  ('10000000-0000-4000-a000-000000000005', 'supervisor.c@teamflow.local', 'Carlo Cruz (Supervisor C)', 'supervisor', '#db2777', 0.06),
  ('10000000-0000-4000-a000-000000000006', 'supervisor.d@teamflow.local', 'Dana Lim (Supervisor D)',   'supervisor', '#ea580c', 0.14);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token)
select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
  crypt('teamflow-demo', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', full_name),
  now(), now(), '', '', '', ''
from demo_users;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), id, id::text, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  'email', now(), now(), now()
from demo_users;

insert into public.profiles (id, org_id, team_id, full_name, email, role, avatar_color)
select id, '00000000-0000-4000-a000-000000000001',
  case when role = 'admin' then null else '00000000-0000-4000-b000-000000000001'::uuid end,
  full_name, email, role, color
from demo_users;

insert into public.task_categories (org_id, name, color)
select '00000000-0000-4000-a000-000000000001', n, c from (values
  ('Daily Operations', '#2563eb'), ('Reporting', '#7c3aed'), ('Attendance', '#0891b2'),
  ('Staffing', '#0d9488'), ('Quality Assurance', '#16a34a'), ('Coaching', '#d97706'),
  ('Compliance', '#dc2626'), ('Administrative', '#64748b'), ('Escalations', '#e11d48'),
  ('Projects', '#4338ca'), ('Other', '#94a3b8')) v(n, c);

-- recurring deliverables, assigned by the senior manager to every supervisor
create temp table demo_templates (title text, cat text, freq public.recurrence_frequency,
  weekdays smallint[], month_day smallint, due time, prio public.task_priority, required boolean, source public.task_source);
insert into demo_templates values
  ('Submit Daily Operations Report', 'Reporting',        'working_days', null, null, '10:00', 'high',   true,  'management'),
  ('Validate Attendance',            'Attendance',       'working_days', null, null, '09:00', 'high',   true,  'management'),
  ('Conduct Morning Huddle',         'Daily Operations', 'working_days', null, null, '08:30', 'medium', true,  'management'),
  ('Review Staffing Coverage',       'Staffing',         'working_days', null, null, '11:00', 'medium', true,  'management'),
  ('Submit End-of-Day Summary',      'Reporting',        'working_days', null, null, '18:00', 'medium', true,  'management'),
  ('Complete Coaching Sessions',     'Coaching',         'weekly', '{4}', null, '16:00', 'medium', true,  'management'),
  ('Submit Weekly Performance Report','Reporting',       'weekly', '{5}', null, '15:00', 'high',   true,  'management'),
  ('Review Quality Scores',          'Quality Assurance','weekly', '{3}', null, '14:00', 'medium', true,  'management'),
  ('Submit Monthly Business Review', 'Reporting',        'monthly', null, 5,  '17:00', 'high',   true,  'management'),
  ('Complete Performance Evaluations','Coaching',        'monthly', null, 28, '17:00', 'high',   true,  'management'),
  ('Monitor Outstanding Escalations','Escalations',      'working_days', null, null, '15:00', 'medium', false, 'self');

insert into public.recurring_task_templates (org_id, title, assignee_id, created_by, source, category_id,
  priority, is_required, frequency, weekdays, month_day, due_time, start_date, active_since)
select '00000000-0000-4000-a000-000000000001', t.title, u.id,
  case when t.source = 'self' then u.id else '10000000-0000-4000-a000-000000000002'::uuid end,
  t.source, c.id, t.prio, t.required, t.freq, t.weekdays, t.month_day, t.due,
  public.org_today('00000000-0000-4000-a000-000000000001') - 60,
  public.org_today('00000000-0000-4000-a000-000000000001') - 60
from demo_templates t
cross join demo_users u
join public.task_categories c on c.name = t.cat
where u.role = 'supervisor';

-- generate 60 days of history plus the upcoming week
select public.generate_task_occurrences('00000000-0000-4000-a000-000000000001',
  public.org_today('00000000-0000-4000-a000-000000000001') - 60,
  public.org_today('00000000-0000-4000-a000-000000000001') + 7);

-- one-off self-created tasks
insert into public.tasks (org_id, title, assignee_id, created_by, source, category_id, priority, due_date, due_at)
select '00000000-0000-4000-a000-000000000001', x.title, u.id, u.id, 'self', c.id, x.prio,
  public.org_today('00000000-0000-4000-a000-000000000001') + x.offs,
  public.local_due_at('00000000-0000-4000-a000-000000000001', public.org_today('00000000-0000-4000-a000-000000000001') + x.offs, '16:00')
from demo_users u
cross join (values ('Prepare agent recognition shout-outs', 'low'::public.task_priority, 0, 'Other'),
                   ('Follow up on hardware ticket for team PCs', 'medium'::public.task_priority, 1, 'Administrative'),
                   ('Draft process improvement idea', 'low'::public.task_priority, 3, 'Projects')) x(title, prio, offs, cat)
join public.task_categories c on c.name = x.cat
where u.role = 'supervisor';

-- ---------------------------------------------------------------------------
-- Simulate realistic outcomes for past and current occurrences
-- ---------------------------------------------------------------------------
create temp table sim as
select t.id, t.due_at, t.due_date, t.assignee_id, random() + u.bias as r, random() as r2,
  public.org_today(t.org_id) as today
from public.tasks t join demo_users u on u.id = t.assignee_id
where t.due_date <= public.org_today(t.org_id);

-- completed on time
update public.tasks t set status = 'completed',
  completed_at = s.due_at - make_interval(mins => (5 + s.r2 * 180)::int),
  completed_by = t.assignee_id,
  first_started_at = case when s.r2 < 0.8 then s.due_at - make_interval(mins => (30 + s.r2 * 240)::int) end
from sim s
where s.id = t.id and s.r < 0.72 and s.due_at < now();

-- completed late (incl. anything older than a week that was not otherwise resolved)
update public.tasks t set status = 'completed',
  completed_at = s.due_at + make_interval(mins => (5 + s.r2 * 300)::int),
  completed_by = t.assignee_id,
  first_started_at = s.due_at - make_interval(mins => 20)
from sim s
where s.id = t.id and t.status <> 'completed' and s.due_at < now() - interval '6 hours'
  and ((s.r >= 0.72 and s.r < 0.86) or (s.r >= 0.90 and s.due_date < s.today - 7));

-- excused (approved leave) / cancelled with approval
update public.tasks t set excused_at = s.due_at - interval '1 day',
  excused_reason = case when s.r2 < 0.6 then 'Approved leave' else 'Cancelled with management approval' end,
  excused_by = '10000000-0000-4000-a000-000000000002'
from sim s
where s.id = t.id and t.status <> 'completed' and s.r >= 0.86 and s.r < 0.90;

-- a few recent tasks left in progress / blocked; the rest stay not started (overdue if past due)
update public.tasks t set status = 'in_progress', first_started_at = least(now(), s.due_at) - interval '45 minutes'
from sim s where s.id = t.id and t.status = 'not_started' and t.excused_at is null and s.r2 < 0.35;

update public.tasks t set status = 'blocked', first_started_at = least(now(), s.due_at) - interval '1 hour',
  blocker_reason = (array['Waiting on WFM schedule export','Reporting tool is down','Missing attendance data from HR'])[1 + floor(s.r2 * 3)::int]
from sim s where s.id = t.id and t.status = 'not_started' and t.excused_at is null and s.r2 >= 0.35 and s.r2 < 0.45;

-- status history consistent with the simulated state (feeds the activity feed)
insert into public.task_status_history (task_id, from_status, to_status, changed_by, changed_at)
select id, 'not_started', 'in_progress', assignee_id, first_started_at from public.tasks where first_started_at is not null;
insert into public.task_status_history (task_id, from_status, to_status, changed_by, changed_at)
select id, case when first_started_at is null then 'not_started' else 'in_progress' end::public.task_status,
  'completed', completed_by, completed_at from public.tasks where status = 'completed';
insert into public.task_status_history (task_id, from_status, to_status, note, changed_by, changed_at)
select id, 'in_progress', 'blocked', blocker_reason, assignee_id, first_started_at + interval '10 minutes'
from public.tasks where status = 'blocked';

update public.tasks set updated_at = greatest(created_at, coalesce(completed_at, first_started_at, created_at));

update public.profiles set timezone = 'Asia/Manila'
where email in ('supervisor.a@teamflow.local', 'supervisor.b@teamflow.local', 'supervisor.c@teamflow.local');

drop table sim;
drop table demo_templates;
drop table demo_users;

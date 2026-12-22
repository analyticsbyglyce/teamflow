-- TeamFlow: full database schema. Paste into Supabase > SQL Editor and Run once (new databases only).

-- ===== supabase/migrations/20261217000001_schema.sql =====
-- TeamFlow MVP schema
-- All writes to tasks/templates go through SECURITY DEFINER functions that enforce
-- business rules and set authoritative timestamps. Clients get SELECT via RLS only.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('admin', 'senior_manager', 'supervisor');
create type public.task_status as enum ('not_started', 'in_progress', 'blocked', 'completed');
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.task_source as enum ('self', 'management');
create type public.recurrence_frequency as enum ('daily', 'working_days', 'weekly', 'monthly');
create type public.template_state as enum ('active', 'paused', 'archived');

-- ---------------------------------------------------------------------------
-- Organization structure
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null default 'Asia/Manila',
  -- ISO weekday numbers (1 = Monday ... 7 = Sunday)
  working_days smallint[] not null default '{1,2,3,4,5}',
  generation_lookback_days int not null default 14 check (generation_lookback_days between 0 and 60),
  generation_horizon_days int not null default 7 check (generation_horizon_days between 0 and 60),
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid not null references public.organizations(id),
  team_id uuid references public.teams(id),
  full_name text not null,
  email text not null,
  role public.app_role not null default 'supervisor',
  avatar_color text not null default '#6366f1',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.profiles (org_id, role);
create index on public.profiles (team_id);

create table public.task_categories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  name text not null,
  color text not null default '#64748b',
  unique (org_id, name)
);

-- ---------------------------------------------------------------------------
-- Recurring templates and task occurrences
-- ---------------------------------------------------------------------------
create table public.recurring_task_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  assignee_id uuid not null references public.profiles(id),
  created_by uuid not null references public.profiles(id),
  source public.task_source not null,
  category_id uuid references public.task_categories(id),
  priority public.task_priority not null default 'medium',
  is_required boolean not null default false,
  frequency public.recurrence_frequency not null,
  weekdays smallint[] check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  month_day smallint check (month_day between 1 and 31),
  due_time time not null default '17:00',
  start_date date not null,
  end_date date,
  -- occurrences are never generated before this date (set on create / resume),
  -- so pausing does not get "backfilled" on resume.
  active_since date not null,
  state public.template_state not null default 'active',
  state_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (frequency <> 'weekly' or coalesce(array_length(weekdays, 1), 0) > 0),
  check (frequency <> 'monthly' or month_day is not null)
);
create index on public.recurring_task_templates (org_id, state);
create index on public.recurring_task_templates (assignee_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id),
  template_id uuid references public.recurring_task_templates(id),
  occurrence_date date,
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  assignee_id uuid not null references public.profiles(id),
  created_by uuid not null references public.profiles(id),
  source public.task_source not null,
  category_id uuid references public.task_categories(id),
  priority public.task_priority not null default 'medium',
  is_required boolean not null default false,
  status public.task_status not null default 'not_started',
  -- due_date is the local (org timezone) date that defines the expected cohort
  due_date date not null,
  due_at timestamptz not null,
  blocker_reason text,
  first_started_at timestamptz,
  completed_at timestamptz,
  completed_by uuid references public.profiles(id),
  reopened_at timestamptz,
  reopen_reason text,
  excused_at timestamptz,
  excused_reason text,
  excused_by uuid references public.profiles(id),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- one occurrence per template per date: the core idempotency guarantee
  constraint tasks_template_occurrence_unique unique (template_id, occurrence_date),
  check ((template_id is null) = (occurrence_date is null)),
  check (status <> 'completed' or completed_at is not null),
  check (status <> 'blocked' or blocker_reason is not null)
);
create index tasks_assignee_due_idx on public.tasks (assignee_id, due_date);
create index tasks_org_due_idx on public.tasks (org_id, due_date);
create index tasks_open_idx on public.tasks (org_id, status) where status <> 'completed' and archived_at is null;

create table public.task_status_history (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  from_status public.task_status,
  to_status public.task_status not null,
  note text,
  changed_by uuid references public.profiles(id),
  changed_at timestamptz not null default now()
);
create index on public.task_status_history (task_id, changed_at);
create index on public.task_status_history (changed_at desc);

create table public.task_comments (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index on public.task_comments (task_id, created_at);

create table public.scheduled_job_logs (
  id bigint generated always as identity primary key,
  job_name text not null,
  triggered_by uuid,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  range_from date,
  range_to date,
  created_count int,
  error text
);

-- ===== supabase/migrations/20261217000002_functions_rls.sql =====
-- Access helpers, Row Level Security, business-rule RPCs and the recurrence engine.

-- ---------------------------------------------------------------------------
-- Access helpers (SECURITY DEFINER so policies can read profiles without recursion)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile()
returns public.profiles
language sql stable security definer set search_path = public
as $$
  select p.* from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create or replace function public.app_user_role()
returns public.app_role
language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() and is_active $$;

create or replace function public.app_user_org()
returns uuid
language sql stable security definer set search_path = public
as $$ select org_id from public.profiles where id = auth.uid() and is_active $$;

create or replace function public.is_management()
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce((select role in ('admin','senior_manager') from public.profiles where id = auth.uid() and is_active), false) $$;

-- Can the current user see the given user's tasks / board / analytics?
create or replace function public.can_view_user(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.profiles me
    join public.profiles t on t.id = target and t.org_id = me.org_id
    where me.id = auth.uid() and me.is_active
      and (
        me.id = t.id
        or me.role = 'admin'
        or (me.role = 'senior_manager' and me.team_id is not null and t.team_id = me.team_id)
      )
  )
$$;

-- Can the current user assign work to / manage deliverables of the given user?
create or replace function public.can_manage_user(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.profiles me
    join public.profiles t on t.id = target and t.org_id = me.org_id and t.is_active
    where me.id = auth.uid() and me.is_active
      and (
        me.role = 'admin'
        or (me.role = 'senior_manager' and me.team_id is not null and t.team_id = me.team_id and t.role <> 'admin')
      )
  )
$$;

create or replace function public.org_today(p_org uuid)
returns date
language sql stable security definer set search_path = public
as $$ select (now() at time zone o.timezone)::date from public.organizations o where o.id = p_org $$;

create or replace function public.local_due_at(p_org uuid, p_date date, p_time time)
returns timestamptz
language sql stable security definer set search_path = public
as $$ select (p_date + p_time) at time zone o.timezone from public.organizations o where o.id = p_org $$;

-- ---------------------------------------------------------------------------
-- Row Level Security: read access only. All writes go through RPCs below.
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.teams enable row level security;
alter table public.profiles enable row level security;
alter table public.task_categories enable row level security;
alter table public.recurring_task_templates enable row level security;
alter table public.tasks enable row level security;
alter table public.task_status_history enable row level security;
alter table public.task_comments enable row level security;
alter table public.scheduled_job_logs enable row level security;

revoke insert, update, delete, truncate on
  public.organizations, public.teams, public.profiles, public.task_categories,
  public.recurring_task_templates, public.tasks, public.task_status_history,
  public.task_comments, public.scheduled_job_logs
from anon, authenticated;
revoke all on all tables in schema public from anon;

create policy org_read on public.organizations for select to authenticated
  using (id = public.app_user_org());
create policy teams_read on public.teams for select to authenticated
  using (org_id = public.app_user_org());
create policy profiles_read on public.profiles for select to authenticated
  using (org_id = public.app_user_org());
create policy categories_read on public.task_categories for select to authenticated
  using (org_id = public.app_user_org());
create policy templates_read on public.recurring_task_templates for select to authenticated
  using (public.can_view_user(assignee_id));
create policy tasks_read on public.tasks for select to authenticated
  using (public.can_view_user(assignee_id));
create policy history_read on public.task_status_history for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_user(t.assignee_id)));
create policy comments_read on public.task_comments for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_user(t.assignee_id)));
create policy job_logs_read on public.scheduled_job_logs for select to authenticated
  using (public.is_management());

-- ---------------------------------------------------------------------------
-- Recurrence engine
-- ---------------------------------------------------------------------------
-- Does a template produce an occurrence on day d?
create or replace function public.template_matches(
  p_frequency public.recurrence_frequency,
  p_weekdays smallint[],
  p_month_day smallint,
  p_working_days smallint[],
  d date
) returns boolean
language sql immutable
as $$
  select case p_frequency
    when 'daily' then true
    when 'working_days' then extract(isodow from d)::smallint = any(p_working_days)
    when 'weekly' then extract(isodow from d)::smallint = any(p_weekdays)
    -- month_day 31 falls on the last day of short months (Feb 28/29, Apr 30, ...)
    when 'monthly' then extract(day from d)::int = least(
      p_month_day::int,
      extract(day from (date_trunc('month', d) + interval '1 month - 1 day'))::int)
  end
$$;

-- Idempotent occurrence generation. Safe to run repeatedly and concurrently:
-- the unique (template_id, occurrence_date) constraint + ON CONFLICT DO NOTHING
-- guarantees one task per template per day. Never touches existing rows.
-- p_from/p_to default to the org's lookback/horizon window around "today" in the
-- org timezone, which also recovers days missed while the job was not running.
create or replace function public.generate_task_occurrences(
  p_org uuid default null,
  p_from date default null,
  p_to date default null,
  p_triggered_by uuid default null
) returns int
language plpgsql security definer set search_path = public
as $$
declare
  o record;
  v_from date;
  v_to date;
  v_count int;
  v_total int := 0;
  v_log bigint;
begin
  for o in select * from public.organizations where p_org is null or id = p_org loop
    v_from := coalesce(p_from, public.org_today(o.id) - o.generation_lookback_days);
    v_to := coalesce(p_to, public.org_today(o.id) + o.generation_horizon_days);

    insert into public.scheduled_job_logs (job_name, triggered_by, range_from, range_to)
    values ('generate_task_occurrences', p_triggered_by, v_from, v_to)
    returning id into v_log;

    begin
      with candidates as (
        select t.*, d::date as occ_date
        from public.recurring_task_templates t
        cross join lateral generate_series(
          greatest(v_from, t.start_date, t.active_since),
          least(v_to, coalesce(t.end_date, v_to)),
          interval '1 day') as d
        where t.org_id = o.id and t.state = 'active'
          and public.template_matches(t.frequency, t.weekdays, t.month_day, o.working_days, d::date)
      ), ins as (
        insert into public.tasks (
          org_id, template_id, occurrence_date, title, description, assignee_id, created_by,
          source, category_id, priority, is_required, due_date, due_at)
        select c.org_id, c.id, c.occ_date, c.title, c.description, c.assignee_id, c.created_by,
          c.source, c.category_id, c.priority, c.is_required, c.occ_date,
          (c.occ_date + c.due_time) at time zone o.timezone
        from candidates c
        join public.profiles p on p.id = c.assignee_id and p.is_active
        on conflict on constraint tasks_template_occurrence_unique do nothing
        returning 1
      )
      select count(*) into v_count from ins;

      update public.scheduled_job_logs set finished_at = now(), created_count = v_count where id = v_log;
      v_total := v_total + v_count;
    exception when others then
      update public.scheduled_job_logs set finished_at = now(), error = sqlerrm where id = v_log;
    end;
  end loop;
  return v_total;
end;
$$;
revoke execute on function public.generate_task_occurrences(uuid, date, date, uuid) from public, anon, authenticated;

-- Manual "Refresh / Sync" for management. Never modifies existing tasks.
create or replace function public.sync_occurrences()
returns int
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_management() then
    raise exception 'Only management can run a manual sync' using errcode = '42501';
  end if;
  return public.generate_task_occurrences(public.app_user_org(), null, null, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Task RPCs
-- ---------------------------------------------------------------------------
create or replace function public.set_task_status(
  p_task uuid,
  p_status public.task_status,
  p_note text default null
) returns public.tasks
language plpgsql security definer set search_path = public
as $$
declare
  t public.tasks;
  v_uid uuid := auth.uid();
  v_is_mgr boolean;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_from_status public.task_status;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  v_is_mgr := public.can_manage_user(t.assignee_id);
  if t.assignee_id <> v_uid and not v_is_mgr then
    raise exception 'Not allowed to update this task' using errcode = '42501';
  end if;
  if t.archived_at is not null or t.excused_at is not null then
    raise exception 'Archived or excused tasks cannot change status' using errcode = '22023';
  end if;
  if t.status = p_status then
    return t;
  end if;
  v_from_status := t.status;

  if p_status = 'blocked' and v_note is null then
    raise exception 'A blocker reason is required' using errcode = '22023';
  end if;

  -- Reopening a completed task: management with a reason, or the assignee
  -- undoing within 30 minutes. The prior completion stays in status history.
  if t.status = 'completed' then
    if v_is_mgr then
      if v_note is null then
        raise exception 'A reason is required to reopen a completed task' using errcode = '22023';
      end if;
    elsif t.completed_at < now() - interval '30 minutes' then
      raise exception 'Only management can reopen this task' using errcode = '42501';
    end if;
    t.reopened_at := now();
    t.reopen_reason := coalesce(v_note, 'Undo');
    t.completed_at := null;
    t.completed_by := null;
  end if;

  if p_status = 'in_progress' then
    t.first_started_at := coalesce(t.first_started_at, now());
  elsif p_status = 'completed' then
    t.completed_at := now();
    t.completed_by := v_uid;
  end if;

  t.blocker_reason := case when p_status = 'blocked' then v_note else null end;

  update public.tasks set
    status = p_status,
    blocker_reason = t.blocker_reason,
    first_started_at = t.first_started_at,
    completed_at = t.completed_at,
    completed_by = t.completed_by,
    reopened_at = t.reopened_at,
    reopen_reason = t.reopen_reason,
    updated_at = now()
  where id = p_task
  returning * into t;

  insert into public.task_status_history (task_id, from_status, to_status, note, changed_by)
  values (p_task, v_from_status, p_status, v_note, v_uid);

  return t;
end;
$$;

create or replace function public.create_task(
  p_title text,
  p_assignee_ids uuid[],
  p_due_date date,
  p_due_time time default '17:00',
  p_priority public.task_priority default 'medium',
  p_category_id uuid default null,
  p_description text default null,
  p_is_required boolean default false
) returns setof public.tasks
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles := public.current_profile();
  a uuid;
  v_source public.task_source;
begin
  if me.id is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_assignee_ids is null or cardinality(p_assignee_ids) = 0 then
    p_assignee_ids := array[me.id];
  end if;
  foreach a in array p_assignee_ids loop
    if a <> me.id and not public.can_manage_user(a) then
      raise exception 'Not allowed to assign tasks to this user' using errcode = '42501';
    end if;
  end loop;
  v_source := case when me.role = 'supervisor' then 'self' else 'management' end;

  -- one independent task per assignee so completion is measured individually
  return query
  insert into public.tasks (org_id, title, description, assignee_id, created_by, source,
    category_id, priority, is_required, due_date, due_at)
  select me.org_id, trim(p_title), p_description, x, me.id, v_source,
    p_category_id, p_priority,
    -- only management can classify official required deliverables
    case when v_source = 'management' then p_is_required else false end,
    p_due_date, public.local_due_at(me.org_id, p_due_date, coalesce(p_due_time, '17:00'))
  from unnest(p_assignee_ids) as x
  returning *;
end;
$$;

create or replace function public.update_task_details(
  p_task uuid,
  p_title text,
  p_description text,
  p_priority public.task_priority,
  p_category_id uuid
) returns public.tasks
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_user(t.assignee_id)
     and not (t.assignee_id = auth.uid() and t.source = 'self') then
    raise exception 'Management-assigned tasks can only be edited by management' using errcode = '42501';
  end if;
  update public.tasks set title = trim(p_title), description = p_description,
    priority = p_priority, category_id = p_category_id, updated_at = now()
  where id = p_task returning * into t;
  return t;
end;
$$;

create or replace function public.excuse_task(p_task uuid, p_reason text)
returns public.tasks
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.can_manage_user(t.assignee_id) then
    raise exception 'Only management can excuse tasks' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  update public.tasks set excused_at = now(), excused_reason = trim(p_reason),
    excused_by = auth.uid(), updated_at = now()
  where id = p_task returning * into t;
  return t;
end;
$$;

create or replace function public.add_task_comment(p_task uuid, p_body text)
returns public.task_comments
language plpgsql security definer set search_path = public
as $$
declare t public.tasks; c public.task_comments;
begin
  select * into t from public.tasks where id = p_task;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  insert into public.task_comments (task_id, author_id, body)
  values (p_task, auth.uid(), trim(p_body)) returning * into c;
  return c;
end;
$$;

-- ---------------------------------------------------------------------------
-- Recurring template RPCs
-- ---------------------------------------------------------------------------
create or replace function public.create_recurring_template(
  p_title text,
  p_assignee_ids uuid[],
  p_frequency public.recurrence_frequency,
  p_due_time time default '17:00',
  p_start_date date default null,
  p_end_date date default null,
  p_weekdays smallint[] default null,
  p_month_day smallint default null,
  p_priority public.task_priority default 'medium',
  p_category_id uuid default null,
  p_description text default null,
  p_is_required boolean default false
) returns setof public.recurring_task_templates
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles := public.current_profile();
  a uuid;
  v_today date;
  v_source public.task_source;
  v_ids uuid[];
begin
  if me.id is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_assignee_ids is null or cardinality(p_assignee_ids) = 0 then
    p_assignee_ids := array[me.id];
  end if;
  foreach a in array p_assignee_ids loop
    if a <> me.id and not public.can_manage_user(a) then
      raise exception 'Not allowed to assign deliverables to this user' using errcode = '42501';
    end if;
  end loop;
  v_today := public.org_today(me.org_id);
  v_source := case when me.role = 'supervisor' then 'self' else 'management' end;

  with ins as (
    insert into public.recurring_task_templates (org_id, title, description, assignee_id, created_by,
      source, category_id, priority, is_required, frequency, weekdays, month_day, due_time,
      start_date, end_date, active_since)
    select me.org_id, trim(p_title), p_description, x, me.id, v_source, p_category_id, p_priority,
      case when v_source = 'management' then p_is_required else false end,
      p_frequency, p_weekdays, p_month_day, coalesce(p_due_time, '17:00'),
      coalesce(p_start_date, v_today), p_end_date, v_today
    from unnest(p_assignee_ids) as x
    returning id
  ) select array_agg(id) into v_ids from ins;

  perform public.generate_task_occurrences(me.org_id, v_today, null, me.id);
  return query select * from public.recurring_task_templates where id = any(v_ids);
end;
$$;

create or replace function public.set_template_state(
  p_template uuid,
  p_state public.template_state,
  p_reason text default null
) returns public.recurring_task_templates
language plpgsql security definer set search_path = public
as $$
declare
  t public.recurring_task_templates;
  v_today date;
begin
  select * into t from public.recurring_task_templates where id = p_template for update;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_user(t.assignee_id)
     and not (t.assignee_id = auth.uid() and t.source = 'self') then
    raise exception 'Management-assigned deliverables can only be changed by management' using errcode = '42501';
  end if;
  if t.state = 'archived' and p_state <> 'archived' then
    raise exception 'Archived templates cannot be reactivated' using errcode = '22023';
  end if;
  v_today := public.org_today(t.org_id);

  update public.recurring_task_templates set state = p_state, state_reason = p_reason,
    active_since = case when p_state = 'active' and t.state <> 'active' then v_today else active_since end,
    updated_at = now()
  where id = p_template returning * into t;

  if p_state <> 'active' then
    -- hide pre-generated future occurrences that were never started; history is untouched
    update public.tasks set archived_at = now(), updated_at = now()
    where template_id = p_template and due_date > v_today
      and status = 'not_started' and archived_at is null;
  else
    update public.tasks set archived_at = null, updated_at = now()
    where template_id = p_template and due_date >= v_today
      and status = 'not_started' and archived_at is not null;
    perform public.generate_task_occurrences(t.org_id, v_today, null, auth.uid());
  end if;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- Analytics (SECURITY INVOKER: RLS limits each user to what they may see)
-- Expected cohort = non-excused, non-archived tasks whose due_date is in range.
-- ---------------------------------------------------------------------------
create or replace function public.task_metrics(
  p_from date,
  p_to date,
  p_required_only boolean default false,
  p_assignee uuid default null
) returns table (
  assignee_id uuid,
  expected bigint,
  completed bigint,
  in_progress bigint,
  not_started bigint,
  blocked bigint,
  overdue bigint,
  completed_on_time bigint,
  completed_late bigint
)
language sql stable security invoker set search_path = public
as $$
  select t.assignee_id,
    count(*),
    count(*) filter (where t.status = 'completed'),
    count(*) filter (where t.status = 'in_progress'),
    count(*) filter (where t.status = 'not_started'),
    count(*) filter (where t.status = 'blocked'),
    count(*) filter (where t.status <> 'completed' and t.due_at < now()),
    count(*) filter (where t.status = 'completed' and t.completed_at <= t.due_at),
    count(*) filter (where t.status = 'completed' and t.completed_at > t.due_at)
  from public.tasks t
  where t.due_date between p_from and p_to
    and t.archived_at is null and t.excused_at is null
    and (not p_required_only or t.is_required)
    and (p_assignee is null or t.assignee_id = p_assignee)
  group by t.assignee_id
$$;

create or replace function public.task_daily_trend(
  p_from date,
  p_to date,
  p_required_only boolean default false,
  p_assignee uuid default null
) returns table (day date, expected bigint, completed bigint, completed_on_time bigint)
language sql stable security invoker set search_path = public
as $$
  select d::date,
    count(t.id),
    count(t.id) filter (where t.status = 'completed'),
    count(t.id) filter (where t.status = 'completed' and t.completed_at <= t.due_at)
  from generate_series(p_from, p_to, interval '1 day') d
  left join public.tasks t on t.due_date = d::date
    and t.archived_at is null and t.excused_at is null
    and (not p_required_only or t.is_required)
    and (p_assignee is null or t.assignee_id = p_assignee)
  group by d order by d
$$;

grant execute on function
  public.sync_occurrences(), public.set_task_status(uuid, public.task_status, text),
  public.create_task(text, uuid[], date, time, public.task_priority, uuid, text, boolean),
  public.update_task_details(uuid, text, text, public.task_priority, uuid),
  public.excuse_task(uuid, text), public.add_task_comment(uuid, text),
  public.create_recurring_template(text, uuid[], public.recurrence_frequency, time, date, date, smallint[], smallint, public.task_priority, uuid, text, boolean),
  public.set_template_state(uuid, public.template_state, text),
  public.task_metrics(date, date, boolean, uuid), public.task_daily_trend(date, date, boolean, uuid)
to authenticated;

-- ===== supabase/migrations/20261217000003_cron_realtime.sql =====
-- Scheduled occurrence generation (Supabase Cron / pg_cron) and Realtime publication.

-- Generate occurrences every 15 minutes. The window (lookback..horizon) means a
-- missed run or downtime is recovered automatically on the next run, and tasks
-- for the day exist well before the working day starts.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'teamflow-generate-occurrences';
  perform cron.schedule('teamflow-generate-occurrences', '*/15 * * * *',
    'select public.generate_task_occurrences()');
exception when others then
  raise notice 'pg_cron unavailable (%). Schedule public.generate_task_occurrences() externally.', sqlerrm;
end $$;

-- Realtime: postgres_changes respect RLS, so each user only receives rows they can read.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end $$;

-- ===== supabase/migrations/20261222000001_timezones_template_edits.sql =====
-- Time zone settings, per-person local time zone, editing recurring templates,
-- and rescheduling a single task.

-- Each person may set their own local time zone for display. Work hours, "today",
-- deadlines and occurrence generation always follow the organization time zone.
alter table public.profiles add column if not exists timezone text;

-- validate IANA names
create or replace function public.is_valid_timezone(tz text)
returns boolean language sql stable as $$
  select exists (select 1 from pg_timezone_names where name = tz)
$$;

do $$ begin
  alter table public.profiles add constraint profiles_timezone_valid
    check (timezone is null or public.is_valid_timezone(timezone));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Organization settings (admin only)
-- Changing the time zone re-times open (not completed) tasks from today onward so
-- that recurring deadlines keep their wall-clock time in the new zone. Completed
-- and past tasks are never rewritten.
-- ---------------------------------------------------------------------------
create or replace function public.update_org_settings(p_timezone text, p_working_days smallint[])
returns public.organizations
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles := public.current_profile();
  o public.organizations;
  v_old text;
  v_today date;
begin
  if me.id is null or me.role <> 'admin' then
    raise exception 'Only administrators can change organization settings' using errcode = '42501';
  end if;
  if not public.is_valid_timezone(p_timezone) then
    raise exception 'Unknown time zone: %', p_timezone using errcode = '22023';
  end if;
  if p_working_days is null or cardinality(p_working_days) = 0 or not (p_working_days <@ '{1,2,3,4,5,6,7}'::smallint[]) then
    raise exception 'Choose at least one working day' using errcode = '22023';
  end if;

  select timezone into v_old from public.organizations where id = me.org_id for update;
  update public.organizations set timezone = p_timezone, working_days = p_working_days
  where id = me.org_id returning * into o;

  if v_old is distinct from p_timezone then
    v_today := (now() at time zone p_timezone)::date;
    -- keep each open task's local due time, re-anchored to the new zone
    update public.tasks t
    set due_at = ((t.due_at at time zone v_old)::date + (t.due_at at time zone v_old)::time) at time zone p_timezone,
        due_date = (t.due_at at time zone v_old)::date,
        updated_at = now()
    where t.org_id = me.org_id and t.status <> 'completed' and t.due_date >= v_today - 1;
  end if;

  -- archive future unstarted occurrences that no longer fall on a working day
  update public.tasks t set archived_at = now(), updated_at = now()
  from public.recurring_task_templates r
  where t.template_id = r.id and r.frequency = 'working_days' and t.org_id = me.org_id
    and t.status = 'not_started' and t.archived_at is null
    and t.due_date > public.org_today(me.org_id)
    and not (extract(isodow from t.due_date)::smallint = any(p_working_days));

  perform public.generate_task_occurrences(me.org_id, public.org_today(me.org_id), null, me.id);
  return o;
end;
$$;

-- Anyone can set their own display time zone (null = use the organization's)
create or replace function public.set_my_timezone(p_timezone text)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p_timezone is not null and not public.is_valid_timezone(p_timezone) then
    raise exception 'Unknown time zone: %', p_timezone using errcode = '22023';
  end if;
  update public.profiles set timezone = p_timezone where id = auth.uid() returning * into p;
  return p;
end;
$$;

-- Admins can set anyone's display time zone
create or replace function public.set_user_timezone(p_user uuid, p_timezone text)
returns public.profiles
language plpgsql security definer set search_path = public
as $$
declare p public.profiles;
begin
  if public.app_user_role() is distinct from 'admin' or not public.can_view_user(p_user) then
    raise exception 'Only administrators can change other people''s time zone' using errcode = '42501';
  end if;
  if p_timezone is not null and not public.is_valid_timezone(p_timezone) then
    raise exception 'Unknown time zone: %', p_timezone using errcode = '22023';
  end if;
  update public.profiles set timezone = p_timezone where id = p_user returning * into p;
  return p;
end;
$$;

-- ---------------------------------------------------------------------------
-- Edit a recurring template.
-- p_scope: 'today_and_future' (from today's occurrence) or 'future' (from tomorrow).
-- Only NOT STARTED occurrences on or after the cutoff are changed. Started, blocked,
-- completed and past occurrences are never rewritten, so history stays intact.
-- ---------------------------------------------------------------------------
create or replace function public.update_recurring_template(
  p_template uuid,
  p_scope text,
  p_title text,
  p_frequency public.recurrence_frequency,
  p_due_time time,
  p_end_date date default null,
  p_weekdays smallint[] default null,
  p_month_day smallint default null,
  p_priority public.task_priority default 'medium',
  p_category_id uuid default null,
  p_description text default null,
  p_is_required boolean default null
) returns public.recurring_task_templates
language plpgsql security definer set search_path = public
as $$
declare
  t public.recurring_task_templates;
  o public.organizations;
  v_today date;
  v_cutoff date;
  v_mgr boolean;
begin
  select * into t from public.recurring_task_templates where id = p_template for update;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
  v_mgr := public.can_manage_user(t.assignee_id);
  if not v_mgr and not (t.assignee_id = auth.uid() and t.source = 'self') then
    raise exception 'Management-assigned deliverables can only be changed by management' using errcode = '42501';
  end if;
  if t.state = 'archived' then
    raise exception 'Archived templates cannot be edited' using errcode = '22023';
  end if;
  if p_scope not in ('today_and_future', 'future') then
    raise exception 'Invalid scope' using errcode = '22023';
  end if;
  if nullif(trim(coalesce(p_title, '')), '') is null then
    raise exception 'Title is required' using errcode = '22023';
  end if;
  if p_frequency = 'weekly' and coalesce(array_length(p_weekdays, 1), 0) = 0 then
    raise exception 'Pick at least one weekday' using errcode = '22023';
  end if;
  if p_frequency = 'monthly' and p_month_day is null then
    raise exception 'Pick a day of the month' using errcode = '22023';
  end if;

  select * into o from public.organizations where id = t.org_id;
  v_today := public.org_today(t.org_id);
  v_cutoff := case when p_scope = 'future' then v_today + 1 else v_today end;
  if p_end_date is not null and p_end_date < t.start_date then
    raise exception 'End date must be after the start date' using errcode = '22023';
  end if;

  update public.recurring_task_templates set
    title = trim(p_title),
    description = p_description,
    frequency = p_frequency,
    weekdays = case when p_frequency = 'weekly' then p_weekdays else null end,
    month_day = case when p_frequency = 'monthly' then p_month_day else null end,
    due_time = coalesce(p_due_time, due_time),
    end_date = p_end_date,
    priority = p_priority,
    category_id = p_category_id,
    -- only management may change the official KPI classification
    is_required = case when v_mgr and p_is_required is not null then p_is_required else is_required end,
    -- never generate occurrences before the cutoff for the new schedule
    active_since = greatest(active_since, v_cutoff),
    updated_at = now()
  where id = p_template returning * into t;

  -- occurrences that still fall on the new schedule: update in place (and restore
  -- ones hidden earlier); others are hidden. Only untouched, unstarted ones.
  update public.tasks k set
    title = t.title,
    description = t.description,
    priority = t.priority,
    category_id = t.category_id,
    is_required = t.is_required,
    due_at = (k.occurrence_date + t.due_time) at time zone o.timezone,
    archived_at = case
      when t.state = 'active'
        and public.template_matches(t.frequency, t.weekdays, t.month_day, o.working_days, k.occurrence_date)
        and (t.end_date is null or k.occurrence_date <= t.end_date)
      then null else coalesce(k.archived_at, now()) end,
    updated_at = now()
  where k.template_id = t.id and k.occurrence_date >= v_cutoff and k.status = 'not_started';

  -- create occurrences for newly matching dates
  if t.state = 'active' then
    perform public.generate_task_occurrences(t.org_id, v_cutoff, null, auth.uid());
  end if;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reschedule one task ("this occurrence only"). Same permission rule as editing.
-- Completed tasks keep their original deadline so on-time history is preserved.
-- ---------------------------------------------------------------------------
create or replace function public.reschedule_task(p_task uuid, p_due_date date, p_due_time time)
returns public.tasks
language plpgsql security definer set search_path = public
as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or not public.can_view_user(t.assignee_id) then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_user(t.assignee_id)
     and not (t.assignee_id = auth.uid() and t.source = 'self') then
    raise exception 'Only management can change deadlines of assigned tasks' using errcode = '42501';
  end if;
  if t.status = 'completed' then
    raise exception 'Completed tasks keep their original deadline' using errcode = '22023';
  end if;
  update public.tasks set due_date = p_due_date,
    due_at = public.local_due_at(t.org_id, p_due_date, p_due_time), updated_at = now()
  where id = p_task returning * into t;
  return t;
end;
$$;

grant execute on function
  public.update_org_settings(text, smallint[]),
  public.set_my_timezone(text),
  public.set_user_timezone(uuid, text),
  public.update_recurring_template(uuid, text, text, public.recurrence_frequency, time, date, smallint[], smallint, public.task_priority, uuid, text, boolean),
  public.reschedule_task(uuid, date, time)
to authenticated;

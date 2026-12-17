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

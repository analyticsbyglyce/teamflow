-- TeamFlow upgrade (2026-12-22): time zones, editing recurring deliverables, rescheduling one task.
-- For a database that already ran 1-schema.sql before this date. Paste into Supabase > SQL Editor and Run once.
-- Safe to run again. It does not change any existing task until an admin saves Settings.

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

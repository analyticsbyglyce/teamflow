-- TeamFlow: create your organization and link users. Run AFTER 1-schema.sql.
-- Step A: create the 6 users first in Supabase > Authentication > Users > "Add user"
--         (tick "Auto Confirm User"), using the emails listed below.
-- Step B: edit the names/emails below, then Run this whole script.

do $$
declare
  v_org uuid;
  v_team uuid;
  r record;
  missing text := '';
begin
  insert into public.organizations (name, timezone, working_days)
  values ('My Department', 'Asia/Manila', '{1,2,3,4,5}') returning id into v_org;

  insert into public.teams (org_id, name) values (v_org, 'Operations') returning id into v_team;

  insert into public.task_categories (org_id, name, color)
  select v_org, n, c from (values
    ('Daily Operations', '#2563eb'), ('Reporting', '#7c3aed'), ('Attendance', '#0891b2'),
    ('Staffing', '#0d9488'), ('Quality Assurance', '#16a34a'), ('Coaching', '#d97706'),
    ('Compliance', '#dc2626'), ('Administrative', '#64748b'), ('Escalations', '#e11d48'),
    ('Projects', '#4338ca'), ('Other', '#94a3b8')) v(n, c);

  -- ===== EDIT THIS LIST: email, full name, role (admin | senior_manager | supervisor), avatar color =====
  for r in select * from (values
    ('head@yourcompany.com',         'Department Head', 'admin',          '#0f172a'),
    ('senior.manager@yourcompany.com','Senior Manager', 'senior_manager', '#4f46e5'),
    ('supervisor.a@yourcompany.com', 'Supervisor A',    'supervisor',     '#0891b2'),
    ('supervisor.b@yourcompany.com', 'Supervisor B',    'supervisor',     '#7c3aed'),
    ('supervisor.c@yourcompany.com', 'Supervisor C',    'supervisor',     '#db2777'),
    ('supervisor.d@yourcompany.com', 'Supervisor D',    'supervisor',     '#ea580c')
  ) as u(email, full_name, role, color)
  loop
    if not exists (select 1 from auth.users where lower(email) = lower(r.email)) then
      missing := missing || r.email || ' ';
      continue;
    end if;
    insert into public.profiles (id, org_id, team_id, full_name, email, role, avatar_color)
    select id, v_org, case when r.role = 'admin' then null else v_team end,
      r.full_name, email, r.role::public.app_role, r.color
    from auth.users where lower(email) = lower(r.email);
  end loop;

  if missing <> '' then
    raise exception 'Create these users in Authentication > Users first, then run again: %', missing;
  end if;
end $$;

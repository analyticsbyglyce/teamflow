-- TeamFlow: create your organization and the first administrator. Run AFTER 1-schema.sql.
--
-- Step A: In Supabase > Authentication > Users > "Add user" > "Create new user", create ONE user:
--           Email:    admin@teamflow.local      (this becomes the username "admin")
--           Password: choose a strong password
--           Tick "Auto Confirm User"
-- Step B: Optionally edit the organization name / admin name below, then Run this script.
-- Step C: Sign in to the app with username "admin". Add everyone else from User Management.
-- The team time zone (US Eastern here) can be changed later in Settings.

do $$
declare
  v_org uuid;
  v_team uuid;
  v_admin uuid;
begin
  select id into v_admin from auth.users where lower(email) = 'admin@teamflow.local';
  if v_admin is null then
    raise exception 'Create the user admin@teamflow.local in Authentication > Users first, then run again.';
  end if;
  if exists (select 1 from public.profiles where id = v_admin) then
    raise exception 'Setup already done: admin@teamflow.local already has a profile.';
  end if;

  insert into public.organizations (name, timezone, working_days)
  values ('My Department', 'America/New_York', '{1,2,3,4,5}') returning id into v_org;

  insert into public.teams (org_id, name) values (v_org, 'Operations') returning id into v_team;

  insert into public.task_categories (org_id, name, color)
  select v_org, n, c from (values
    ('Daily Operations', '#2563eb'), ('Reporting', '#7c3aed'), ('Attendance', '#0891b2'),
    ('Staffing', '#0d9488'), ('Quality Assurance', '#16a34a'), ('Coaching', '#d97706'),
    ('Compliance', '#dc2626'), ('Administrative', '#64748b'), ('Escalations', '#e11d48'),
    ('Projects', '#4338ca'), ('Other', '#94a3b8')) v(n, c);

  insert into public.profiles (id, org_id, team_id, full_name, email, role, avatar_color)
  values (v_admin, v_org, null, 'Administrator', 'admin@teamflow.local', 'admin', '#0f172a');
end $$;

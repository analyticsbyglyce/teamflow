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

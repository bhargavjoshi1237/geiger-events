-- @up
-- One schedule for all background work: pg_cron calls /api/internal/jobs every minute and lib/jobs/registry.js decides what is due.
-- * claim_job lets one caller at a time run a job and only when its gap has passed, so a double or late call is harmless.
-- * pg_cron wakes the app through pg_net. The address and secret come from Supabase Vault; until both exist every run is a no-op:
--     select vault.create_secret('<CRON_SECRET>', 'events_cron_secret');
--     select vault.create_secret('https://<app host>/events', 'events_app_url');
--   Use the app's own host, not geiger.studio: the suite sign-in gate would redirect the call.
-- Depends on: pg_cron, pg_net and supabase_vault for the schedule (skipped with a notice where pg_cron is missing).

create table if not exists events.job_state (
  key text primary key,
  last_started_at timestamptz,
  last_finished_at timestamptz,
  last_ok boolean,
  last_error text,
  last_ms integer,
  last_result jsonb not null default '{}'::jsonb,
  failures integer not null default 0,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table events.job_state enable row level security;
revoke all on events.job_state from public, anon, authenticated;
grant all on events.job_state to service_role;

create or replace function events.claim_job(p_key text, p_every_seconds integer, p_lease_seconds integer default 120)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_hit integer;
begin
  insert into events.job_state (key) values (p_key) on conflict (key) do nothing;
  update events.job_state s
     set last_started_at = now(), lease_until = now() + make_interval(secs => greatest(30, p_lease_seconds)), updated_at = now()
   where s.key = p_key
     and (s.lease_until is null or s.lease_until <= now())
     and (s.last_started_at is null or s.last_started_at <= now() - make_interval(secs => greatest(1, p_every_seconds)));
  get diagnostics v_hit = row_count;
  return v_hit > 0;
end;
$$;

create or replace function events.finish_job(p_key text, p_ok boolean, p_error text default null, p_ms integer default null, p_result jsonb default '{}'::jsonb)
returns void
language sql security definer set search_path = ''
as $$
  update events.job_state s
     set last_finished_at = now(), last_ok = p_ok, last_error = p_error, last_ms = p_ms, last_result = coalesce(p_result, '{}'::jsonb),
         failures = case when p_ok then 0 else s.failures + 1 end, lease_until = null, updated_at = now()
   where s.key = p_key;
$$;

revoke all on function events.claim_job(text, integer, integer) from public, anon, authenticated;
revoke all on function events.finish_job(text, boolean, text, integer, jsonb) from public, anon, authenticated;
grant execute on function events.claim_job(text, integer, integer) to service_role;
grant execute on function events.finish_job(text, boolean, text, integer, jsonb) to service_role;

-- POSTs one app route with the scheduler's bearer secret; null when the vault entries aren't set yet.
create or replace function events.call_scheduled_route(p_path text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select max(s.decrypted_secret) filter (where s.name = 'events_app_url'),
         max(s.decrypted_secret) filter (where s.name = 'events_cron_secret')
    into v_url, v_secret
    from vault.decrypted_secrets s
   where s.name in ('events_app_url', 'events_cron_secret');
  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then return null; end if;
  return net.http_post(
    url := rtrim(btrim(v_url), '/') || p_path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || btrim(v_secret)),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end;
$$;
revoke all on function events.call_scheduled_route(text) from public, anon, authenticated, service_role;

do $$
begin
  if to_regprocedure('cron.schedule(text, text, text)') is null then
    raise notice 'pg_cron is not installed: the events job schedule was not created';
    return;
  end if;
  perform cron.schedule('events-jobs', '* * * * *', $job$select events.call_scheduled_route('/api/internal/jobs')$job$);
  perform cron.schedule('events-cron-log-trim', '41 3 * * *',
    $job$delete from cron.job_run_details d using cron.job j where j.jobid = d.jobid and j.jobname like 'events-%' and d.end_time < now() - interval '3 days'$job$);
end;
$$;

notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_job text;
begin
  if to_regclass('cron.job') is not null then
    for v_job in select jobname from cron.job where jobname in ('events-jobs', 'events-cron-log-trim') loop
      perform cron.unschedule(v_job);
    end loop;
  end if;
end;
$$;
drop function if exists events.finish_job(text, boolean, text, integer, jsonb);
drop function if exists events.claim_job(text, integer, integer);
drop function if exists events.call_scheduled_route(text);
drop table if exists events.job_state;
notify pgrst, 'reload schema';

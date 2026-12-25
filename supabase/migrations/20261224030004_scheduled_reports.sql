-- Scheduled Reports are really sent: one row per report and period, claimed by the background job, with the file behind the email's link.
-- A report is worked out with the access of the person who last saved it, so nobody can email themselves figures they may not see,
-- and it stops when that person loses access. Reports saved before this migration start only after they are saved again.
-- @up
alter table events.analytics_records add column if not exists saved_by uuid;
alter table events.analytics_records add column if not exists saved_at timestamptz;

create or replace function events.stamp_report_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    -- The server may name who it saves for; a signed-in person is always themselves.
    new.saved_by := coalesce(v_user, new.saved_by, new.created_by);
    new.saved_at := now();
    if v_user is not null then new.created_by := v_user; end if;
    return new;
  end if;
  if v_user is not null then
    new.created_by := old.created_by;
    if new.config is distinct from old.config or new.status is distinct from old.status or new.saved_by is distinct from old.saved_by or new.saved_at is distinct from old.saved_at or old.saved_by is null then
      new.saved_by := v_user;
      new.saved_at := now();
    end if;
  elsif new.config is distinct from old.config or new.status is distinct from old.status then
    new.saved_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists analytics_records_owner on events.analytics_records;
create trigger analytics_records_owner before insert or update on events.analytics_records for each row execute function events.stamp_report_owner();

create table if not exists events.report_sends (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references events.analytics_records(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  period_from date not null,
  period_to date not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  recipients jsonb not null default '[]'::jsonb,
  sent_to jsonb not null default '[]'::jsonb,
  file_name text,
  file text,
  error text,
  attempts integer not null default 0,
  send_after timestamptz not null default now(),
  lease_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists report_sends_period_idx on events.report_sends (record_id, period_to);
create index if not exists report_sends_due_idx on events.report_sends (send_after) where status in ('queued', 'sending');
alter table events.report_sends enable row level security;
revoke all on events.report_sends from public, anon, authenticated;
grant all on events.report_sends to service_role;

-- Hands out reports that are due. One that keeps failing is given up after five tries.
create or replace function events.claim_report_sends(p_limit integer default 10)
returns setof events.report_sends
language plpgsql security definer set search_path = ''
as $$
begin
  update events.report_sends set status = 'failed', error = coalesce(error, 'Interrupted while sending.'), lease_until = null
   where status = 'sending' and lease_until < now() and attempts >= 5;
  return query
    update events.report_sends s set status = 'sending', attempts = s.attempts + 1, lease_until = now() + interval '5 minutes'
     where s.id in (
       select x.id from events.report_sends x
        where (x.status = 'queued' and x.send_after <= now()) or (x.status = 'sending' and x.lease_until < now())
        order by x.send_after limit greatest(1, least(p_limit, 50)) for update skip locked)
    returning s.*;
end;
$$;

-- The figures of one report, read exactly as its owner would see them. Raises 42501 when they no longer may.
create or replace function events.scheduled_report(p_record uuid, p_days integer, p_to date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_record events.analytics_records;
  v_event uuid;
  v_claims text;
  v_before text := current_setting('request.jwt.claims', true);
  v_out jsonb;
begin
  select * into v_record from events.analytics_records r where r.id = p_record and r.deleted_at is null and r.module = 'report';
  if not found or v_record.saved_by is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(v_record.config ->> 'eventId', 'all') ~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then v_event := (v_record.config ->> 'eventId')::uuid; end if;
  v_claims := jsonb_build_object('sub', v_record.saved_by, 'role', 'authenticated')::text;
  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_record.saved_by::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  v_out := case v_record.config ->> 'type'
    when 'Attendance' then events.report_attendance(v_record.project_id, v_event, p_days, p_to)
    when 'Engagement' then events.report_engagement(v_record.project_id, v_event, p_days, p_to)
    else events.report_sales(v_record.project_id, v_event, p_days, p_to)
  end;
  perform set_config('request.jwt.claims', coalesce(v_before, ''), true), set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claim.role', '', true);
  return v_out;
end;
$$;

-- What the Scheduled Reports screen says about each report: when it last went out, or why it didn't.
create or replace function events.report_schedule(p_project uuid)
returns table (record_id uuid, zone text, ready boolean, last_status text, last_sent_at timestamptz, last_error text, last_people integer, last_from date, last_to date)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or (events.can_access_project(p_project) and events.rbac_allows('events.analytics.view', p_project, 'event', null))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query
    select r.id, (select z.zone from events.report_range(p_project, null, null, null) z), r.saved_by is not null, s.status, s.sent_at, s.error, jsonb_array_length(s.sent_to), s.period_from, s.period_to
      from events.analytics_records r
      left join lateral (select * from events.report_sends x where x.record_id = r.id order by x.period_to desc limit 1) s on true
     where r.project_id = p_project and r.module = 'report' and r.deleted_at is null;
end;
$$;

revoke all on function events.stamp_report_owner() from public, anon, authenticated;
revoke all on function events.claim_report_sends(integer), events.scheduled_report(uuid, integer, date) from public, anon, authenticated;
revoke all on function events.report_schedule(uuid) from public, anon;
grant execute on function events.claim_report_sends(integer), events.scheduled_report(uuid, integer, date) to service_role;
grant execute on function events.report_schedule(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';

-- @down
drop function if exists events.report_schedule(uuid);
drop function if exists events.scheduled_report(uuid, integer, date);
drop function if exists events.claim_report_sends(integer);
drop table if exists events.report_sends;
drop trigger if exists analytics_records_owner on events.analytics_records;
drop function if exists events.stamp_report_owner();
alter table events.analytics_records drop column if exists saved_at;
alter table events.analytics_records drop column if exists saved_by;
notify pgrst, 'reload schema';

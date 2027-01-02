-- Polls and surveys that take answers, and announcements that reach the people they were meant for.
-- @up

-- 1. Answers. One row per person and poll; answering again replaces it. Written by the server only.
create table if not exists events.community_responses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  record_id uuid not null references events.community_records(id) on delete cascade,
  respondent_key text not null,
  name text,
  email text,
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (record_id, respondent_key)
);
create index if not exists community_responses_project_idx on events.community_responses (project_id, record_id, updated_at desc);
alter table events.community_responses enable row level security;
drop policy if exists community_responses_member_read on events.community_responses;
create policy community_responses_member_read on events.community_responses for select to authenticated using (events.can_access_project(project_id));
revoke all on events.community_responses from public, anon, authenticated;
grant select on events.community_responses to authenticated;
grant all on events.community_responses to service_role;

-- 2. Who a poll, survey or announcement is for, when that isn't everyone. Filled by the community.people job.
create table if not exists events.community_people (
  record_id uuid not null references events.community_records(id) on delete cascade,
  email text not null,
  primary key (record_id, email)
);
create index if not exists community_people_email_idx on events.community_people (email);
alter table events.community_people enable row level security;
revoke all on events.community_people from public, anon, authenticated;
grant all on events.community_people to service_role;

-- The shared record screens write starts_at and ends_at too, so without these columns nothing here could be saved.
alter table events.community_records
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists sent_at timestamptz,
  add column if not exists people_at timestamptz,
  add column if not exists lease_until timestamptz;
create index if not exists community_records_open_idx on events.community_records (module, status) where deleted_at is null;

-- sent_at is stamped when an announcement becomes Sent, so ones sent before this migration are never emailed by it.
create or replace function events.community_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.sent_at := null;
      new.people_at := null;
      new.lease_until := null;
    else
      new.sent_at := old.sent_at;
      new.people_at := old.people_at;
      new.lease_until := old.lease_until;
    end if;
  end if;
  if new.module = 'announcement' and new.status = 'Sent' and new.deleted_at is null and new.sent_at is null
     and (tg_op = 'INSERT' or old.status is distinct from 'Sent') then
    new.sent_at := now();
    new.people_at := null;
  end if;
  -- For a poll or survey it's when it last opened.
  if new.module in ('poll', 'survey') and new.status in ('Live', 'Open') and (tg_op = 'INSERT' or old.status not in ('Live', 'Open')) then
    new.sent_at := now();
    new.people_at := null;
  end if;
  -- A changed audience is worked out again, except for an announcement that already went out.
  if tg_op = 'UPDATE' and new.module <> 'announcement' and new.config->'audience' is distinct from old.config->'audience' then
    new.people_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists community_guard on events.community_records;
create trigger community_guard before insert or update on events.community_records for each row execute function events.community_guard();

-- 3. The job's work list: announcements just sent, and open polls and surveys whose list is ten minutes old.
create or replace function events.claim_community(p_limit integer default 20, p_lease_seconds integer default 120)
returns setof events.community_records
language sql security definer set search_path = ''
as $$
  with due as (
    select r.id from events.community_records r
     where r.deleted_at is null and (r.lease_until is null or r.lease_until < now())
       and ((r.module = 'announcement' and r.status = 'Sent' and r.people_at is null)
         or (r.module in ('poll', 'survey') and r.status in ('Live', 'Open') and (r.people_at is null or r.people_at < now() - interval '10 minutes')))
     order by r.people_at nulls first, r.updated_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  )
  update events.community_records r set lease_until = now() + make_interval(secs => greatest(30, coalesce(p_lease_seconds, 120)))
    from due where r.id = due.id
  returning r.*;
$$;

-- Replaces the list in one go, so nobody is missing from it while it's being written.
create or replace function events.set_community_people(p_record uuid, p_emails text[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from events.community_people where record_id = p_record and email <> all (coalesce(p_emails, '{}'));
  insert into events.community_people (record_id, email)
  select p_record, e from (select distinct lower(trim(x)) as e from unnest(coalesce(p_emails, '{}')) x) s where e <> ''
  on conflict do nothing;
  select count(*) into v_count from events.community_people where record_id = p_record;
  return v_count;
end;
$$;

-- 4. Real figures for the screens.
create or replace function events.community_counts(p_project uuid)
returns table (record_id uuid, responses bigint, last_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not events.can_access_project(p_project) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select r.record_id, count(*), max(r.updated_at) from events.community_responses r where r.project_id = p_project group by r.record_id;
end;
$$;

-- How often each answer was given. Written answers are left out; they are read as rows.
create or replace function events.community_tally(p_record uuid)
returns table (question text, answer text, people bigint)
language sql stable security definer set search_path = ''
as $$
  select k.key, v.value, count(*)
    from events.community_responses r
   cross join lateral jsonb_each(r.answers) k
   cross join lateral jsonb_array_elements_text(case when jsonb_typeof(k.value) = 'array' then k.value else jsonb_build_array(k.value) end) v
   where r.record_id = p_record and length(v.value) <= 200
   group by k.key, v.value
   order by k.key, count(*) desc
   limit 2000;
$$;

create or replace function events.community_results(p_record uuid)
returns table (question text, answer text, people bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from events.community_records c where c.id = p_record and events.can_access_project(c.project_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select * from events.community_tally(p_record);
end;
$$;

-- Names for a chat's member list. Guests' own accounts stay closed to the dashboard.
create or replace function events.chat_people(p_channel uuid)
returns table (participant_id uuid, name text, email text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from events.chat_channels c where c.id = p_channel and c.deleted_at is null and events.can_access_project(c.project_id)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return query select p.id, m.name, m.email from events.chat_participants p join events.portal_members m on m.id = p.member_id where p.channel_id = p_channel;
end;
$$;
revoke all on function events.chat_people(uuid) from public, anon;
grant execute on function events.chat_people(uuid) to authenticated, service_role;

revoke all on function events.claim_community(integer, integer) from public, anon, authenticated;
revoke all on function events.set_community_people(uuid, text[]) from public, anon, authenticated;
revoke all on function events.community_tally(uuid) from public, anon, authenticated;
revoke all on function events.community_counts(uuid) from public, anon;
revoke all on function events.community_results(uuid) from public, anon;
grant execute on function events.claim_community(integer, integer), events.set_community_people(uuid, text[]), events.community_tally(uuid) to service_role;
grant execute on function events.community_counts(uuid), events.community_results(uuid) to authenticated, service_role;

-- @down
drop function if exists events.chat_people(uuid);
drop function if exists events.community_results(uuid);
drop function if exists events.community_tally(uuid);
drop function if exists events.community_counts(uuid);
drop function if exists events.set_community_people(uuid, text[]);
drop function if exists events.claim_community(integer, integer);
drop trigger if exists community_guard on events.community_records;
drop function if exists events.community_guard();
drop index if exists events.community_records_open_idx;
alter table events.community_records drop column if exists lease_until, drop column if exists people_at, drop column if exists sent_at, drop column if exists ends_at, drop column if exists starts_at;
drop table if exists events.community_people;
drop table if exists events.community_responses;

-- @up
-- The agenda guests see: its public page, places in sessions, assigned agendas, and the session list staff scan against.
-- Needs events.sees_event (20261224040001) and events.event_view (20261224040003).

-- 1. Places in sessions ---------------------------------------------------------------------
-- One row per person and session. "going" holds a place, "waiting" is in line, "cancelled" keeps the history. Written by the server only.
create table if not exists events.session_places (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  session_id uuid not null references events.conference_records(id) on delete cascade,
  assignment_id uuid references events.conference_records(id) on delete set null,
  email text not null check (email <> '' and email = lower(btrim(email))),
  name text not null default '',
  status text not null default 'going' check (status in ('going', 'waiting', 'cancelled')),
  source text not null default 'guest' check (source in ('guest', 'assigned', 'team')),
  -- News the person hasn't been emailed yet.
  notice text check (notice in ('place', 'promoted', 'moved', 'cancelled', 'assigned')),
  notice_at timestamptz,
  notice_lease timestamptz,
  reminded_on date,
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, email)
);
create index if not exists session_places_event_idx on events.session_places (event_id, email);
create index if not exists session_places_line_idx on events.session_places (session_id, status, joined_at);
create index if not exists session_places_notice_idx on events.session_places (notice_at) where notice is not null;
create index if not exists session_places_assignment_idx on events.session_places (assignment_id) where assignment_id is not null;
drop trigger if exists session_places_touch on events.session_places;
create trigger session_places_touch before update on events.session_places for each row execute function events.touch_updated_at();
alter table events.session_places enable row level security;
drop policy if exists session_places_member_read on events.session_places;
create policy session_places_member_read on events.session_places for select to authenticated
  using (events.can_access_project(project_id) and events.sees_event(project_id, event_id));
revoke all on events.session_places from public, anon, authenticated;
grant select on events.session_places to authenticated;
grant all on events.session_places to service_role;

-- How many places a session has; null means no limit.
create or replace function events.session_capacity(p_config jsonb)
returns integer
language sql immutable set search_path = ''
as $$
  select case when p_config->>'signup' = 'places' and coalesce(p_config->>'capacity', '') ~ '^[0-9]{1,6}$' and (p_config->>'capacity')::integer > 0
    then (p_config->>'capacity')::integer end;
$$;

-- Moves people off the waiting list, oldest first, while there is room. The caller holds the session's row lock.
create or replace function events.fill_session(p_session uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_session events.conference_records;
  v_free integer;
  v_count integer;
begin
  select * into v_session from events.conference_records where id = p_session and module = 'session' and deleted_at is null and status in ('Scheduled', 'Live') for update;
  if not found then return 0; end if;
  select coalesce(events.session_capacity(v_session.config), 2147483647) - count(*) into v_free from events.session_places where session_id = p_session and status = 'going';
  if v_free <= 0 then return 0; end if;
  update events.session_places p set status = 'going', notice = 'promoted', notice_at = now(), notice_lease = null
   where p.id in (select w.id from events.session_places w where w.session_id = p_session and w.status = 'waiting' order by w.joined_at, w.id limit v_free);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Takes a place, or a spot in line when the session is full. The row lock makes the last place go to one person only.
create or replace function events.take_session_place(p_session uuid, p_email text, p_name text default '', p_source text default 'guest')
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session events.conference_records;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_mine text;
  v_capacity integer;
  v_taken integer;
  v_status text := 'going';
begin
  if v_email = '' then return jsonb_build_object('error', 'email'); end if;
  select * into v_session from events.conference_records where id = p_session and module = 'session' and deleted_at is null for update;
  if not found or v_session.status not in ('Scheduled', 'Live') or coalesce(v_session.config->>'eventId', '') = '' then return jsonb_build_object('error', 'closed'); end if;
  select status into v_mine from events.session_places where session_id = p_session and email = v_email;
  if v_mine in ('going', 'waiting') then return jsonb_build_object('status', v_mine, 'already', true); end if;
  v_capacity := events.session_capacity(v_session.config);
  if v_capacity is not null and p_source <> 'team' then
    select count(*) into v_taken from events.session_places where session_id = p_session and status = 'going';
    if v_taken >= v_capacity then
      if coalesce(v_session.config->>'waitlist', 'true') = 'false' then return jsonb_build_object('error', 'full'); end if;
      v_status := 'waiting';
    end if;
  end if;
  insert into events.session_places (project_id, event_id, session_id, email, name, status, source, notice, notice_at)
  values (v_session.project_id, (v_session.config->>'eventId')::uuid, p_session, v_email, left(coalesce(btrim(p_name), ''), 200), v_status, p_source,
    case when v_capacity is not null or p_source = 'team' then 'place' end, case when v_capacity is not null or p_source = 'team' then now() end)
  on conflict (session_id, email) do update set status = excluded.status, source = excluded.source, assignment_id = null,
    name = case when excluded.name = '' then events.session_places.name else excluded.name end,
    notice = excluded.notice, notice_at = excluded.notice_at, notice_lease = null, joined_at = now();
  return jsonb_build_object('status', v_status);
end;
$$;

-- Gives a place back and hands it to the next person in line.
create or replace function events.leave_session_place(p_session uuid, p_email text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  perform 1 from events.conference_records where id = p_session and module = 'session' for update;
  update events.session_places set status = 'cancelled', notice = null, notice_at = null
   where session_id = p_session and email = lower(btrim(coalesce(p_email, ''))) and status <> 'cancelled';
  get diagnostics v_count = row_count;
  return jsonb_build_object('left', v_count, 'promoted', case when v_count > 0 then events.fill_session(p_session) else 0 end);
end;
$$;

-- Puts an agenda's sessions on the schedule of the people it is for, and takes them off for anyone who no longer is. p_tell emails the new ones; p_only_going keeps it to people with a ticket or a registration.
create or replace function events.sync_assigned_agenda(p_assignment uuid, p_people jsonb, p_tell boolean default false, p_only_going boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row events.conference_records;
  v_added integer := 0;
  v_removed integer := 0;
begin
  select * into v_row from events.conference_records where id = p_assignment and module = 'agenda_assignment' for update;
  if not found then return jsonb_build_object('added', 0, 'removed', 0); end if;
  create temporary table if not exists pg_temp.assigned_now (session_id uuid, event_id uuid, email text, name text) on commit drop;
  truncate pg_temp.assigned_now;
  if v_row.deleted_at is null and v_row.status = 'Published' then
    insert into pg_temp.assigned_now
    select distinct on (s.id, lower(btrim(p.value->>'email'))) s.id, (s.config->>'eventId')::uuid, lower(btrim(p.value->>'email')), left(coalesce(p.value->>'name', ''), 200)
      from jsonb_array_elements_text(case when jsonb_typeof(v_row.config->'sessionIds') = 'array' then v_row.config->'sessionIds' else '[]'::jsonb end) x(id)
      join events.conference_records s on s.id::text = x.id and s.module = 'session' and s.project_id = v_row.project_id and s.deleted_at is null and s.status in ('Scheduled', 'Live')
       and coalesce(s.config->>'eventId', '') <> ''
      cross join jsonb_array_elements(coalesce(p_people, '[]'::jsonb)) p
     where btrim(coalesce(p.value->>'email', '')) <> ''
       and (not p_only_going or events.holds_place_at((s.config->>'eventId')::uuid, p.value->>'email'));
  end if;
  update events.session_places p set status = 'cancelled', notice = null, notice_at = null
   where p.assignment_id = p_assignment and p.source = 'assigned' and p.status <> 'cancelled'
     and not exists (select 1 from pg_temp.assigned_now n where n.session_id = p.session_id and n.email = p.email);
  get diagnostics v_removed = row_count;
  -- Someone who already chose the session, or gave it back themselves, is left alone.
  insert into events.session_places (project_id, event_id, session_id, assignment_id, email, name, status, source, notice, notice_at)
  select v_row.project_id, n.event_id, n.session_id, p_assignment, n.email, n.name, 'going', 'assigned', case when p_tell then 'assigned' end, case when p_tell then now() end
    from pg_temp.assigned_now n
  on conflict (session_id, email) do nothing;
  get diagnostics v_added = row_count;
  return jsonb_build_object('added', v_added, 'removed', v_removed);
end;
$$;

-- 2. Changes to a session reach its guests, the waiting list and the door ----------------------------
create or replace function events.session_saved()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_event uuid;
  v_live boolean := new.deleted_at is null and new.status in ('Scheduled', 'Live');
  v_was boolean := tg_op = 'UPDATE' and old.deleted_at is null and old.status in ('Scheduled', 'Live');
  v_list jsonb;
  v_next jsonb;
begin
  if coalesce(new.config->>'eventId', '') !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$' then return null; end if;
  v_event := (new.config->>'eventId')::uuid;

  if tg_op = 'UPDATE' then
    if v_was and not v_live then
      update events.session_places set status = 'cancelled', notice = 'cancelled', notice_at = now(), notice_lease = null where session_id = new.id and status <> 'cancelled';
    elsif v_live and (new.config->>'date', new.config->>'day', new.config->>'startTime', new.config->>'endTime', new.config->>'room')
        is distinct from (old.config->>'date', old.config->>'day', old.config->>'startTime', old.config->>'endTime', old.config->>'room') then
      -- Five minutes, so three quick edits become one email.
      update events.session_places set notice = 'moved', notice_at = now() + interval '5 minutes', notice_lease = null
       where session_id = new.id and status <> 'cancelled' and (notice is null or notice = 'moved');
    end if;
    if v_live and events.session_capacity(new.config) is distinct from events.session_capacity(old.config) then perform events.fill_session(new.id); end if;
  end if;

  -- Sessions with their own check-in are offered to staff at the scanner, next to the ones added in the event editor.
  begin
    select coalesce(e.metadata#>'{checkinSessions,sessions}', '[]'::jsonb) into v_list from events.events e where e.id = v_event and e.project_id = new.project_id and e.deleted_at is null;
    if v_list is null or jsonb_typeof(v_list) <> 'array' then return null; end if;
    select coalesce(jsonb_agg(s.value order by s.ordinality), '[]'::jsonb) into v_next from jsonb_array_elements(v_list) with ordinality s where s.value->>'id' is distinct from new.id::text;
    if v_live and new.config->>'checkIn' = 'true' then
      v_next := v_next || jsonb_build_array(jsonb_build_object('id', new.id, 'name', new.name, 'source', 'agenda',
        'startsAt', case when coalesce(new.config->>'date', '') <> '' then concat_ws('T', new.config->>'date', nullif(new.config->>'startTime', '')) else '' end));
    end if;
    if v_next is distinct from v_list then
      update events.events e set metadata = coalesce(e.metadata, '{}'::jsonb) || jsonb_build_object('checkinSessions', coalesce(e.metadata->'checkinSessions', '{}'::jsonb) || jsonb_build_object('sessions', v_next))
       where e.id = v_event;
    end if;
  exception when insufficient_privilege then
    -- Someone who may write the agenda but not edit the event still gets their session saved.
    raise warning '[agenda] check-in list not updated: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists conference_session_saved on events.conference_records;
create trigger conference_session_saved after insert or update on events.conference_records
  for each row when (new.module = 'session') execute function events.session_saved();

-- 3. Figures and queues -------------------------------------------------------------------------------
-- People per session: places held, people waiting, and people scanned in.
create or replace function events.session_figures(p_event uuid)
returns table (session_id uuid, going bigint, waiting bigint, attended bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_project uuid;
begin
  select e.project_id into v_project from events.events e where e.id = p_event and e.deleted_at is null;
  if v_project is null or not (coalesce(auth.role(), '') = 'service_role' or (events.can_access_project(v_project) and events.sees_event(v_project, p_event))) then return; end if;
  return query
    select s.id,
      (select count(*) from events.session_places p where p.session_id = s.id and p.status = 'going'),
      (select count(*) from events.session_places p where p.session_id = s.id and p.status = 'waiting'),
      (select count(distinct coalesce(a.registration_id::text, a.order_id::text, a.id::text)) from events.checkin_attendance a
        where a.event_id = p_event and a.session_id = s.id::text and a.status = 'in')
      from events.conference_records s
     where s.module = 'session' and s.project_id = v_project and s.deleted_at is null and s.config->>'eventId' = p_event::text;
end;
$$;

-- News to email, five minutes at a time, so two runs never send the same thing.
create or replace function events.claim_session_notices(p_limit integer default 100)
returns setof events.session_places
language sql security definer set search_path = ''
as $$
  with due as (
    select p.id from events.session_places p
     where p.notice is not null and p.notice_at <= now() and (p.notice_lease is null or p.notice_lease < now())
     order by p.notice_at limit greatest(1, least(coalesce(p_limit, 100), 500)) for update skip locked
  )
  update events.session_places p set notice_lease = now() + interval '5 minutes' from due where p.id = due.id returning p.*;
$$;

-- Whether an address holds a live ticket or a confirmed registration for an event.
create or replace function events.holds_place_at(p_event uuid, p_email text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from events.event_orders o where o.event_id = p_event and lower(btrim(o.buyer_email)) = lower(btrim(p_email))
            and coalesce(o.status, 'confirmed') not in ('pending', 'cancelled', 'refunded') and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total))
      or exists (select 1 from events.registrations r where r.event_id = p_event and r.deleted_at is null and r.status in ('Confirmed', 'Checked-in') and lower(btrim(r.email)) = lower(btrim(p_email)));
$$;

-- Gives back the places of guests whose ticket was refunded, cancelled or passed on. Places the team gave or assigned stay.
create or replace function events.release_lost_places(p_limit integer default 500)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    select p.session_id, p.email from events.session_places p join events.events e on e.id = p.event_id
     where p.source = 'guest' and p.status <> 'cancelled' and e.deleted_at is null and coalesce(e.status, '') not in ('Ended', 'Cancelled')
       and not events.holds_place_at(p.event_id, p.email)
     order by p.updated_at limit greatest(1, least(coalesce(p_limit, 500), 2000))
  loop
    perform events.leave_session_place(v_row.session_id, v_row.email);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- 4. What the agenda adds to the event page -----------------------------------------------------------------
-- A button to the agenda page, and the agenda itself in the Schedule section when the organizer asked for it.
create or replace function events.conference_page_extras(p_event events.events, p_meta jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_page jsonb := case when jsonb_typeof(p_event.metadata->'agendaPage') = 'object' then p_event.metadata->'agendaPage' else '{}'::jsonb end;
  v_buttons jsonb := '[]'::jsonb;
  v_style jsonb;
  v_items jsonb;
  v_days integer;
  v_out jsonb := '{}'::jsonb;
begin
  if v_page->>'published' = 'true' then
    v_buttons := v_buttons || jsonb_build_array(jsonb_build_object('id', 'agenda', 'label', coalesce(nullif(btrim(v_page->>'buttonLabel'), ''), 'Agenda'), 'url', '/e/' || p_event.id || '/agenda', 'style', 'outline'));
    if v_page->>'onEventPage' = 'true' then
      select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) into v_style
        from jsonb_each(case when jsonb_typeof(p_meta->'schedule'->0) = 'object' then p_meta->'schedule'->0 else '{}'::jsonb end) k
       where k.key in ('layout', 'spacing', 'frame', 'order', 'collapseAfter', 'sectionNote');
      select count(distinct coalesce(nullif(s.config->>'date', ''), s.config->>'day')) into v_days from events.conference_records s
       where s.module = 'session' and s.project_id = p_event.project_id and s.deleted_at is null and s.status in ('Scheduled', 'Live') and s.config->>'eventId' = p_event.id::text;
      select jsonb_agg(v_style || jsonb_build_object('id', x.id, 'time', coalesce(x.config->>'startTime', ''), 'title', x.name, 'description', coalesce(x.config->>'description', ''),
               'by', concat_ws(' · ', case when v_days > 1 then nullif(btrim(x.config->>'day'), '') end, nullif(btrim(x.config->>'room'), ''), nullif(x.speakers, '')))
             order by coalesce(nullif(x.config->>'date', ''), x.config->>'day', ''), coalesce(nullif(x.config->>'startTime', ''), '99:99'), x.name) into v_items
        from (select s.id, s.name, s.config, coalesce((select string_agg(c.name, ', ' order by a.ord)
                from jsonb_array_elements_text(case when jsonb_typeof(s.config->'speakerIds') = 'array' then s.config->'speakerIds' else '[]'::jsonb end) with ordinality a(id, ord)
                join events.conference_records c on c.id::text = a.id and c.module = 'speaker' and c.project_id = s.project_id and c.deleted_at is null and c.status <> 'Declined'), btrim(s.config->>'speaker')) as speakers
                from events.conference_records s
               where s.module = 'session' and s.project_id = p_event.project_id and s.deleted_at is null and s.status in ('Scheduled', 'Live') and s.config->>'eventId' = p_event.id::text) x;
      if v_items is not null then v_out := v_out || jsonb_build_object('schedule', v_items); end if;
    end if;
  end if;
  if p_event.metadata#>>'{expoPage,published}' = 'true' then
    v_buttons := v_buttons || jsonb_build_array(jsonb_build_object('id', 'expo', 'label', coalesce(nullif(btrim(p_event.metadata#>>'{expoPage,buttonLabel}'), ''), 'Sponsors & Expo'), 'url', '/e/' || p_event.id || '/expo', 'style', 'outline'));
  end if;
  if p_event.metadata#>>'{callForPapers,open}' = 'true'
     and (coalesce(p_event.metadata#>>'{callForPapers,closesOn}', '') = '' or p_event.metadata#>>'{callForPapers,closesOn}' >= to_char(now() at time zone events.safe_zone(p_event.timezone), 'YYYY-MM-DD')) then
    v_buttons := v_buttons || jsonb_build_array(jsonb_build_object('id', 'papers', 'label', 'Submit a talk', 'url', '/e/' || p_event.id || '/papers', 'style', 'ghost'));
  end if;
  if jsonb_array_length(v_buttons) > 0 then
    v_out := v_out || jsonb_build_object('ctas', (case when jsonb_typeof(p_meta->'ctas') = 'object' then p_meta->'ctas' else '{}'::jsonb end)
      || jsonb_build_object('items', (case when jsonb_typeof(p_meta#>'{ctas,items}') = 'array' then p_meta#>'{ctas,items}' else '[]'::jsonb end) || v_buttons));
  end if;
  return v_out;
end;
$$;

-- The event editor's own function keeps its body under a new name; this one adds the lines above to whatever it returns.
do $$
begin
  if to_regprocedure('events.event_view_base(events.events)') is null then
    alter function events.event_view(events.events) rename to event_view_base;
  end if;
end;
$$;
create or replace function events.event_view(p_event events.events)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select v.base || jsonb_build_object('metadata', (v.base->'metadata') || events.conference_page_extras(p_event, v.base->'metadata'))
    from (select events.event_view_base(p_event) as base) v;
$$;

revoke all on function events.session_capacity(jsonb), events.fill_session(uuid), events.take_session_place(uuid, text, text, text), events.leave_session_place(uuid, text),
  events.sync_assigned_agenda(uuid, jsonb, boolean, boolean), events.session_saved(), events.session_figures(uuid), events.claim_session_notices(integer), events.holds_place_at(uuid, text), events.release_lost_places(integer),
  events.conference_page_extras(events.events, jsonb), events.event_view(events.events), events.event_view_base(events.events) from public, anon, authenticated;
grant execute on function events.session_capacity(jsonb), events.take_session_place(uuid, text, text, text), events.leave_session_place(uuid, text), events.sync_assigned_agenda(uuid, jsonb, boolean, boolean),
  events.session_figures(uuid), events.claim_session_notices(integer), events.holds_place_at(uuid, text), events.release_lost_places(integer), events.event_view(events.events), events.event_view_base(events.events) to service_role;
grant execute on function events.session_figures(uuid) to authenticated;

notify pgrst, 'reload schema';

-- @down
drop trigger if exists conference_session_saved on events.conference_records;
do $$
begin
  if to_regprocedure('events.event_view_base(events.events)') is not null then
    drop function if exists events.event_view(events.events);
    alter function events.event_view_base(events.events) rename to event_view;
  end if;
end;
$$;
drop function if exists events.conference_page_extras(events.events, jsonb);
drop function if exists events.release_lost_places(integer);
drop function if exists events.holds_place_at(uuid, text);
drop function if exists events.claim_session_notices(integer);
drop function if exists events.session_figures(uuid);
drop function if exists events.session_saved();
drop function if exists events.sync_assigned_agenda(uuid, jsonb, boolean, boolean);
drop function if exists events.leave_session_place(uuid, text);
drop function if exists events.take_session_place(uuid, text, text, text);
drop function if exists events.fill_session(uuid);
drop function if exists events.session_capacity(jsonb);
drop table if exists events.session_places;
notify pgrst, 'reload schema';

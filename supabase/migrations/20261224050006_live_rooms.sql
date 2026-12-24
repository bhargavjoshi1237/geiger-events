-- @up
-- Online rooms on the event's own Watch page: who registered for a webinar, who sits in which breakout room, and captions made by the project's own AssemblyAI account.
create table if not exists events.room_places (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  event_id uuid references events.events (id) on delete cascade,
  room_id uuid not null references events.conference_records (id) on delete cascade,
  -- The session a breakout room splits from; empty for a webinar.
  round_id uuid references events.conference_records (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  name text not null default '',
  source text not null default 'guest' check (source in ('guest', 'team', 'auto')),
  created_at timestamptz not null default now(),
  unique (room_id, email)
);
create unique index if not exists room_places_round_idx on events.room_places (round_id, email) where round_id is not null;
create index if not exists room_places_project_idx on events.room_places (project_id);
create index if not exists room_places_email_idx on events.room_places (email);
alter table events.room_places enable row level security;
drop policy if exists room_places_read on events.room_places;
create policy room_places_read on events.room_places for select to authenticated using (events.can_access_project(project_id));
revoke insert, update, delete on events.room_places from anon, authenticated;
revoke all on events.room_places from anon;

create or replace function events.room_capacity(p_config jsonb)
returns integer language sql immutable set search_path = ''
as $$ select case when btrim(coalesce(p_config ->> 'capacity', '')) ~ '^\d{1,7}$' then nullif((p_config ->> 'capacity')::integer, 0) end; $$;

-- Registers someone for a webinar. The room row is locked, so the last place goes to one person.
create or replace function events.take_room_place(p_room uuid, p_email text, p_name text default '')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_room events.conference_records;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_capacity integer;
begin
  if v_email = '' then return jsonb_build_object('error', 'email'); end if;
  select * into v_room from events.conference_records r where r.id = p_room and r.module = 'webinar' and r.deleted_at is null for update;
  if not found or v_room.status not in ('Scheduled', 'Live') then return jsonb_build_object('error', 'closed'); end if;
  if exists (select 1 from events.room_places p where p.room_id = p_room and p.email = v_email) then return jsonb_build_object('status', 'registered'); end if;
  v_capacity := events.room_capacity(v_room.config);
  if v_capacity is not null and (select count(*) from events.room_places p where p.room_id = p_room) >= v_capacity then return jsonb_build_object('error', 'full'); end if;
  insert into events.room_places (project_id, event_id, room_id, email, name)
    values (v_room.project_id, (select e.id from events.events e where e.id::text = v_room.config ->> 'eventId' and e.project_id = v_room.project_id), p_room, v_email, left(coalesce(btrim(p_name), ''), 200));
  return jsonb_build_object('status', 'registered');
end;
$$;

-- Puts a late guest in the emptiest breakout room of a round. Returns the room, or null when none has space or places people by itself.
create or replace function events.place_in_round(p_round uuid, p_email text, p_name text default '')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_event uuid;
  v_room uuid;
  v_project uuid;
begin
  if v_email = '' then return null; end if;
  select r.project_id, (select e.id from events.events e where e.id::text = r.config ->> 'eventId' and e.project_id = r.project_id) into v_project, v_event
    from events.conference_records r where r.id = p_round and r.module = 'session' and r.deleted_at is null for update;
  if not found then return null; end if;
  -- A place in a room that was removed or moved to another session doesn't count.
  delete from events.room_places p where p.round_id = p_round and p.email = v_email
    and not exists (select 1 from events.conference_records r where r.id = p.room_id and r.deleted_at is null and r.config ->> 'parentSessionId' = p_round::text);
  select p.room_id into v_room from events.room_places p where p.round_id = p_round and p.email = v_email;
  if v_room is not null then return v_room; end if;
  select r.id into v_room
    from events.conference_records r
    cross join lateral (select count(*) as taken from events.room_places p where p.room_id = r.id) c
   where r.module = 'breakout' and r.project_id = v_project and r.deleted_at is null and r.config ->> 'parentSessionId' = p_round::text and r.status in ('Open', 'In progress')
     and r.config ->> 'autoAssign' = 'true' and (events.room_capacity(r.config) is null or c.taken < events.room_capacity(r.config))
   order by c.taken, r.name, r.id limit 1;
  if v_room is null then return null; end if;
  insert into events.room_places (project_id, event_id, room_id, round_id, email, name, source) values (v_project, v_event, v_room, p_round, v_email, left(coalesce(btrim(p_name), ''), 200), 'auto');
  return v_room;
end;
$$;

-- Replaces everyone's place in a round at once. p_people is [{ room, email, name }].
create or replace function events.set_round_places(p_round uuid, p_people jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_round events.conference_records;
  v_count integer;
begin
  select * into v_round from events.conference_records r where r.id = p_round and r.module = 'session' and r.deleted_at is null for update;
  if not found then return 0; end if;
  delete from events.room_places p where p.round_id = p_round;
  insert into events.room_places (project_id, event_id, room_id, round_id, email, name, source)
    select distinct on (lower(btrim(x.email))) v_round.project_id, (select e.id from events.events e where e.id::text = v_round.config ->> 'eventId' and e.project_id = v_round.project_id), r.id, p_round, lower(btrim(x.email)), left(coalesce(x.name, ''), 200), 'team'
      from jsonb_to_recordset(coalesce(p_people, '[]'::jsonb)) x(room uuid, email text, name text)
      join events.conference_records r on r.id = x.room and r.module = 'breakout' and r.project_id = v_round.project_id and r.deleted_at is null and r.config ->> 'parentSessionId' = p_round::text
     where btrim(coalesce(x.email, '')) <> '';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function events.room_figures(p_project uuid)
returns table (room_id uuid, places bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(p_project)) then return; end if;
  return query select p.room_id, count(*) from events.room_places p where p.project_id = p_project group by p.room_id;
end;
$$;

-- Everyone with a ticket or registration for an event, once each.
create or replace function events.event_attendee_list(p_event uuid)
returns table (email text, name text)
language sql stable security definer set search_path = ''
as $$
  select x.email, (array_agg(x.name order by x.name desc))[1] from (
    select lower(btrim(o.buyer_email)) as email, coalesce(o.buyer_name, '') as name from events.event_orders o
     where o.event_id = p_event and coalesce(o.status, 'confirmed') not in ('pending', 'cancelled', 'refunded') and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)
    union all
    select lower(btrim(r.email)), coalesce(r.name, '') from events.registrations r where r.event_id = p_event and r.deleted_at is null and r.status in ('Confirmed', 'Checked-in')
  ) x where coalesce(x.email, '') <> '' group by x.email order by x.email;
$$;

-- Whether an event has anything to watch online, for the button on its page and the member portal.
create or replace function events.has_watch_page(p_event uuid, p_project uuid, p_meta jsonb)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(case when jsonb_typeof(p_meta -> 'videos') = 'array' then jsonb_array_length(p_meta -> 'videos') > 0 end, false)
      or exists (select 1 from events.conference_records r
                  where r.project_id = p_project and r.deleted_at is null
                    and ((r.module = 'room' and r.config ->> 'eventId' = p_event::text and r.status <> 'Ended' and coalesce(r.config ->> 'kind', '') <> 'On-site' and (r.ends_at is null or r.ends_at > now() or r.config ->> 'manualState' = 'Live')
                          and (r.status <> 'Offline' or r.starts_at is not null or coalesce(r.config ->> 'manualState', '') <> ''))
                      or (r.module = 'webinar' and r.config ->> 'eventId' = p_event::text and r.status not in ('Draft', 'Cancelled') and (coalesce(r.config ->> 'replayUrl', '') <> '' or (r.status <> 'Ended' and (r.ends_at is null or r.ends_at > now() or r.config ->> 'manualState' = 'Live'))))
                      or (r.module = 'simulive' and r.config ->> 'eventId' = p_event::text and r.status not in ('Draft', 'Ended') and coalesce(r.config ->> 'videoUrl', '') <> '')
                      or (r.module = 'recording' and r.status = 'Published' and r.config -> 'eventIds' ? p_event::text)
                      or (r.module = 'breakout' and r.status in ('Open', 'In progress', 'Full') and exists (select 1 from events.conference_records s where s.module = 'session' and s.project_id = p_project and s.deleted_at is null and s.id::text = r.config ->> 'parentSessionId' and s.config ->> 'eventId' = p_event::text))));
$$;

-- The events with something to watch online that a person holds a ticket or registration for, newest first.
create or replace function events.events_of_guest(p_email text)
returns table (event_id uuid)
language sql stable security definer set search_path = ''
as $$
  select e.id from events.events e
   where e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft'
     and e.id in (select o.event_id from events.event_orders o where lower(btrim(o.buyer_email)) = lower(btrim(p_email)) union select r.event_id from events.registrations r where lower(btrim(r.email)) = lower(btrim(p_email)) and r.deleted_at is null)
     and events.has_watch_page(e.id, e.project_id, e.metadata) and events.holds_place_at(e.id, p_email)
   order by e.event_date desc nulls last limit 50;
$$;

-- Viewer numbers, added up in the database so a busy room isn't cut off at 1,000 rows. People only get numbers for rooms in their own projects.
create or replace function events.room_stats(p_rooms uuid[])
returns table (room_id uuid, live_now bigint, unique_viewers bigint, seconds_watched bigint)
language sql stable security definer set search_path = ''
as $$
  select p.room_id, count(*) filter (where p.last_seen_at >= now() - interval '90 seconds'), count(distinct coalesce(p.member_id::text, 's:' || p.session_key)), coalesce(sum(p.seconds_watched), 0)::bigint
    from events.room_presence p join events.conference_records r on r.id = p.room_id
   where p.room_id = any (p_rooms) and p.deleted_at is null and (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(r.project_id))
   group by p.room_id;
$$;

-- Captions ---------------------------------------------------------------------------------------------------------
alter table events.connections drop constraint if exists connections_kind_check;
alter table events.connections add constraint connections_kind_check check (kind in ('twilio', 'meta_ads', 'google_ads', 'assemblyai'));
alter table events.connection_secrets drop constraint if exists connection_secrets_kind_check;
alter table events.connection_secrets add constraint connection_secrets_kind_check check (kind in ('twilio', 'meta_ads', 'google_ads', 'assemblyai'));

create table if not exists events.recording_captions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  recording_id uuid not null references events.conference_records (id) on delete cascade,
  source text not null default 'assemblyai' check (source in ('assemblyai', 'file')),
  provider_id text not null default '',
  source_url text not null default '',
  language text not null default '',
  status text not null default 'queued' check (status in ('queued', 'processing', 'ready', 'failed')),
  error text not null default '',
  vtt text not null default '',
  transcript text not null default '',
  words integer not null default 0,
  confidence numeric,
  seconds integer,
  shown boolean not null default true,
  check_after timestamptz not null default now(),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists recording_captions_project_idx on events.recording_captions (project_id, created_at desc);
create index if not exists recording_captions_recording_idx on events.recording_captions (recording_id, status);
create index if not exists recording_captions_waiting_idx on events.recording_captions (check_after) where status in ('queued', 'processing');
alter table events.recording_captions enable row level security;
drop policy if exists recording_captions_read on events.recording_captions;
create policy recording_captions_read on events.recording_captions for select to authenticated using (events.can_access_project(project_id));
revoke insert, update, delete on events.recording_captions from anon, authenticated;
revoke all on events.recording_captions from anon;

do $$
declare
  v_def text := pg_get_functiondef('events.conference_page_extras(events.events, jsonb)'::regprocedure);
  v_new text;
begin
  if v_def like '%has_watch_page%' then return; end if;
  v_new := replace(v_def, '  if jsonb_array_length(v_buttons) > 0 then', '  if events.has_watch_page(p_event.id, p_event.project_id, p_event.metadata) then
    v_buttons := v_buttons || jsonb_build_array(jsonb_build_object(''id'', ''watch'', ''label'', ''Watch online'', ''url'', ''/e/'' || p_event.id || ''/watch'', ''style'', ''outline''));
  end if;
  if jsonb_array_length(v_buttons) > 0 then');
  if v_new = v_def then raise exception 'Could not add the Watch button to events.conference_page_extras'; end if;
  execute v_new;
end;
$$;

revoke all on function events.room_capacity(jsonb), events.take_room_place(uuid, text, text), events.place_in_round(uuid, text, text), events.set_round_places(uuid, jsonb), events.room_figures(uuid), events.room_stats(uuid[]), events.event_attendee_list(uuid),
  events.events_of_guest(text), events.has_watch_page(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function events.take_room_place(uuid, text, text), events.place_in_round(uuid, text, text), events.set_round_places(uuid, jsonb), events.room_figures(uuid), events.room_stats(uuid[]), events.event_attendee_list(uuid), events.events_of_guest(text) to service_role;
grant execute on function events.room_figures(uuid), events.room_stats(uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_def text := pg_get_functiondef('events.conference_page_extras(events.events, jsonb)'::regprocedure);
begin
  execute regexp_replace(v_def, '  if events\.has_watch_page.*?end if;\n', '');
end;
$$;
drop function if exists events.events_of_guest(text), events.has_watch_page(uuid, uuid, jsonb), events.room_stats(uuid[]), events.event_attendee_list(uuid), events.room_figures(uuid), events.set_round_places(uuid, jsonb), events.place_in_round(uuid, text, text), events.take_room_place(uuid, text, text), events.room_capacity(jsonb);
drop table if exists events.recording_captions;
drop table if exists events.room_places;
delete from events.connection_secrets where kind = 'assemblyai';
delete from events.connections where kind = 'assemblyai';
alter table events.connections drop constraint if exists connections_kind_check;
alter table events.connections add constraint connections_kind_check check (kind in ('twilio', 'meta_ads', 'google_ads'));
alter table events.connection_secrets drop constraint if exists connection_secrets_kind_check;
alter table events.connection_secrets add constraint connection_secrets_kind_check check (kind in ('twilio', 'meta_ads', 'google_ads'));
notify pgrst, 'reload schema';

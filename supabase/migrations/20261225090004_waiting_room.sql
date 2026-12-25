-- @up
-- A waiting room for a busy on-sale. People who come before the start get a random place, later ones queue behind them, and a set number may buy at once.
-- Push this before deploying the app. Settings live in events.metadata.waitingRoom: { enabled, startsAt, openMinutes, atOnce, minutes, message }.

-- 1. The settings --------------------------------------------------------------------------
create or replace function events.whole_between(p_text text, p_default integer, p_min integer, p_max integer)
returns integer language sql immutable set search_path = ''
as $$ select case when p_text ~ '^\d{1,8}$' then least(p_max, greatest(p_min, p_text::integer)) else p_default end; $$;

-- "2026-12-30T10:00" as typed by the organiser, in the event's own time zone; null when it isn't a date and time.
create or replace function events.local_moment(p_text text, p_zone text)
returns timestamptz language plpgsql stable set search_path = ''
as $$
begin
  if p_text !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then return null; end if;
  return p_text::timestamp at time zone events.safe_zone(p_zone);
exception when others then
  return null;
end;
$$;

-- lib/events/waiting_room.js reads the settings the same way.
create or replace function events.waiting_room(p_event events.events)
returns table (is_on boolean, starts_at timestamptz, opens_at timestamptz, at_once integer, minutes integer)
language sql stable set search_path = ''
as $$
  select events.switched(p_event.metadata, '{waitingRoom,enabled}', false) and events.sells_tickets(p_event.metadata),
         s.at, s.at - make_interval(mins => events.whole_between(p_event.metadata#>>'{waitingRoom,openMinutes}', 30, 0, 1440)),
         events.whole_between(p_event.metadata#>>'{waitingRoom,atOnce}', 50, 1, 5000),
         events.whole_between(p_event.metadata#>>'{waitingRoom,minutes}', 10, 5, 30)
    from (select events.local_moment(p_event.metadata#>>'{waitingRoom,startsAt}', p_event.timezone) as at) s;
$$;
revoke all on function events.waiting_room(events.events) from public, anon, authenticated;

-- 2. The line --------------------------------------------------------------------------------
create table if not exists events.waiting_rooms (
  event_id uuid primary key references events.events(id) on delete cascade,
  last_place bigint not null default 0,
  front_place bigint not null default 0,
  paused boolean not null default false
);
-- One row per browser in the line. Nothing about the person is kept: the browser holds the token and this is its hash.
create table if not exists events.waiting_visits (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events(id) on delete cascade,
  token_hash text not null,
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  place bigint,
  let_in_at timestamptz,
  ends_at timestamptz,
  done_at timestamptz,
  outcome text check (outcome in ('bought', 'left', 'timeout')),
  -- 'change' lets somebody who already has seats hold others to swap to. It takes no turn and can't place an order.
  kind text not null default 'line' check (kind in ('line', 'change')),
  unique (event_id, token_hash)
);
create index if not exists waiting_visits_line_idx on events.waiting_visits (event_id, place) where let_in_at is null and done_at is null;
create index if not exists waiting_visits_inside_idx on events.waiting_visits (event_id, ends_at) where let_in_at is not null and done_at is null and kind = 'line';
alter table events.waiting_rooms enable row level security;
alter table events.waiting_visits enable row level security;
revoke all on table events.waiting_rooms, events.waiting_visits from public, anon, authenticated;
grant select on table events.waiting_rooms, events.waiting_visits to service_role;

-- Gives out places and lets the next people in. Every visit asks for it; whoever comes while it is running skips it.
create or replace function events.move_waiting_line(p_event events.events)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  w record;
  r events.waiting_rooms;
  v_new integer;
  v_free integer;
  v_front bigint;
  -- Pages ask at least every minute, also from a tab in the background. Somebody unseen for longer is passed over until they are back.
  c_present constant interval := interval '3 minutes';
begin
  select * into w from events.waiting_room(p_event);
  if w.starts_at > now() then return; end if;
  insert into events.waiting_rooms (event_id) values (p_event.id) on conflict do nothing;
  select * into r from events.waiting_rooms x where x.event_id = p_event.id for update skip locked;
  if not found then return; end if;

  -- Everyone who came before the start is drawn at random; the rest follow in the order they came.
  with fresh as (
    select v.id, row_number() over (order by coalesce(v.joined_at < w.starts_at, false) desc, case when v.joined_at < w.starts_at then random() end, v.joined_at, v.id) as n
      from events.waiting_visits v where v.event_id = p_event.id and v.place is null and v.done_at is null)
  update events.waiting_visits v set place = r.last_place + f.n from fresh f where v.id = f.id;
  get diagnostics v_new = row_count;

  update events.waiting_visits v set done_at = v.ends_at, outcome = 'timeout'
    where v.event_id = p_event.id and v.let_in_at is not null and v.done_at is null and v.kind = 'line' and v.ends_at <= now();

  if not r.paused then
    select w.at_once - count(*) into v_free from events.waiting_visits v
      where v.event_id = p_event.id and v.let_in_at is not null and v.done_at is null and v.kind = 'line' and v.seen_at > now() - c_present;
    if v_free > 0 then
      with next as (
        select v.id from events.waiting_visits v
          where v.event_id = p_event.id and v.let_in_at is null and v.done_at is null and v.place is not null and v.seen_at > now() - c_present
          order by v.place limit v_free),
      entered as (
        update events.waiting_visits v set let_in_at = now(), ends_at = now() + make_interval(mins => w.minutes) from next n where v.id = n.id returning v.place)
      select max(place) into v_front from entered;
    end if;
  end if;
  -- Most visits change nothing, and a busy sale asks hundreds of times a second.
  if v_new > 0 or v_front is not null then
    update events.waiting_rooms x set last_place = r.last_place + v_new, front_place = greatest(r.front_place, coalesce(v_front, 0)) where x.event_id = p_event.id;
  end if;
end;
$$;
revoke all on function events.move_waiting_line(events.events) from public, anon, authenticated;

-- One browser asking where it stands. p_join puts a new token in the line. States:
-- off, early (not open yet), new (not in the line), before (waiting for the draw), waiting, in (may buy until endsAt), over. Null when there is no such event.
create or replace function events.waiting_visit(p_event uuid, p_hash text, p_join boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e events.events;
  w record;
  v events.waiting_visits;
  r events.waiting_rooms;
  v_ahead bigint;
  v_out jsonb;
begin
  select * into e from events.events x where x.id = p_event and x.deleted_at is null and coalesce(x.status, 'Draft') <> 'Draft';
  if not found then return null; end if;
  select * into w from events.waiting_room(e);
  if not w.is_on then return jsonb_build_object('state', 'off'); end if;
  v_out := jsonb_build_object('now', now(), 'startsAt', w.starts_at, 'opensAt', w.opens_at);
  if w.opens_at > now() then return v_out || jsonb_build_object('state', 'early'); end if;

  select * into v from events.waiting_visits x where x.event_id = p_event and x.token_hash = p_hash;
  if not found then
    if not p_join then return v_out || jsonb_build_object('state', 'new'); end if;
    insert into events.waiting_visits (event_id, token_hash) values (p_event, p_hash) on conflict do nothing;
  elsif v.done_at is null and v.seen_at < now() - interval '15 seconds' then
    update events.waiting_visits x set seen_at = now() where x.id = v.id;
  end if;

  perform events.move_waiting_line(e);
  select * into v from events.waiting_visits x where x.event_id = p_event and x.token_hash = p_hash;
  select * into r from events.waiting_rooms x where x.event_id = p_event;
  v_out := v_out || jsonb_build_object('paused', coalesce(r.paused, false),
    'soldOut', e.status = 'Sold out' or (coalesce(e.capacity, 0) > 0 and coalesce(e.sold, 0) >= e.capacity + events.whole_between(e.metadata->>'capacityBuffer', 0, 0, 1000000)));
  if v.done_at is not null then return v_out || jsonb_build_object('state', 'over', 'outcome', v.outcome); end if;
  if v.let_in_at is not null then return v_out || jsonb_build_object('state', 'in', 'endsAt', v.ends_at); end if;
  if v.place is null then return v_out || jsonb_build_object('state', 'before'); end if;

  -- Counted exactly near the front; further back the place itself is close enough and costs nothing.
  v_ahead := greatest(0, v.place - coalesce(r.front_place, 0) - 1);
  if v_ahead <= 500 then
    select count(*) into v_ahead from events.waiting_visits x
      where x.event_id = p_event and x.let_in_at is null and x.done_at is null and x.place < v.place and x.seen_at > now() - interval '3 minutes';
  end if;
  return v_out || jsonb_build_object('state', 'waiting', 'ahead', v_ahead);
end;
$$;
revoke all on function events.waiting_visit(uuid, text, boolean) from public, anon, authenticated;
grant execute on function events.waiting_visit(uuid, text, boolean) to service_role;

-- Ends a visit: the order was booked, or the buyer left. Somebody who paid after their time ran out still counts as a buyer.
create or replace function events.end_waiting_visit(p_event uuid, p_hash text, p_outcome text)
returns void
language sql security definer set search_path = ''
as $$
  update events.waiting_visits v set done_at = coalesce(v.done_at, now()), outcome = p_outcome
   where v.event_id = p_event and v.token_hash = p_hash and p_outcome in ('bought', 'left') and (v.done_at is null or p_outcome = 'bought');
$$;
revoke all on function events.end_waiting_visit(uuid, text, text) from public, anon, authenticated;
grant execute on function events.end_waiting_visit(uuid, text, text) to service_role;

-- 3. Nobody buys without having been let in -------------------------------------------------
create or replace function events.may_buy_now(p_event uuid, p_hash text, p_changing boolean default false)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not coalesce((select w.is_on from events.events e cross join lateral events.waiting_room(e) w where e.id = p_event), false)
    or exists (select 1 from events.waiting_visits v
        where v.event_id = p_event and v.token_hash = p_hash and v.let_in_at is not null and v.done_at is null and v.ends_at > now()
          and (v.kind = 'line' or p_changing));
$$;
revoke all on function events.may_buy_now(uuid, text, boolean) from public, anon, authenticated;
grant execute on function events.may_buy_now(uuid, text, boolean) to service_role;

-- A pass to hold other seats while the sale has a waiting room, for a buyer who is changing theirs.
create or replace function events.allow_seat_change(p_event uuid, p_hash text)
returns void
language sql security definer set search_path = ''
as $$
  insert into events.waiting_visits (event_id, token_hash, kind, let_in_at, ends_at) values (p_event, p_hash, 'change', now(), now() + interval '45 minutes') on conflict do nothing;
$$;
revoke all on function events.allow_seat_change(uuid, text) from public, anon, authenticated;
grant execute on function events.allow_seat_change(uuid, text) to service_role;

-- The browser holds seats and stands straight in the database, so the rule sits on those tables. The server and the event's own staff pass.
create or replace function events.require_turn()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_token text;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    v_token := nullif(current_setting('request.headers', true), '')::json->>'x-line-token';
    if not events.may_buy_now(new.event_id, encode(sha256(convert_to(coalesce(v_token, ''), 'utf8')), 'hex'), true) then
      select e.project_id into v_project from events.events e where e.id = new.event_id;
      if auth.uid() is null or not (events.can_access_project(v_project) or events.event_team_role(new.event_id) is not null) then
        raise exception 'WAITING_LINE' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function events.require_turn() from public, anon, authenticated;
drop trigger if exists seat_holds_require_turn on events.seat_holds;
create trigger seat_holds_require_turn before insert on events.seat_holds for each row execute function events.require_turn();
drop trigger if exists booth_holds_require_turn on events.booth_holds;
create trigger booth_holds_require_turn before insert on events.booth_holds for each row execute function events.require_turn();

-- 4. The organiser's view ------------------------------------------------------------------
create or replace function events.waiting_overview(p_event uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not events.event_allows(p_event, 'events.events.view') then raise exception 'You can''t see this event.' using errcode = '42501'; end if;
  select jsonb_build_object(
      'waiting', count(*) filter (where v.let_in_at is null and v.done_at is null and v.seen_at > now() - interval '3 minutes'),
      'buying', count(*) filter (where v.let_in_at is not null and v.done_at is null and v.ends_at > now()),
      'bought', count(*) filter (where v.outcome = 'bought'),
      'ranOut', count(*) filter (where v.outcome = 'timeout' or (v.let_in_at is not null and v.done_at is null and v.ends_at <= now())),
      'gaveUp', count(*) filter (where v.outcome = 'left' or (v.let_in_at is null and v.done_at is null and v.seen_at <= now() - interval '3 minutes')),
      'paused', coalesce((select r.paused from events.waiting_rooms r where r.event_id = p_event), false))
    into v_out from events.waiting_visits v where v.event_id = p_event and v.kind = 'line';
  return v_out;
end;
$$;
revoke all on function events.waiting_overview(uuid) from public, anon;
grant execute on function events.waiting_overview(uuid) to authenticated;

create or replace function events.pause_waiting_room(p_event uuid, p_paused boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not events.event_allows(p_event, 'events.event.edit') then raise exception 'You can''t change this event.' using errcode = '42501'; end if;
  insert into events.waiting_rooms (event_id, paused) values (p_event, coalesce(p_paused, false)) on conflict (event_id) do update set paused = excluded.paused;
  return coalesce(p_paused, false);
end;
$$;
revoke all on function events.pause_waiting_room(uuid, boolean) from public, anon;
grant execute on function events.pause_waiting_room(uuid, boolean) to authenticated;

-- 5. The event page learns that there is a waiting room, and when it opens --------------------
create or replace function events.event_view(p_event events.events)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select v.base || jsonb_build_object('metadata', (v.base->'metadata') || events.conference_page_extras(p_event, v.base->'metadata')
      || case when (select w.is_on from events.waiting_room(p_event) w) then jsonb_build_object('waitingRoom', jsonb_build_object(
          'enabled', true, 'startsAt', p_event.metadata#>'{waitingRoom,startsAt}', 'openMinutes', p_event.metadata#>'{waitingRoom,openMinutes}', 'minutes', p_event.metadata#>'{waitingRoom,minutes}', 'message', p_event.metadata#>'{waitingRoom,message}')) else '{}'::jsonb end)
    from (select events.event_view_base(p_event) as base) v;
$$;
notify pgrst, 'reload schema';

-- @down
create or replace function events.event_view(p_event events.events)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select v.base || jsonb_build_object('metadata', (v.base->'metadata') || events.conference_page_extras(p_event, v.base->'metadata'))
    from (select events.event_view_base(p_event) as base) v;
$$;
drop trigger if exists seat_holds_require_turn on events.seat_holds;
drop trigger if exists booth_holds_require_turn on events.booth_holds;
drop function if exists events.require_turn();
drop function if exists events.pause_waiting_room(uuid, boolean);
drop function if exists events.waiting_overview(uuid);
drop function if exists events.allow_seat_change(uuid, text);
drop function if exists events.may_buy_now(uuid, text, boolean);
drop function if exists events.end_waiting_visit(uuid, text, text);
drop function if exists events.waiting_visit(uuid, text, boolean);
drop function if exists events.move_waiting_line(events.events);
drop table if exists events.waiting_visits;
drop table if exists events.waiting_rooms;
drop function if exists events.waiting_room(events.events);
drop function if exists events.local_moment(text, text);
drop function if exists events.whole_between(text, integer, integer, integer);
notify pgrst, 'reload schema';

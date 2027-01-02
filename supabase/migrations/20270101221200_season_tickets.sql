-- Season tickets: one purchase that holds the same seats at every event of a set. Push this before deploying the app.
-- @up
-- What an organiser sells. The price is each event's own price less `percent`, so nothing has to be priced twice.
create table if not exists events.season_tickets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  series_id uuid references events.event_series(id) on delete cascade,
  name text not null default 'Season ticket',
  description text not null default '',
  event_ids uuid[] not null default '{}' check (cardinality(event_ids) <= 60),
  percent numeric(5, 2) not null default 0 check (percent between 0 and 90),
  max_seats integer not null default 8 check (max_seats between 1 and 20),
  status text not null default 'Draft' check (status in ('Draft', 'On sale', 'Closed')),
  opens_at timestamptz,
  closes_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists season_tickets_project_idx on events.season_tickets (project_id) where deleted_at is null;
create index if not exists season_tickets_series_idx on events.season_tickets (series_id) where deleted_at is null;
drop trigger if exists season_tickets_touch on events.season_tickets;
create trigger season_tickets_touch before update on events.season_tickets for each row execute function events.touch_updated_at();

alter table events.season_tickets enable row level security;
revoke all on events.season_tickets from public, anon, authenticated;
grant select, insert, update on events.season_tickets to authenticated;
grant all on events.season_tickets to service_role;
drop policy if exists season_tickets_read on events.season_tickets;
create policy season_tickets_read on events.season_tickets for select to authenticated using (events.can_access_project(project_id));
-- It sells seats at every event it lists, so its maker must be allowed to edit each of them.
create or replace function events.may_sell_season(p_project uuid, p_events uuid[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select events.can_access_project(p_project)
     and events.rbac_allows('events.event.edit', p_project, null, null)
     and not exists (
       select 1 from unnest(coalesce(p_events, '{}'::uuid[])) x(id)
        where not exists (select 1 from events.events e where e.id = x.id and e.project_id = p_project)
           or not events.event_allows(x.id, 'events.event.edit'));
$$;
revoke all on function events.may_sell_season(uuid, uuid[]) from public, anon;
grant execute on function events.may_sell_season(uuid, uuid[]) to authenticated, service_role;
drop policy if exists season_tickets_insert on events.season_tickets;
create policy season_tickets_insert on events.season_tickets for insert to authenticated with check (events.may_sell_season(project_id, event_ids));
drop policy if exists season_tickets_update on events.season_tickets;
create policy season_tickets_update on events.season_tickets for update to authenticated
  using (events.can_access_project(project_id)) with check (events.may_sell_season(project_id, event_ids));

-- One row per purchase. status: Awaiting payment | Booked | Failed (its payment goes back).
create table if not exists events.season_orders (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references events.season_tickets(id) on delete cascade,
  project_id uuid not null,
  status text not null default 'Awaiting payment' check (status in ('Awaiting payment', 'Booked', 'Failed')),
  buyer_name text not null default '',
  buyer_email text not null,
  seat_ids uuid[] not null check (cardinality(seat_ids) between 1 and 20),
  -- What each event's order is booked with: [{ eventId, ticket, ticketId, price, lines, quote, season: { name, percent } }].
  plan jsonb not null,
  amount numeric(14, 2) not null default 0 check (amount >= 0),
  currency text not null,
  session_token text not null,
  -- The orders it became, one per event, sorted by event id.
  order_ids uuid[] not null default '{}',
  intent_id text,
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists season_orders_season_idx on events.season_orders (season_id, created_at desc);

alter table events.season_orders enable row level security;
revoke all on events.season_orders from public, anon, authenticated;
-- Staff read everything but the hold and payment details; only the server writes.
grant select (id, season_id, project_id, status, buyer_name, buyer_email, seat_ids, amount, currency, order_ids, returned_at, created_at, decided_at)
  on events.season_orders to authenticated;
grant all on events.season_orders to service_role;
drop policy if exists season_orders_member_read on events.season_orders;
create policy season_orders_member_read on events.season_orders for select to authenticated using (events.can_access_project(project_id));

-- Seats somebody has or is buying at any of these events, this token's own holds left out.
create or replace function events.season_taken(p_events uuid[], p_token text default '')
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct t.seat_id), '{}'::uuid[]) from (
    select a.seat_id from events.seat_assignments a where a.event_id = any(p_events) and a.released_at is null
    union all
    select h.seat_id from events.seat_holds h where h.event_id = any(p_events) and h.expires_at > now() and h.session_token <> coalesce(p_token, '')
  ) t;
$$;

-- Holds the same seats at every event. A seat that is gone at one of them is held at none.
create or replace function events.hold_season_seats(p_events uuid[], p_seats uuid[], p_token text, p_minutes integer default 10)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_event uuid;
  v_hold record;
  v_want uuid[] := coalesce(p_seats, '{}'::uuid[]);
  v_lost uuid[] := '{}';
  v_expires timestamptz;
  v_again boolean := true;
begin
  if cardinality(coalesce(p_events, '{}'::uuid[])) = 0 or cardinality(v_want) > 20 then
    return jsonb_build_object('held', '[]'::jsonb, 'rejected', to_jsonb(v_want), 'expiresAt', null);
  end if;
  while v_again loop
    v_again := false;
    -- Always in the same order, so two buyers can't each wait for the other.
    for v_event in select x.id from unnest(p_events) x(id) order by x.id loop
      select * into v_hold from events.hold_seats(v_event, v_want, p_token, p_minutes);
      v_expires := coalesce(least(v_expires, v_hold.expires_at), v_hold.expires_at);
      if cardinality(v_hold.rejected) > 0 then
        v_lost := v_lost || v_hold.rejected;
        v_want := array(select w.id from unnest(v_want) w(id) where w.id <> all (v_lost));
        v_again := true;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('held', to_jsonb(v_want), 'rejected', to_jsonb(v_lost), 'expiresAt', case when cardinality(v_want) > 0 then v_expires end);
end;
$$;

create or replace function events.release_season_seats(p_events uuid[], p_token text)
returns void
language sql security definer set search_path = ''
as $$
  delete from events.seat_holds where event_id = any(p_events) and session_token = p_token and coalesce(p_token, '') <> '';
$$;

-- Books every event of a season order, or none. Returns booked, already, over or taken.
create or replace function events.book_season_order(p_order uuid, p_session text default null, p_intent text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_row events.season_orders%rowtype;
  v_part jsonb;
  v_res record;
  v_ids uuid[] := '{}';
  v_count integer;
  v_index integer := 0;
begin
  select * into v_row from events.season_orders s where s.id = p_order for update;
  if not found then return 'over'; end if;
  if v_row.status = 'Booked' then return case when v_row.intent_id is not distinct from p_intent then 'already' else 'over' end; end if;
  if v_row.status <> 'Awaiting payment' then return 'over'; end if;
  v_count := jsonb_array_length(v_row.plan);

  begin
    for v_part in select p.val from jsonb_array_elements(v_row.plan) p(val) order by p.val->>'eventId' loop
      select * into v_res from events.buy_seats(
        p_event_id => (v_part->>'eventId')::uuid,
        p_name => v_row.buyer_name,
        p_email => v_row.buyer_email,
        p_ticket => v_part->>'ticket',
        p_price => (v_part->>'price')::numeric,
        p_meta => jsonb_strip_nulls(jsonb_build_object('tierId', v_part->>'ticketId', 'lines', v_part->'lines', 'quote', v_part->'quote',
          'season', coalesce(v_part->'season', '{}'::jsonb) || jsonb_build_object('id', v_row.id, 'seasonId', v_row.season_id, 'index', v_index, 'events', v_count))),
        -- One payment covers them all. Stripe's session can sit on one order only, so the first keeps it, as in a group booking.
        p_stripe_session_id => case when v_index = 0 then p_session end,
        p_stripe_payment_intent_id => p_intent,
        p_tier_id => v_part->>'ticketId',
        p_seat_ids => v_row.seat_ids,
        p_seat_token => v_row.session_token);
      if not coalesce(v_res.ok, false) or not coalesce(v_res.created, false) then
        raise exception 'SEASON_SEATS_TAKEN';
      end if;
      v_ids := v_ids || v_res.order_id;
      v_index := v_index + 1;
    end loop;
  exception when others then
    -- Undoes every event booked so far. Anything but a lost seat is a fault, and the payment is tried again.
    if sqlerrm <> 'SEASON_SEATS_TAKEN' then raise; end if;
    return 'taken';
  end;

  update events.season_orders set status = 'Booked', order_ids = v_ids, intent_id = p_intent, decided_at = now() where id = p_order;
  return 'booked';
end;
$$;

-- A transfer or a new code gives an order a new id; the season's list follows, as refunds find their payment through it.
create or replace function events.carry_season_order()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update events.season_orders s set order_ids = array_replace(s.order_ids, old.id, new.id)
    where s.project_id = old.project_id and old.id = any (s.order_ids);
  return null;
end;
$$;
revoke all on function events.carry_season_order() from public, anon, authenticated;
drop trigger if exists event_orders_carry_season on events.event_orders;
create trigger event_orders_carry_season after update of id on events.event_orders
  for each row when (old.id is distinct from new.id) execute function events.carry_season_order();

revoke all on function events.season_taken(uuid[], text) from public, anon, authenticated;
revoke all on function events.hold_season_seats(uuid[], uuid[], text, integer) from public, anon, authenticated;
revoke all on function events.release_season_seats(uuid[], text) from public, anon, authenticated;
revoke all on function events.book_season_order(uuid, text, text) from public, anon, authenticated;
grant execute on function events.season_taken(uuid[], text) to service_role;
grant execute on function events.hold_season_seats(uuid[], uuid[], text, integer) to service_role;
grant execute on function events.release_season_seats(uuid[], text) to service_role;
grant execute on function events.book_season_order(uuid, text, text) to service_role;

-- @down
-- Orders already booked stay as they are; only the season they came from is forgotten.
drop trigger if exists event_orders_carry_season on events.event_orders;
drop function if exists events.carry_season_order();
drop function if exists events.book_season_order(uuid, text, text);
drop function if exists events.release_season_seats(uuid[], text);
drop function if exists events.hold_season_seats(uuid[], uuid[], text, integer);
drop function if exists events.season_taken(uuid[], text);
drop table if exists events.season_orders;
drop table if exists events.season_tickets;
drop function if exists events.may_sell_season(uuid, uuid[]);

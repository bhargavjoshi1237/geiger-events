-- @up
-- Waiting list with card holds: guests join from a sold-out page, the first in line can hold a card, and a freed place goes to
-- them before it goes back on public sale. Also puts refunded and cancelled tickets back on sale, which nothing did before.
--
-- An offered place counts as sold until the guest takes it or the offer ends, so no other sale can reach it.
-- Everything here is for the server; members only read the list.

create table if not exists events.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null unique references events.registrations(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  -- Opens the guest's own page; only ever sent to their email address.
  access_token uuid not null unique default gen_random_uuid(),
  -- Empty for the free sign-up of an event without ticket types.
  ticket_id text not null default '',
  ticket_name text not null default '',
  quantity integer not null default 1 check (quantity between 1 and 50),
  -- waiting · held (card on hold) · taking (being charged) · offered · booked · lapsed (didn't take the offer) · left
  state text not null default 'waiting' check (state in ('waiting', 'held', 'taking', 'offered', 'booked', 'lapsed', 'left')),
  line_position integer,
  -- The held payment, and the price the guest agreed to.
  pay_channel text,
  pay_ref text,
  price numeric(12, 2),
  unit_price numeric(12, 2),
  amount numeric(12, 2),
  currency text,
  hold_until timestamptz,
  offer_until timestamptz,
  -- A guest who is paying when the offer ends may finish.
  pay_until timestamptz,
  invited_at timestamptz,
  order_id uuid references events.event_orders(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists waitlist_entries_event_idx on events.waitlist_entries (event_id, state);
create index if not exists waitlist_entries_open_idx on events.waitlist_entries (state) where state in ('waiting', 'held', 'taking', 'offered');
create unique index if not exists waitlist_entries_pay_ref_idx on events.waitlist_entries (pay_ref) where pay_ref is not null;

drop trigger if exists waitlist_entries_touch on events.waitlist_entries;
create trigger waitlist_entries_touch
  before update on events.waitlist_entries
  for each row execute function events.touch_updated_at();

alter table events.waitlist_entries enable row level security;
revoke all on events.waitlist_entries from anon, authenticated;
grant all on events.waitlist_entries to service_role;
grant select (id, registration_id, event_id, project_id, ticket_id, ticket_name, quantity, state, amount, currency, hold_until, offer_until, order_id, note, created_at)
  on events.waitlist_entries to authenticated;
drop policy if exists waitlist_entries_member_read on events.waitlist_entries;
create policy waitlist_entries_member_read on events.waitlist_entries
  for select to authenticated using (events.can_access_project(project_id));

-- Counting places ------------------------------------------------------------

-- How many more of a ticket could be sold right now; null when nothing limits it. Mirrors the checks in buy_ticket.
create or replace function events.places_left(p_event events.events, p_ticket_id text)
returns integer
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_meta jsonb := coalesce(p_event.metadata, '{}'::jsonb);
  v_ticket jsonb;
  v_left integer;
  v_reserved integer := 0;
  v_sold integer := coalesce((v_meta->'ticketSold'->>p_ticket_id)::integer, 0);
  v_unlocked integer;
begin
  select t.val into v_ticket
    from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
    where t.val->>'id' = p_ticket_id limit 1;
  if v_ticket is null and (coalesce(p_ticket_id, '') <> '' or jsonb_array_length(coalesce(v_meta->'tickets', '[]'::jsonb)) > 0) then
    return 0;
  end if;

  if coalesce(p_event.capacity, 0) > 0 then
    if coalesce((v_meta->'ticketRules'->>'reservedSeating')::boolean, false) and v_meta ? 'reserved' then
      select coalesce(sum(greatest(0, coalesce((r.value->>'qty')::integer, 0))), 0) into v_reserved
        from jsonb_each(v_meta->'reserved') r(key, value);
    end if;
    v_left := p_event.capacity + greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0)) - coalesce(p_event.sold, 0) - v_reserved;
  end if;
  if coalesce((v_ticket->>'qty')::integer, 0) > 0 then
    v_left := least(v_left, (v_ticket->>'qty')::integer - v_sold - greatest(0, coalesce((v_meta->'reserved'->p_ticket_id->>'qty')::integer, 0)));
  end if;
  v_unlocked := events.unlocked_release_qty(v_ticket->'releases', v_sold, coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb), now());
  if v_unlocked >= 0 then
    v_left := least(v_left, v_unlocked - v_sold);
  end if;
  v_left := least(v_left, events.standing_places_left(p_event.id, p_ticket_id));
  return case when v_left is null then null else greatest(0, v_left) end;
end;
$$;

-- Counts places of one ticket as sold, or gives them back when p_places is negative. The caller holds the event's lock.
create or replace function events.move_places(p_event_id uuid, p_ticket_id text, p_places integer)
returns void
language sql
security definer
set search_path = events, public
as $$
  update events.events e
    set sold = greatest(0, e.sold + p_places),
        metadata = case when coalesce(p_ticket_id, '') = '' then e.metadata else jsonb_set(
          case when e.metadata ? 'ticketSold' then e.metadata else e.metadata || '{"ticketSold":{}}'::jsonb end,
          array['ticketSold', p_ticket_id],
          to_jsonb(greatest(0, coalesce((e.metadata->'ticketSold'->>p_ticket_id)::integer, 0) + p_places)), true) end
    where e.id = p_event_id;
$$;

-- Puts the tickets and time slots of some orders of one event back on sale, each order once. Returns the number of places.
-- The caller holds the event's lock.
create or replace function events.free_places(p_event_id uuid, p_order_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_order events.event_orders%rowtype;
  v_meta jsonb;
  v_items jsonb;
  v_item jsonb;
  v_times integer;
  v_count integer;
  v_places integer := 0;
  v_slot text;
begin
  select coalesce(e.metadata, '{}'::jsonb) into v_meta from events.events e where e.id = p_event_id;

  for v_order in
    update events.event_orders o
      set metadata = coalesce(o.metadata, '{}'::jsonb) || '{"placesFreed":true}'::jsonb
      where o.event_id = p_event_id and o.id = any(p_order_ids) and not coalesce(o.metadata ? 'placesFreed', false)
      returning o.*
  loop
    -- The same tickets buy_ticket counted: a bundle's items, a mixed order's lines, or the one ticket type.
    v_times := 1;
    if jsonb_typeof(v_order.metadata->'bundle'->'items') = 'array' then
      v_items := v_order.metadata->'bundle'->'items';
      v_times := v_order.quantity;
    elsif jsonb_typeof(v_order.metadata->'lines') = 'array' then
      v_items := v_order.metadata->'lines';
    else
      v_items := jsonb_build_array(jsonb_build_object('ticketId', v_order.metadata->>'tierId', 'qty', v_order.quantity));
    end if;

    for v_item in select i.val from jsonb_array_elements(v_items) i(val)
    loop
      v_count := greatest(1, coalesce((v_item->>'qty')::integer, 1)) * v_times;
      v_places := v_places + v_count;
      if v_meta->'ticketSold' ? (v_item->>'ticketId') then
        v_meta := jsonb_set(v_meta, array['ticketSold', v_item->>'ticketId'],
          to_jsonb(greatest(0, (v_meta->'ticketSold'->>(v_item->>'ticketId'))::integer - v_count)));
      end if;
    end loop;

    v_slot := v_order.metadata->'slot'->>'id';
    if v_meta->'slotsSold' ? v_slot then
      v_meta := jsonb_set(v_meta, array['slotsSold', v_slot],
        to_jsonb(greatest(0, (v_meta->'slotsSold'->>v_slot)::integer - v_order.quantity)));
    end if;
  end loop;

  if v_places > 0 then
    update events.events e set sold = greatest(0, e.sold - v_places), metadata = v_meta where e.id = p_event_id;
  end if;
  return v_places;
end;
$$;

-- As in 20261231140000, with the counting moved to free_places.
create or replace function events.cancel_unpaid_order(p_stripe_session_id text)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_order events.event_orders%rowtype;
  v_ids uuid[];
  v_total numeric;
begin
  select * into v_order from events.event_orders o where o.stripe_session_id = p_stripe_session_id;
  if not found then
    return 0;
  end if;

  -- The same lock buy_ticket takes, so the counters can't move underneath.
  perform 1 from events.events e where e.id = v_order.event_id for update;

  -- A group booking is one order per attendee, and only the first of them carries the session.
  with cancelled as (
    update events.event_orders o
      set status = 'cancelled', cancelled_at = now()
      where o.event_id = v_order.event_id
        and o.cancelled_at is null
        and (o.id = v_order.id or o.metadata->'group'->>'id' = v_order.metadata->'group'->>'id')
      returning o.id, o.project_id, o.total
  ), logged as (
    insert into events.order_events (order_id, project_id, type, summary)
      select c.id, c.project_id, 'cancelled', 'The card couldn''t be charged, so the tickets went back on sale' from cancelled c
  )
  select array_agg(c.id), sum(c.total) into v_ids, v_total from cancelled c;
  if v_ids is null then
    return 0;
  end if;

  -- Deleted rather than released: nobody ever had these seats.
  delete from events.seat_assignments a where a.order_id = any(v_ids);
  delete from events.booth_assignments a where a.order_id = any(v_ids);

  perform events.free_places(v_order.event_id, v_ids);
  update events.events e set revenue = greatest(0, e.revenue - coalesce(v_total, 0)) where e.id = v_order.event_id;
  return cardinality(v_ids);
end;
$$;

-- Puts a refunded or cancelled order's tickets back on sale, once. Returns how many places; 0 when there was nothing to do.
create or replace function events.restock_order(p_order_id uuid, p_actor text default '')
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_order events.event_orders%rowtype;
  v_places integer;
begin
  select * into v_order from events.event_orders o where o.id = p_order_id;
  if not found then
    return 0;
  end if;
  perform events.require_project_access(v_order.project_id);
  perform 1 from events.events e where e.id = v_order.event_id for update;
  select * into v_order from events.event_orders o where o.id = p_order_id;
  if v_order.cancelled_at is null and not (v_order.total > 0 and v_order.refunded_total >= v_order.total) then
    return 0;
  end if;

  v_places := events.free_places(v_order.event_id, array[p_order_id]);
  if v_places > 0 then
    insert into events.order_events (order_id, project_id, type, summary, actor)
      values (p_order_id, v_order.project_id, 'restocked',
        case when v_places = 1 then '1 ticket went back on sale' else v_places || ' tickets went back on sale' end, coalesce(p_actor, ''));
  end if;
  return v_places;
end;
$$;

-- The line -------------------------------------------------------------------

-- Everyone waiting for an event with their place in line, the organiser's own additions included.
create or replace function events.waitlist_line(p_event_id uuid)
returns table (registration_id uuid, place integer)
language sql
stable
security definer
set search_path = events, public
as $$
  select r.id, row_number() over (order by r.waitlist_position nulls last, r.created_at, r.id)::integer
    from events.registrations r
    where r.event_id = p_event_id and r.status = 'Waitlisted' and r.deleted_at is null;
$$;

-- One place in line per email address. `created` is false when they were on the list already.
create or replace function events.join_waitlist(
  p_event_id uuid, p_ticket_id text, p_ticket_name text, p_quantity integer, p_name text, p_email text
)
returns table (entry_id uuid, created boolean)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
  v_entry uuid;
  v_registration uuid;
  v_position integer;
  v_quantity integer := greatest(1, coalesce(p_quantity, 1));
begin
  select e.project_id into v_project from events.events e where e.id = p_event_id and e.deleted_at is null for update;
  if not found then
    raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  select r.id, r.waitlist_position, w.id into v_registration, v_position, v_entry
    from events.registrations r left join events.waitlist_entries w on w.registration_id = r.id
    where r.event_id = p_event_id and r.status = 'Waitlisted' and r.deleted_at is null and lower(btrim(r.email)) = lower(btrim(p_email))
    order by w.id nulls last, r.waitlist_position nulls last, r.created_at limit 1;
  if v_entry is not null then
    -- Someone whose offer ran out, or who left and was put back, starts again at the end of the line.
    if exists (select 1 from events.waitlist_entries w where w.id = v_entry and w.state in ('lapsed', 'left')) then
      select coalesce(max(r.waitlist_position), 0) + 1 into v_position
        from events.registrations r where r.event_id = p_event_id and r.status = 'Waitlisted' and r.deleted_at is null;
      update events.registrations r set waitlist_position = v_position, party_size = v_quantity where r.id = v_registration;
      update events.waitlist_entries w
        set state = 'waiting', ticket_id = p_ticket_id, ticket_name = coalesce(p_ticket_name, ''), quantity = v_quantity,
            line_position = v_position, pay_channel = null, pay_ref = null, invited_at = null, note = null
        where w.id = v_entry;
    end if;
    return query select v_entry, false;
    return;
  end if;

  if v_registration is null then
    select coalesce(max(r.waitlist_position), 0) + 1 into v_position
      from events.registrations r where r.event_id = p_event_id and r.status = 'Waitlisted' and r.deleted_at is null;
    insert into events.registrations (event_id, project_id, name, email, status, source, party_size, waitlist_position)
      values (p_event_id, v_project, coalesce(p_name, ''), btrim(p_email), 'Waitlisted', 'Online', v_quantity, v_position)
      returning id into v_registration;
  else
    -- Put on the list at the door or by the organiser, and now choosing a ticket.
    update events.registrations r set party_size = v_quantity where r.id = v_registration;
  end if;

  insert into events.waitlist_entries as w (registration_id, event_id, project_id, ticket_id, ticket_name, quantity, line_position)
    values (v_registration, p_event_id, v_project, p_ticket_id, coalesce(p_ticket_name, ''), v_quantity, v_position)
    returning w.id into v_entry;
  return query select v_entry, true;
end;
$$;

-- Keeps places for one guest until p_until. False when they aren't waiting or there's no room.
create or replace function events.offer_waitlist_place(p_entry_id uuid, p_until timestamptz)
returns boolean
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_event events.events%rowtype;
  v_entry events.waitlist_entries%rowtype;
begin
  select e.* into v_event from events.events e
    where e.id = (select w.event_id from events.waitlist_entries w where w.id = p_entry_id) and e.deleted_at is null for update;
  select * into v_entry from events.waitlist_entries w where w.id = p_entry_id for update;
  if v_event.id is null or v_entry.state not in ('waiting', 'lapsed')
     or coalesce(events.places_left(v_event, v_entry.ticket_id), 2147483647) < v_entry.quantity then
    return false;
  end if;
  perform events.move_places(v_event.id, v_entry.ticket_id, v_entry.quantity);
  update events.waitlist_entries w set state = 'offered', offer_until = p_until, pay_until = null where w.id = p_entry_id;
  return true;
end;
$$;

-- Ends an offer nobody took and frees its places. False when it was over already, e.g. because it has just been paid.
create or replace function events.end_waitlist_offer(p_entry_id uuid, p_state text default 'lapsed')
returns boolean
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_entry events.waitlist_entries%rowtype;
begin
  perform 1 from events.events e where e.id = (select w.event_id from events.waitlist_entries w where w.id = p_entry_id) for update;
  select * into v_entry from events.waitlist_entries w where w.id = p_entry_id for update;
  if v_entry.state is distinct from 'offered' then
    return false;
  end if;
  perform events.move_places(v_entry.event_id, v_entry.ticket_id, -v_entry.quantity);
  update events.waitlist_entries w
    set state = p_state, offer_until = null, pay_until = null, pay_channel = null, pay_ref = null
    where w.id = p_entry_id;
  return true;
end;
$$;

-- Books a guest off the list. One order per entry, however often it's called. Raises WAITLIST_SOLD_OUT when there's no room,
-- which leaves the guest exactly where they were.
create or replace function events.book_waitlist_entry(p_entry_id uuid, p_price numeric, p_key text default null, p_intent text default null)
returns table (ok boolean, order_id uuid, sold integer, created boolean)
language plpgsql
security definer
set search_path = events, public
as $$
#variable_conflict use_column
declare
  v_event events.events%rowtype;
  v_entry events.waitlist_entries%rowtype;
  v_guest events.registrations%rowtype;
  v_result record;
begin
  select e.* into v_event from events.events e where e.id = (select w.event_id from events.waitlist_entries w where w.id = p_entry_id) for update;
  select * into v_entry from events.waitlist_entries w where w.id = p_entry_id for update;
  if v_entry.id is null then
    raise exception 'WAITLIST_GONE' using errcode = 'P0002';
  end if;
  if v_entry.order_id is not null then
    -- A second payment must not pass as the first one's order, or the guest would pay twice for one place.
    if p_key is not null and not exists (select 1 from events.event_orders o where o.id = v_entry.order_id and o.stripe_session_id = p_key) then
      raise exception 'WAITLIST_GONE' using errcode = 'P0002';
    end if;
    return query select true, v_entry.order_id, v_event.sold, false;
    return;
  end if;
  select * into v_guest from events.registrations r where r.id = v_entry.registration_id;
  if v_entry.state = 'left' or v_guest.status <> 'Waitlisted' or v_guest.deleted_at is not null then
    raise exception 'WAITLIST_GONE' using errcode = 'P0002';
  end if;

  if v_entry.state = 'offered' then
    perform events.move_places(v_event.id, v_entry.ticket_id, -v_entry.quantity);
  end if;
  select b.* into v_result from events.buy_ticket(
    p_event_id => v_event.id, p_name => v_guest.name, p_email => v_guest.email, p_ticket => v_entry.ticket_name,
    p_price => coalesce(p_price, 0), p_qty => v_entry.quantity,
    p_meta => jsonb_strip_nulls(jsonb_build_object('tierId', nullif(v_entry.ticket_id, ''), 'waitlistEntry', v_entry.id)),
    p_stripe_session_id => p_key, p_stripe_payment_intent_id => p_intent, p_tier_id => nullif(v_entry.ticket_id, '')) b;
  if not coalesce(v_result.ok, false) then
    raise exception 'WAITLIST_SOLD_OUT' using errcode = 'P0001';
  end if;

  -- A held card is charged after this, so its entry stays 'taking' until the app says it was: the timer finishes a run that stopped.
  update events.waitlist_entries w
    set state = case when v_entry.state = 'taking' then 'taking' else 'booked' end,
        order_id = v_result.order_id, offer_until = null, pay_until = null, note = null
    where w.id = p_entry_id;
  update events.registrations r set status = 'Confirmed', waitlist_position = null where r.id = v_entry.registration_id;
  return query select true, v_result.order_id, v_result.sold, true;
end;
$$;

-- Takes back a booking whose card couldn't be charged; the guest is waiting again in their old place.
create or replace function events.unbook_waitlist_entry(p_entry_id uuid, p_key text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_entry events.waitlist_entries%rowtype;
  v_ours boolean;
begin
  perform events.cancel_unpaid_order(p_key);
  select * into v_entry from events.waitlist_entries w where w.id = p_entry_id for update;
  v_ours := v_entry.order_id is null or exists (select 1 from events.event_orders o where o.id = v_entry.order_id and o.stripe_session_id = p_key);
  if v_entry.id is null or not v_ours or v_entry.state in ('offered', 'left') then
    return;
  end if;
  update events.waitlist_entries w
    set state = 'waiting', order_id = null, pay_channel = null, pay_ref = null, amount = null, hold_until = null, note = p_note
    where w.id = p_entry_id;
  if v_entry.order_id is not null then
    update events.registrations r set status = 'Waitlisted', waitlist_position = v_entry.line_position
      where r.id = v_entry.registration_id and r.status = 'Confirmed';
  end if;
end;
$$;

-- The timer ------------------------------------------------------------------

-- Events whose waiting list has something to do right now: a hold or offer that ended, a guest who left another way,
-- a charge that stopped halfway, a place that opened up, or someone who moved into the range that may hold a card.
create or replace function events.waitlist_due()
returns setof uuid
language sql
stable
security definer
set search_path = events, public
as $$
  select distinct w.event_id
    from events.waitlist_entries w
    join events.events e on e.id = w.event_id
    join events.registrations r on r.id = w.registration_id
    cross join lateral (select
      coalesce(e.metadata#>>'{waitlistRules,cardHolds}', '') = 'true' as holds,
      coalesce(e.metadata#>>'{waitlistRules,autoPromote}', '') = 'true' as auto,
      r.status = 'Waitlisted' and r.deleted_at is null and e.deleted_at is null and e.status is distinct from 'Ended' as here
    ) x
    where w.state in ('waiting', 'held', 'taking', 'offered') and (
      (w.state in ('held', 'offered') and not x.here)
      or (w.state = 'held' and (w.hold_until <= now() or not x.holds))
      or (w.state = 'taking' and w.updated_at < now() - interval '5 minutes')
      or (w.state = 'offered' and greatest(w.offer_until, w.pay_until) <= now())
      or (x.here and e.status is distinct from 'Draft' and e.status is distinct from 'Sold out'
          and (w.state = 'held' or (w.state = 'waiting' and x.auto))
          and coalesce(events.places_left(e, w.ticket_id), 2147483647) >= w.quantity)
      or (x.here and x.holds and w.state = 'waiting' and w.invited_at is null
          and (select l.place from events.waitlist_line(w.event_id) l where l.registration_id = r.id)
              <= case when e.metadata#>>'{waitlistRules,holdFirst}' ~ '^\d{1,6}$' then (e.metadata#>>'{waitlistRules,holdFirst}')::integer else 10 end)
    );
$$;

-- Wakes the app only when there's work. Same address and secret as the push sender.
create or replace function events.waitlist_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v events_push.runtime;
begin
  select * into v from events_push.runtime where id;
  if v.paused or coalesce(v.base_url, '') = '' or coalesce(v.secret, '') = '' or not exists (select 1 from events.waitlist_due()) then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v.base_url, '/') || '/api/internal/waitlist/run',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v.secret),
    timeout_milliseconds := 60000
  );
end;
$$;

revoke all on function
  events.places_left(events.events, text), events.move_places(uuid, text, integer), events.free_places(uuid, uuid[]),
  events.cancel_unpaid_order(text), events.restock_order(uuid, text), events.waitlist_line(uuid),
  events.join_waitlist(uuid, text, text, integer, text, text), events.offer_waitlist_place(uuid, timestamptz),
  events.end_waitlist_offer(uuid, text), events.book_waitlist_entry(uuid, numeric, text, text),
  events.unbook_waitlist_entry(uuid, text, text), events.waitlist_due(), events.waitlist_kick()
  from public, anon, authenticated;
grant execute on function
  events.places_left(events.events, text), events.move_places(uuid, text, integer), events.free_places(uuid, uuid[]),
  events.cancel_unpaid_order(text), events.restock_order(uuid, text), events.waitlist_line(uuid),
  events.join_waitlist(uuid, text, text, integer, text, text), events.offer_waitlist_place(uuid, timestamptz),
  events.end_waitlist_offer(uuid, text), events.book_waitlist_entry(uuid, numeric, text, text),
  events.unbook_waitlist_entry(uuid, text, text), events.waitlist_due()
  to service_role;
-- The dashboard cancels orders itself, so members may restock their own project's.
grant execute on function events.restock_order(uuid, text) to authenticated;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'events-waitlist';
    perform cron.schedule('events-waitlist', '* * * * *', 'select events.waitlist_kick()');
  end if;
end $$;

-- @down
-- cancel_unpaid_order keeps working on its own, so free_places stays.
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'events-waitlist';
  end if;
end $$;
drop function if exists events.waitlist_kick();
drop function if exists events.waitlist_due();
drop function if exists events.unbook_waitlist_entry(uuid, text, text);
drop function if exists events.book_waitlist_entry(uuid, numeric, text, text);
drop function if exists events.end_waitlist_offer(uuid, text);
drop function if exists events.offer_waitlist_place(uuid, timestamptz);
drop function if exists events.join_waitlist(uuid, text, text, integer, text, text);
drop function if exists events.waitlist_line(uuid);
drop function if exists events.restock_order(uuid, text);
drop function if exists events.move_places(uuid, text, integer);
drop function if exists events.places_left(events.events, text);
drop table if exists events.waitlist_entries;

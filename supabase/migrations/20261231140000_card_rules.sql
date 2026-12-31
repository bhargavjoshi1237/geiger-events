-- @up
-- Card rules (3D Secure, accepted cards, address and security code checks) for ticket checkout, per project with a
-- per-event override. Service role only: the rules say which checks are off, so they never reach a public page.
-- Also cancel_unpaid_order, for a held card that couldn't be charged after its tickets were booked, and
-- event_orders.followed_up_at, so a paid order's emails and registration go out once, whichever run gets there.

alter table events.payment_settings add column if not exists card_rules jsonb not null default '{}'::jsonb;

-- A row means the event has its own rules; without one it follows its project.
create table if not exists events.event_card_rules (
  event_id uuid primary key references events.events(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  card_rules jsonb not null default '{}'::jsonb,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists event_card_rules_project_idx on events.event_card_rules (project_id);

drop trigger if exists event_card_rules_touch on events.event_card_rules;
create trigger event_card_rules_touch
  before update on events.event_card_rules
  for each row execute function events.touch_updated_at();

alter table events.event_card_rules enable row level security;
revoke all on events.event_card_rules from anon, authenticated;
grant all on events.event_card_rules to service_role;

-- Orders from before this count as done; only new ones start empty.
alter table events.event_orders add column if not exists followed_up_at timestamptz default now();
alter table events.event_orders alter column followed_up_at drop default;

-- Undoes a booking whose card was never charged: the tickets, time slot, seats, booths and revenue go back.
-- Returns how many orders it cancelled; 0 when there is nothing left to undo, so it can run any number of times.
create or replace function events.cancel_unpaid_order(p_stripe_session_id text)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_order events.event_orders%rowtype;
  v_meta jsonb;
  v_ids uuid[];
  v_qty integer;
  v_total numeric;
  v_items jsonb;
  v_item jsonb;
  v_times integer := 1;
  v_places integer := 0;
  v_count integer;
  v_slot text;
begin
  select * into v_order from events.event_orders o where o.stripe_session_id = p_stripe_session_id;
  if not found then
    return 0;
  end if;

  -- The same lock buy_ticket takes, so the counters can't move underneath.
  select e.metadata into v_meta from events.events e where e.id = v_order.event_id for update;

  -- A group booking is one order per attendee, and only the first of them carries the session.
  with cancelled as (
    update events.event_orders o
      set status = 'cancelled', cancelled_at = now()
      where o.event_id = v_order.event_id
        and o.cancelled_at is null
        and (o.id = v_order.id or o.metadata->'group'->>'id' = v_order.metadata->'group'->>'id')
      returning o.id, o.project_id, o.quantity, o.total
  ), logged as (
    insert into events.order_events (order_id, project_id, type, summary)
      select c.id, c.project_id, 'cancelled', 'The card couldn''t be charged, so the tickets went back on sale' from cancelled c
  )
  select array_agg(c.id), sum(c.quantity)::integer, sum(c.total) into v_ids, v_qty, v_total from cancelled c;
  if v_ids is null then
    return 0;
  end if;

  -- Deleted rather than released: standing places are counted from every seat an order has had.
  delete from events.seat_assignments a where a.order_id = any(v_ids);
  delete from events.booth_assignments a where a.order_id = any(v_ids);

  -- The same tickets buy_ticket counted: a bundle's items, a mixed order's lines, or the one ticket type.
  if jsonb_typeof(v_order.metadata->'bundle'->'items') = 'array' then
    v_items := v_order.metadata->'bundle'->'items';
    v_times := v_qty;
  elsif jsonb_typeof(v_order.metadata->'lines') = 'array' then
    v_items := v_order.metadata->'lines';
  else
    v_items := jsonb_build_array(jsonb_build_object('ticketId', v_order.metadata->>'tierId', 'qty', v_qty));
  end if;

  v_meta := coalesce(v_meta, '{}'::jsonb);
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
      to_jsonb(greatest(0, (v_meta->'slotsSold'->>v_slot)::integer - v_qty)));
  end if;

  update events.events e
    set sold = greatest(0, e.sold - v_places),
        revenue = greatest(0, e.revenue - coalesce(v_total, 0)),
        metadata = v_meta
    where e.id = v_order.event_id;

  return cardinality(v_ids);
end;
$$;

revoke all on function events.cancel_unpaid_order(text) from public, anon, authenticated;
grant execute on function events.cancel_unpaid_order(text) to service_role;

-- @down
drop function if exists events.cancel_unpaid_order(text);
alter table events.event_orders drop column if exists followed_up_at;
drop table if exists events.event_card_rules;
alter table events.payment_settings drop column if exists card_rules;

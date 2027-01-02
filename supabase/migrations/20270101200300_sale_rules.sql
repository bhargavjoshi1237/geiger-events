-- @up
-- Ticket sales follow the project's ticket settings, record exactly what was charged, and give their stock back when cancelled.
-- Push this before the app version that uses it.
-- Changes: events.buy_ticket (20261223130000), cancel_unpaid_order and restock_order (20261231160000).

-- 1. Stock that went back on sale ----------------------------------------------
-- One trigger gives an order's places back, however it was closed, and stock_returned_at records it, so they can't go back twice.
alter table events.event_orders add column if not exists stock_returned_at timestamptz;
-- Set before a full refund when the organiser doesn't want the tickets on sale again.
alter table events.event_orders add column if not exists keep_places boolean not null default false;
-- Until when a place offered to a waiting guest is theirs; buy_ticket leaves it alone.
alter table events.registrations add column if not exists claim_expires_at timestamptz;
-- Orders whose places 20261231160000 already gave back. The triggers stay out of it: nothing happened to these orders, and the checks they
-- leave waiting until the end would stop the index further down.
alter table events.event_orders disable trigger user;
update events.event_orders set stock_returned_at = coalesce(cancelled_at, updated_at, now()) where metadata ? 'placesFreed' and stock_returned_at is null;
alter table events.event_orders enable trigger user;

create or replace function events.order_closed(p_status text, p_cancelled timestamptz, p_total numeric, p_refunded numeric)
returns boolean language sql immutable set search_path = '' as $$
  select p_cancelled is not null or coalesce(p_status, '') in ('cancelled', 'refunded') or (coalesce(p_total, 0) > 0 and coalesce(p_refunded, 0) >= p_total);
$$;

-- The tickets one order took off sale: [ticket id, count].
create or replace function events.order_tickets(p_meta jsonb, p_qty integer)
returns table (ticket_id text, qty integer)
language sql immutable set search_path = '' as $$
  select l.val->>'ticketId', greatest(1, coalesce((l.val->>'qty')::integer, 1))
    from jsonb_array_elements(case when jsonb_typeof(p_meta->'lines') = 'array' then p_meta->'lines' else '[]'::jsonb end) l(val)
  union all
  select b.val->>'ticketId', greatest(1, coalesce((b.val->>'qty')::integer, 1)) * p_qty
    from jsonb_array_elements(case when jsonb_typeof(p_meta#>'{bundle,items}') = 'array' then p_meta#>'{bundle,items}' else '[]'::jsonb end) b(val)
    where jsonb_typeof(p_meta->'lines') is distinct from 'array'
  union all
  select p_meta->>'tierId', p_qty
    where coalesce(p_meta->>'tierId', '') <> '' and jsonb_typeof(p_meta->'lines') is distinct from 'array' and p_meta->'bundle' is null;
$$;
revoke all on function events.order_tickets(jsonb, integer) from public, anon, authenticated;

-- Moves an order's tickets and time slot off sale (1) or back on sale (-1), and lets its seats and booths go. Returns the number of places.
-- The caller holds the order; the event is locked after it, as a refund does.
create or replace function events.move_order_places(p_order events.event_orders, p_sign integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_event events.events;
  v_sold jsonb;
  v_slots jsonb;
  v_slot text := p_order.metadata#>>'{slot,id}';
  v_count integer := 0;
  v_row record;
begin
  select * into v_event from events.events e where e.id = p_order.event_id for update;
  if not found then
    return 0;
  end if;
  if p_sign = -1 then
    update events.seat_assignments set released_at = now() where order_id = p_order.id and released_at is null;
    update events.booth_assignments set released_at = now() where order_id = p_order.id and released_at is null;
  end if;
  v_sold := coalesce(v_event.metadata->'ticketSold', '{}'::jsonb);
  for v_row in select t.ticket_id, t.qty from events.order_tickets(p_order.metadata, p_order.quantity) t
  loop
    v_count := v_count + v_row.qty;
    if v_row.ticket_id is not null then
      v_sold := v_sold || jsonb_build_object(v_row.ticket_id, greatest(0, coalesce((v_sold->>v_row.ticket_id)::integer, 0) + p_sign * v_row.qty));
    end if;
  end loop;
  if v_count = 0 then
    v_count := p_order.quantity;
  end if;
  v_slots := coalesce(v_event.metadata->'slotsSold', '{}'::jsonb);
  if coalesce(v_slot, '') <> '' then
    v_slots := v_slots || jsonb_build_object(v_slot, greatest(0, coalesce((v_slots->>v_slot)::integer, 0) + p_sign * p_order.quantity));
  end if;
  update events.events e
    set sold = greatest(0, coalesce(e.sold, 0) + p_sign * v_count),
        metadata = coalesce(e.metadata, '{}'::jsonb) || jsonb_build_object('ticketSold', v_sold, 'slotsSold', v_slots)
    where e.id = p_order.event_id;
  return v_count;
end;
$$;
revoke all on function events.move_order_places(events.event_orders, integer) from public, anon, authenticated;

create or replace function events.log_restock(p_order events.event_orders, p_places integer, p_actor text default '')
returns void language sql security definer set search_path = '' as $$
  insert into events.order_events (order_id, project_id, type, summary, actor)
    select p_order.id, p_order.project_id, 'restocked', case when p_places = 1 then '1 ticket went back on sale' else p_places || ' tickets went back on sale' end, coalesce(p_actor, '')
    where p_places > 0;
$$;
revoke all on function events.log_restock(events.event_orders, integer, text) from public, anon, authenticated;

-- A cancelled or fully refunded order gives its places back once; one that is reopened takes them again.
-- Kept places stay off sale after a refund, until the order is cancelled too.
create or replace function events.return_order_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_was boolean := events.order_closed(old.status, old.cancelled_at, old.total, old.refunded_total) and (not old.keep_places or old.cancelled_at is not null);
  v_is boolean := events.order_closed(new.status, new.cancelled_at, new.total, new.refunded_total) and (not new.keep_places or new.cancelled_at is not null);
begin
  if v_is and not v_was and old.stock_returned_at is null and new.stock_returned_at is null then
    new.stock_returned_at := now();
    perform events.log_restock(old, events.move_order_places(old, -1));
  elsif v_was and not v_is and old.stock_returned_at is not null then
    new.stock_returned_at := null;
    perform events.move_order_places(old, 1);
  end if;
  return new;
end;
$$;
revoke all on function events.return_order_stock() from public, anon, authenticated;
drop trigger if exists event_orders_return_stock on events.event_orders;
create trigger event_orders_return_stock before update of status, cancelled_at, refunded_total, total, keep_places on events.event_orders
  for each row execute function events.return_order_stock();

-- A deleted order does the same, unless it had given them back. Deleting the whole event finds no event, and nothing moves.
create or replace function events.return_deleted_order_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.stock_returned_at is null then
    perform events.move_order_places(old, -1);
  end if;
  return old;
end;
$$;
revoke all on function events.return_deleted_order_stock() from public, anon, authenticated;
drop trigger if exists event_orders_return_deleted on events.event_orders;
create trigger event_orders_return_deleted before delete on events.event_orders
  for each row execute function events.return_deleted_order_stock();

-- Puts a cancelled or fully refunded order's places back on sale if they aren't yet, such as one closed before this file or whose places were kept.
-- Returns how many places the order has given back, 0 while it is open, so calling it again is harmless.
create or replace function events.restock_order(p_order_id uuid, p_actor text default '')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order events.event_orders;
  v_places integer;
begin
  select * into v_order from events.event_orders o where o.id = p_order_id for update;
  if not found then
    return 0;
  end if;
  perform events.require_project_access(v_order.project_id);
  if not events.order_closed(v_order.status, v_order.cancelled_at, v_order.total, v_order.refunded_total) then
    return 0;
  end if;
  if v_order.stock_returned_at is null then
    update events.event_orders o set stock_returned_at = now(), keep_places = false where o.id = p_order_id;
    v_places := events.move_order_places(v_order, -1);
    perform events.log_restock(v_order, v_places, p_actor);
    return v_places;
  end if;
  -- The trigger can't know who closed the order.
  update events.order_events set actor = p_actor where order_id = p_order_id and type = 'restocked' and actor = '' and coalesce(p_actor, '') <> '';
  return coalesce(nullif((select sum(t.qty)::integer from events.order_tickets(v_order.metadata, v_order.quantity) t), 0), v_order.quantity);
end;
$$;
revoke all on function events.restock_order(uuid, text) from public, anon;
grant execute on function events.restock_order(uuid, text) to authenticated, service_role;

-- Takes back a booking whose card was never charged. As in 20261231160000, with the places given back by the trigger.
create or replace function events.cancel_unpaid_order(p_stripe_session_id text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order events.event_orders;
  v_ids uuid[];
  v_total numeric;
begin
  select * into v_order from events.event_orders o where o.stripe_session_id = p_stripe_session_id;
  if not found then
    return 0;
  end if;

  -- A group booking is one order per attendee, and only the first of them carries the session.
  select array_agg(o.id), sum(o.total) into v_ids, v_total from (
    select x.id, x.total from events.event_orders x
      where x.event_id = v_order.event_id and x.cancelled_at is null
        and (x.id = v_order.id or x.metadata->'group'->>'id' = v_order.metadata->'group'->>'id')
      order by x.id for update) o;
  if v_ids is null then
    return 0;
  end if;

  update events.event_orders o set status = 'cancelled', cancelled_at = now() where o.id = any (v_ids);
  insert into events.order_events (order_id, project_id, type, summary)
    select o.id, o.project_id, 'cancelled', 'The card couldn''t be charged, so the order was cancelled' from events.event_orders o where o.id = any (v_ids);
  -- Deleted rather than released: nobody ever had these seats.
  delete from events.seat_assignments a where a.order_id = any (v_ids);
  delete from events.booth_assignments a where a.order_id = any (v_ids);
  update events.events e set revenue = greatest(0, e.revenue - coalesce(v_total, 0)) where e.id = v_order.event_id;

  -- The guest never had a ticket, and the checkout or the waiting list tells them about the card itself.
  if to_regclass('events.guest_emails') is not null then
    update events.guest_emails g set status = 'skipped', last_error = 'the card was never charged', updated_at = now()
      where g.status = 'queued' and g.dedupe_key = any (select 'order_cancelled:' || x.id::text from unnest(v_ids) x(id));
  end if;
  return cardinality(v_ids);
end;
$$;
revoke all on function events.cancel_unpaid_order(text) from public, anon, authenticated;
grant execute on function events.cancel_unpaid_order(text) to service_role;
-- The counting it did is in move_order_places now.
drop function if exists events.free_places(uuid, uuid[]);

-- Orders whose stock went back no longer count as seated sales, so standing places stay right.
create or replace function events.standing_places_left(p_event_id uuid, p_ticket_id text)
returns integer
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_meta jsonb;
  v_map uuid;
  v_places bigint;
  v_seated bigint;
begin
  if p_ticket_id is null then
    return null;
  end if;

  select e.metadata into v_meta from events.events e where e.id = p_event_id;
  v_map := nullif(v_meta->'seating'->>'seatMapId', '')::uuid;
  if v_map is null then
    return null;
  end if;

  select sum(greatest(0, s.capacity)) into v_places
    from events.seat_map_sections s
    where s.seat_map_id = v_map and s.kind = 'ga'
      and v_meta->'seating'->'sectionTiers'->>(s.id::text) = p_ticket_id;
  if coalesce(v_places, 0) = 0 then
    return null;
  end if;

  select coalesce(sum(coalesce(
      (select sum((l.val->>'qty')::integer) from jsonb_array_elements(case when jsonb_typeof(o.metadata->'lines') = 'array' then o.metadata->'lines' else '[]'::jsonb end) l(val)
        where l.val->>'ticketId' = p_ticket_id),
      (o.metadata->'group'->>'size')::integer, o.quantity)), 0) into v_seated
    from events.event_orders o
    where o.stock_returned_at is null and o.id in (
      select a.order_id from events.seat_assignments a
        where a.event_id = p_event_id and a.ticket_id = p_ticket_id
          and a.status = 'sold' and a.order_id is not null);

  return greatest(0, v_places - greatest(0,
    coalesce((v_meta->'ticketSold'->>p_ticket_id)::integer, 0) - v_seated))::integer;
end;
$$;

-- 2. Add-ons with a limit --------------------------------------------------------
-- How many of an add-on can still be sold: the event's own cap or the stock allocated to it, whichever is lower. Null means no limit.
create or replace function events.addon_left(p_event uuid, p_meta jsonb, p_id text)
returns integer language sql stable security definer set search_path = '' as $$
  select greatest(0, l.cap - (
      select coalesce(sum(greatest(1, coalesce((a.val->>'quantity')::integer, 1)) * o.quantity), 0)
        from events.event_orders o, jsonb_array_elements(case when jsonb_typeof(o.metadata->'purchasables') = 'array' then o.metadata->'purchasables' else '[]'::jsonb end) a(val)
        where o.event_id = p_event and a.val->>'id' = p_id
          and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)))::integer
    from jsonb_array_elements(case when jsonb_typeof(p_meta->'purchasables') = 'array' then p_meta->'purchasables' else '[]'::jsonb end) p(val)
    cross join lateral (select least(
        case when coalesce(p.val->>'stock', '') ~ '^[0-9]+(\.[0-9]+)?$' and (p.val->>'stock')::numeric > 0 then floor((p.val->>'stock')::numeric) end,
        (select floor(a.planned_qty / coalesce(nullif(a.qty_per_attendee, 0), 1)) from events.inventory_allocations a
          where a.id::text = p.val->>'inventoryAllocationId' and a.deleted_at is null and a.planned_qty > 0)) as cap) l
    where p.val->>'id' = p_id and l.cap is not null
    limit 1;
$$;
revoke all on function events.addon_left(uuid, jsonb, text) from public, anon, authenticated;

-- 3. The project's ticket settings for one event ----------------------------------
-- lib/events/sale_defaults.js puts these on the event. Codes, notes and account ids only go to the server (p_secrets).
create or replace function events.sale_defaults(p_event events.events, p_secrets boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'settings', coalesce((
      select jsonb_object_agg(s.module, case s.module
          when 'tax' then (s.config - 'byEvent') || jsonb_build_object('rateIds', s.config->'byEvent'->(p_event.id::text))
          else s.config - 'note' end)
        from events.ticketing_settings s
        where s.project_id = p_event.project_id and jsonb_typeof(s.config) = 'object'
          and (s.module in ('earlybird', 'donation', 'access_code', 'group_purchase', 'reserved_seating', 'refund', 'payment_plan', 'transfer', 'tax', 'currency')
            or (p_secrets and s.module = 'orders'))), '{}'::jsonb),
    'records', coalesce((
      select jsonb_object_agg(g.module, g.list) from (
        select r.module, jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'config', case
            when r.module = 'ticket_type' and not p_secrets then r.config || jsonb_build_object('accessCode', jsonb_build_object(
              'enabled', coalesce(r.config#>>'{accessCode,enabled}', 'false') = 'true', 'hasCode', btrim(coalesce(r.config#>>'{accessCode,code}', '')) <> ''))
            when r.module = 'currency' then r.config - 'stripeAccount'
            else r.config end) order by r.created_at) as list
          from events.ticketing_records r
          where r.project_id = p_event.project_id and r.deleted_at is null
            and case
              when r.module = 'ticket_type' then exists (
                select 1 from jsonb_array_elements(case when jsonb_typeof(p_event.metadata->'tickets') = 'array' then p_event.metadata->'tickets' else '[]'::jsonb end) t(val)
                  where t.val->>'ticketTypeId' = r.id::text)
              when r.module not in ('bundle', 'pricing_rule', 'order_policy', 'resale_rule', 'currency', 'invoice_profile') or not r.active then false
              when r.module = 'invoice_profile' and not p_secrets then false
              -- What the event attached itself wins; without a choice, bundles and currencies all count and the rest need to be the default.
              when jsonb_typeof(p_event.metadata->'attached'->r.module) = 'array' and jsonb_array_length(p_event.metadata->'attached'->r.module) > 0
                then (p_event.metadata->'attached'->r.module) ? r.id::text
              else r.module in ('bundle', 'currency') or coalesce(r.config->>'isDefault', 'false') = 'true' end
          group by r.module) g), '{}'::jsonb),
    'packagesOn', exists (select 1 from events.project_addons a
      where a.project_id = p_event.project_id and a.addon_id = 'packages' and a.enabled and a.deleted_at is null),
    'addonsLeft', coalesce((
      select jsonb_object_agg(x.id, x.places) from (
        select p.val->>'id' as id, events.addon_left(p_event.id, p_event.metadata, p.val->>'id') as places
          from jsonb_array_elements(case when jsonb_typeof(p_event.metadata->'purchasables') = 'array' then p_event.metadata->'purchasables' else '[]'::jsonb end) p(val)
          where coalesce(p.val->>'id', '') <> '') x
        where x.places is not null), '{}'::jsonb));
$$;
revoke all on function events.sale_defaults(events.events, boolean) from public, anon, authenticated;

-- The server's copy, codes included.
create or replace function events.sale_rules(p_event_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select events.sale_defaults(e, true) from events.events e where e.id = p_event_id and e.deleted_at is null;
$$;
revoke all on function events.sale_rules(uuid) from public, anon, authenticated;
grant execute on function events.sale_rules(uuid) to service_role;

-- The event page and its neighbours carry the public copy next to the event.
create or replace function events.public_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select case events.event_page_lock(e.visibility, e.metadata)
    when '' then events.public_event_json(e) || jsonb_build_object('sale_defaults', events.sale_defaults(e))
    else jsonb_build_object('id', e.id, 'locked', events.event_page_lock(e.visibility, e.metadata))
  end
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
revoke all on function events.public_event(uuid) from public;
grant execute on function events.public_event(uuid) to anon, authenticated, service_role;

create or replace function events.unlocked_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select events.public_event_json(e) || jsonb_build_object('sale_defaults', events.sale_defaults(e))
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
revoke all on function events.unlocked_event(uuid) from public, anon, authenticated;
grant execute on function events.unlocked_event(uuid) to service_role;

-- 4. Access codes -----------------------------------------------------------------
-- The event's own codes and the ones on its ticket types; capitals matter only when the project says so.
create or replace function events.public_event_access_code(p_event_id uuid, p_code text)
returns table (ok boolean, code text, ticket_ids jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_event events.events;
  v_exact boolean;
  v_ids jsonb;
begin
  if btrim(coalesce(p_code, '')) <> '' then
    select * into v_event from events.events e where e.id = p_event_id and e.deleted_at is null;
  end if;
  if v_event.id is null then
    return query select false, null::text, '[]'::jsonb; return;
  end if;
  select coalesce(s.config->>'caseSensitive', 'false') = 'true' into v_exact
    from events.ticketing_settings s where s.project_id = v_event.project_id and s.module = 'access_code';

  select jsonb_agg(distinct f.ticket) into v_ids from (
    select i.val #>> '{}' as ticket, ac.val->>'code' as code
      from jsonb_array_elements(case when jsonb_typeof(v_event.metadata->'accessCodes') = 'array' then v_event.metadata->'accessCodes' else '[]'::jsonb end) ac(val)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(ac.val->'ticketIds') = 'array' then ac.val->'ticketIds' else '[]'::jsonb end) i(val)
      where coalesce(v_event.metadata#>>'{ticketRules,accessCode}', 'false') = 'true'
    union all
    select t.val->>'id', r.config#>>'{accessCode,code}'
      from jsonb_array_elements(case when jsonb_typeof(v_event.metadata->'tickets') = 'array' then v_event.metadata->'tickets' else '[]'::jsonb end) t(val)
      join events.ticketing_records r on r.id::text = t.val->>'ticketTypeId' and r.module = 'ticket_type' and r.deleted_at is null
      where coalesce(r.config#>>'{accessCode,enabled}', 'false') = 'true'
  ) f
  where btrim(coalesce(f.code, '')) <> ''
    and case when coalesce(v_exact, false) then btrim(f.code) = btrim(p_code) else upper(btrim(f.code)) = upper(btrim(p_code)) end;

  if v_ids is null then
    return query select false, null::text, '[]'::jsonb; return;
  end if;
  return query select true, btrim(p_code), v_ids;
end;
$$;
revoke all on function events.public_event_access_code(uuid, text) from public;
grant execute on function events.public_event_access_code(uuid, text) to anon, authenticated, service_role;

-- 5. Booking ------------------------------------------------------------------------
-- buy_ticket as in 20261223130000, plus: the server's quote is what the order records, and add-on limits are checked under the lock.
create or replace function events.buy_ticket(
  p_event_id uuid,
  p_name text,
  p_email text,
  p_ticket text,
  p_price numeric,
  p_qty integer,
  p_addons numeric default 0,
  p_meta jsonb default '{}'::jsonb,
  p_stripe_session_id text default null,
  p_stripe_payment_intent_id text default null,
  p_tier_id text default null,
  p_slot_id text default null,
  p_discount_code text default null,
  p_donation numeric default 0,
  p_bundle_id text default null,
  p_attendees jsonb default null,
  p_access_code text default null
)
returns table (ok boolean, order_id uuid, sold integer, capacity integer, remaining integer, created boolean)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_sold integer;
  v_cap integer;
  v_meta jsonb;
  v_buffer integer;
  v_effcap integer;
  v_tier jsonb;
  v_tier_qty integer;
  v_tier_sold integer;
  v_tier_reserved integer;
  v_reserved_total integer := 0;
  v_slot jsonb;
  v_slot_cap integer;
  v_slot_sold integer;
  v_disc_id uuid;
  v_disc_base numeric;
  v_disc_amt numeric := 0;
  v_meta_out jsonb;
  v_total numeric;
  v_order uuid;
  v_project uuid;
  v_qty integer := greatest(1, coalesce(p_qty, 1));
  v_now timestamptz := now();
  v_eb_unit numeric := 0;
  v_unit numeric;
  v_ticket_subtotal numeric;
  v_donation numeric := greatest(0, coalesce(p_donation, 0));
  v_group jsonb;
  v_group_pct numeric;
  v_group_amt numeric := 0;
  v_att_count integer := 0;
  v_group_id text;
  v_att jsonb;
  v_ticket_total numeric;
  v_per numeric;
  v_i integer;
  v_att_email text;
  v_att_name text;
  v_att_total numeric;
  v_first uuid;
  v_bundle jsonb;
  v_item jsonb;
  v_item_ticket jsonb;
  v_item_qty integer;
  v_bundle_price numeric := 0;
  v_seat_count integer;
  v_gated boolean;
  v_code_ok boolean;
  v_disc_ok boolean := false;
  v_disc_type text;
  v_disc_value numeric;
  v_disc_per text;
  v_disc_rule_id text;
  v_disc_rule_label text;
  v_disc_matched boolean := false;
  v_disc_reason text;
  -- Batched releases.
  v_rel_unlocked integer;
  v_rel_soldout jsonb;
  v_rel_releases jsonb;
  v_rel_sold integer;
  v_rel_left integer;
  v_rel_idx integer;
  v_rel_n integer;
  v_rel_r jsonb;
  v_rel_cap integer;
  v_rel_take integer;
  v_rel_id text;
  v_standing integer;
  -- A mixed order's lines [{ ticketId, name, qty, price, seatIds }], and how often each item of v_bundle counts.
  v_lines jsonb;
  v_times integer := 1;
  v_line jsonb;
  v_line_qty integer;
  v_line_off numeric;
  v_lines_out jsonb := '[]'::jsonb;
  -- What the server priced and charged: { total, unit, record, rows, bundle, unlocked }.
  v_quote jsonb := case when jsonb_typeof(p_meta->'quote') = 'object' then p_meta->'quote' end;
  v_addon jsonb;
  v_addon_qty integer;
  v_claimed integer := 0;
begin
  p_meta := coalesce(p_meta, '{}'::jsonb) - 'quote';
  if jsonb_typeof(p_meta->'lines') = 'array' and jsonb_array_length(p_meta->'lines') > 0 then
    v_lines := p_meta->'lines';
  end if;

  -- Idempotency: a return-trip that re-hits an existing session never re-books.
  if p_stripe_session_id is not null then
    select o.id into v_order from events.event_orders o
      where o.stripe_session_id = p_stripe_session_id;
    if found then
      select e.sold, e.capacity into v_sold, v_cap from events.events e where e.id = p_event_id;
      return query select true, v_order, v_sold, v_cap, greatest(0, coalesce(v_cap, 0) - coalesce(v_sold, 0)), false;
      return;
    end if;
  end if;

  select e.sold, e.capacity, e.project_id, e.metadata
    into v_sold, v_cap, v_project, v_meta
    from events.events e
    where e.id = p_event_id and e.deleted_at is null
    for update;
  if not found then
    return query select false, null::uuid, 0, 0, 0, false; return;
  end if;

  -- Reserved holds: total held across tickets reduces public availability.
  if coalesce((v_meta->'ticketRules'->>'reservedSeating')::boolean, false) and v_meta ? 'reserved' then
    select coalesce(sum(greatest(0, coalesce((r.value->>'qty')::integer, 0))), 0)
      into v_reserved_total
      from jsonb_each(v_meta->'reserved') as r(key, value);
  end if;

  -- Access-code gating: a hidden tier requires a matching code.
  if p_tier_id is not null and not coalesce((v_quote->>'unlocked')::boolean, false) and coalesce((v_meta->'ticketRules'->>'accessCode')::boolean, false) then
    select true into v_gated
      from jsonb_array_elements(coalesce(v_meta->'accessCodes', '[]'::jsonb)) ac(val)
      where ac.val->'ticketIds' ? p_tier_id limit 1;
    if coalesce(v_gated, false) then
      select true into v_code_ok
        from jsonb_array_elements(coalesce(v_meta->'accessCodes', '[]'::jsonb)) ac(val)
        where ac.val->'ticketIds' ? p_tier_id
          and upper(btrim(coalesce(ac.val->>'code', ''))) = upper(btrim(coalesce(p_access_code, '')))
        limit 1;
      if not coalesce(v_code_ok, false) then
        return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_cap, 0) - coalesce(v_sold, 0)), false;
        return;
      end if;
    end if;
  end if;

  -- Every gated ticket in a mixed order needs the code too.
  if v_lines is not null and not coalesce((v_quote->>'unlocked')::boolean, false) and coalesce((v_meta->'ticketRules'->>'accessCode')::boolean, false) then
    if exists (
      select 1 from jsonb_array_elements(v_lines) l(val)
      where exists (select 1 from jsonb_array_elements(coalesce(v_meta->'accessCodes', '[]'::jsonb)) ac(val)
                     where ac.val->'ticketIds' ? (l.val->>'ticketId'))
        and not exists (select 1 from jsonb_array_elements(coalesce(v_meta->'accessCodes', '[]'::jsonb)) ac(val)
                         where ac.val->'ticketIds' ? (l.val->>'ticketId')
                           and upper(btrim(coalesce(ac.val->>'code', ''))) = upper(btrim(coalesce(p_access_code, ''))))) then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_cap, 0) - coalesce(v_sold, 0)), false;
      return;
    end if;
  end if;

  v_buffer := greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0));
  v_effcap := case when coalesce(v_cap, 0) > 0 then v_cap + v_buffer else 0 end;

  -- Seat count = tickets consumed from inventory. A bundle consumes the sum of
  -- its items × qty; otherwise it's the plain quantity.
  v_seat_count := v_qty;
  if p_bundle_id is not null then
    -- A project-wide bundle isn't on the event, so the quote carries what is in it.
    if jsonb_typeof(v_quote->'bundle') = 'object' then
      v_bundle := v_quote->'bundle';
    else
      select b.val into v_bundle
        from jsonb_array_elements(coalesce(v_meta->'bundles', '[]'::jsonb)) b(val)
        where b.val->>'id' = p_bundle_id limit 1;
    end if;
    if v_bundle is null then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_effcap, 0) - v_sold), false;
      return;
    end if;
    select coalesce(sum(greatest(1, coalesce((it.val->>'qty')::integer, 1))), 0) * v_qty
      into v_seat_count
      from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val);
    v_times := v_qty;
  elsif v_lines is not null then
    -- Lines take stock the way a bundle's items do, once each.
    v_bundle := jsonb_build_object('items', v_lines);
    if (select sum(greatest(1, coalesce((l.val->>'qty')::integer, 1))) from jsonb_array_elements(v_lines) l(val)) <> v_qty then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_effcap, 0) - v_sold), false;
      return;
    end if;
  end if;

  -- Places offered to somebody else from the waiting list are theirs until the offer ends.
  if v_effcap > 0 then
    select coalesce(sum(r.party_size), 0) into v_claimed from events.registrations r
      where r.event_id = p_event_id and r.deleted_at is null and r.status = 'Waitlisted' and r.claim_expires_at > v_now
        and lower(btrim(coalesce(r.email, ''))) <> lower(btrim(coalesce(p_email, '')));
  end if;

  -- Event capacity guard (reserved holds and claims reduce availability).
  if v_effcap > 0 and v_sold + v_seat_count + v_reserved_total + v_claimed > v_effcap then
    return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold - v_reserved_total - v_claimed), false;
    return;
  end if;

  -- Per-tier inventory (non-bundle): qty minus sold minus reserved.
  if p_tier_id is not null and p_bundle_id is null then
    select t.val into v_tier
      from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) as t(val)
      where t.val->>'id' = p_tier_id limit 1;
    if v_tier is not null then
      v_tier_qty := coalesce((v_tier->>'qty')::integer, 0);
      v_tier_sold := coalesce((v_meta->'ticketSold'->>p_tier_id)::integer, 0);
      v_tier_reserved := greatest(0, coalesce((v_meta->'reserved'->p_tier_id->>'qty')::integer, 0));
      if v_tier_qty > 0 and v_tier_sold + v_qty + v_tier_reserved > v_tier_qty then
        return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold), false;
        return;
      end if;
      -- Batched releases: only unlocked tranches count (FIFO fill).
      v_rel_soldout := coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb);
      v_rel_unlocked := events.unlocked_release_qty(
        v_tier->'releases', v_tier_sold, v_rel_soldout, v_now);
      if v_rel_unlocked is not null and v_rel_unlocked >= 0
         and v_tier_sold + v_qty > v_rel_unlocked then
        return query select false, null::uuid, v_sold, v_cap, greatest(0, v_rel_unlocked - v_tier_sold), false;
        return;
      end if;
    end if;
  end if;

  -- Per-item inventory for bundles and mixed orders: every included tier must have room.
  if v_bundle is not null then
    for v_item in select it.val from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
    loop
      select t.val into v_item_ticket
        from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
        where t.val->>'id' = v_item->>'ticketId' limit 1;
      if v_item_ticket is not null then
        v_tier_qty := coalesce((v_item_ticket->>'qty')::integer, 0);
        v_tier_sold := coalesce((v_meta->'ticketSold'->>(v_item->>'ticketId'))::integer, 0);
        v_item_qty := greatest(1, coalesce((v_item->>'qty')::integer, 1)) * v_times;
        v_tier_reserved := greatest(0, coalesce((v_meta->'reserved'->(v_item->>'ticketId')->>'qty')::integer, 0));
        if v_tier_qty > 0 and v_tier_sold + v_item_qty + v_tier_reserved > v_tier_qty then
          return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold), false;
          return;
        end if;
        v_rel_soldout := coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb);
        v_rel_unlocked := events.unlocked_release_qty(
          v_item_ticket->'releases', v_tier_sold, v_rel_soldout, v_now);
        if v_rel_unlocked is not null and v_rel_unlocked >= 0
           and v_tier_sold + v_item_qty > v_rel_unlocked then
          return query select false, null::uuid, v_sold, v_cap, greatest(0, v_rel_unlocked - v_tier_sold), false;
          return;
        end if;
      end if;
    end loop;
  end if;

  -- Standing places: a sale without chairs has to fit the zones its ticket opens. buy_seats sets seatCount.
  if not (coalesce(p_meta, '{}'::jsonb) ? 'seatCount') then
    if p_bundle_id is not null then
      select min(events.standing_places_left(p_event_id, w.ticket) - w.wanted) into v_standing
        from (
          select it.val->>'ticketId' as ticket,
                 sum(greatest(1, coalesce((it.val->>'qty')::integer, 1)))::integer * v_qty as wanted
            from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
            group by 1
        ) w;
    else
      v_standing := events.standing_places_left(p_event_id, p_tier_id) - v_qty;
    end if;
    -- Null means the ticket opens no zone with a capacity, so there is nothing to run out of.
    if v_standing < 0 then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold), false;
      return;
    end if;
  end if;

  -- Per-slot inventory.
  if p_slot_id is not null then
    select s.val into v_slot
      from jsonb_array_elements(coalesce(v_meta->'slots', '[]'::jsonb)) as s(val)
      where s.val->>'id' = p_slot_id limit 1;
    if v_slot is not null then
      v_slot_cap := coalesce((v_slot->>'capacity')::integer, 0);
      v_slot_sold := coalesce((v_meta->'slotsSold'->>p_slot_id)::integer, 0);
      if v_slot_cap > 0 and v_slot_sold + v_qty > v_slot_cap then
        return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold), false;
        return;
      end if;
    end if;
  end if;

  -- Add-ons with a limit: the event's own cap, and what is left of the stock item behind it.
  if jsonb_typeof(p_meta->'purchasables') = 'array' then
    for v_addon in select a.val from jsonb_array_elements(p_meta->'purchasables') a(val)
    loop
      v_addon_qty := greatest(1, coalesce((v_addon->>'quantity')::integer, 1)) * v_qty;
      if v_addon_qty > events.addon_left(p_event_id, v_meta, v_addon->>'id') then
        return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold), false;
        return;
      end if;
    end loop;
  end if;

  -- ---- Pricing --------------------------------------------------------------
  if p_bundle_id is not null then
    if coalesce(v_bundle->>'pricingMode', 'fixed') = 'sum' then
      select coalesce(sum(
               coalesce((t.val->>'price')::numeric, 0)
               * greatest(1, coalesce((it.val->>'qty')::integer, 1))), 0)
        into v_bundle_price
        from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
        left join lateral (
          select tv.val from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) tv(val)
          where tv.val->>'id' = it.val->>'ticketId' limit 1
        ) t on true;
    else
      v_bundle_price := coalesce((v_bundle->>'price')::numeric, 0);
    end if;
    v_unit := v_bundle_price;
    v_ticket_subtotal := v_bundle_price * v_qty;
    v_total := v_ticket_subtotal + coalesce(p_addons, 0) * v_qty + v_donation;
    p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
      'bundle', jsonb_build_object(
        'id', p_bundle_id, 'name', coalesce(v_bundle->>'name', ''),
        'items', coalesce(v_bundle->'items', '[]'::jsonb), 'price', v_bundle_price));
  elsif v_lines is not null then
    v_ticket_subtotal := 0;
    for v_line in select l.val from jsonb_array_elements(v_lines) l(val)
    loop
      v_line_qty := greatest(1, coalesce((v_line->>'qty')::integer, 1));
      v_line_off := events.earlybird_off(v_meta, (v_line->>'price')::numeric, v_now);
      v_unit := greatest(0, coalesce((v_line->>'price')::numeric, 0) - v_line_off);
      v_ticket_subtotal := v_ticket_subtotal + v_unit * v_line_qty;
      v_eb_unit := v_eb_unit + v_line_off * v_line_qty;
      v_lines_out := v_lines_out || jsonb_build_array((v_line - 'seatIds') || jsonb_build_object('unit', v_unit));
    end loop;
    v_unit := round(v_ticket_subtotal / v_qty, 2);
    v_total := v_ticket_subtotal + coalesce(p_addons, 0) * v_qty + v_donation;
    p_meta := p_meta || jsonb_build_object('lines', v_lines_out);
    if v_eb_unit > 0 then
      p_meta := p_meta || jsonb_build_object('earlybird', jsonb_build_object('amount', v_eb_unit));
    end if;
  else
    v_eb_unit := events.earlybird_off(v_meta, p_price, v_now);

    v_unit := greatest(0, coalesce(p_price, 0) - v_eb_unit);
    v_ticket_subtotal := v_unit * v_qty;
    v_total := (v_unit + coalesce(p_addons, 0)) * v_qty + v_donation;

    if v_eb_unit > 0 then
      p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
        'earlybird', jsonb_build_object('perTicket', v_eb_unit, 'amount', v_eb_unit * v_qty));
    end if;
  end if;

  -- Affiliate programs that pay on add-ons read this.
  if coalesce(p_addons, 0) > 0 then
    p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('addonsTotal', p_addons * v_qty);
  end if;

  -- Donation record.
  if v_donation > 0 then
    p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
      'donation', jsonb_build_object('amount', v_donation, 'cause', coalesce(v_meta->'donation'->>'cause', '')));
  end if;

  -- Discount code, resolved by the same function that prices the checkout preview.
  if coalesce(p_discount_code, '') <> '' and p_bundle_id is null then
    v_disc_base := case
      when coalesce(v_meta->'discountSettings'->>'appliesTo', 'order') = 'tickets'
        then v_unit * v_qty
      else (v_unit + coalesce(p_addons, 0)) * v_qty end;

    if v_lines is not null then
      select d.ok, d.id, d.amount, d.discount_type, d.value, d.apply_per,
             d.rule_id, d.rule_label, d.matched, d.reason
        into v_disc_ok, v_disc_id, v_disc_amt, v_disc_type, v_disc_value,
             v_disc_per, v_disc_rule_id, v_disc_rule_label, v_disc_matched,
             v_disc_reason
        from events.resolve_lines_discount(
               p_event_id, p_discount_code, v_lines_out, coalesce(p_addons, 0)) d;
    else
      select d.ok, d.id, d.amount, d.discount_type, d.value, d.apply_per,
             d.rule_id, d.rule_label, d.matched, d.reason
        into v_disc_ok, v_disc_id, v_disc_amt, v_disc_type, v_disc_value,
             v_disc_per, v_disc_rule_id, v_disc_rule_label, v_disc_matched,
             v_disc_reason
        from events.resolve_ticket_discount(
               p_event_id, p_discount_code, p_tier_id, v_qty, v_disc_base) d;
    end if;

    if v_disc_ok then
      v_disc_amt := greatest(0, least(coalesce(v_disc_amt, 0), v_total));
      v_total := v_total - v_disc_amt;
      p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
        'discount', jsonb_build_object(
          'id', v_disc_id::text, 'code', upper(btrim(p_discount_code)),
          'type', v_disc_type, 'value', v_disc_value, 'amount', v_disc_amt,
          'applyPer', v_disc_per, 'ruleId', v_disc_rule_id,
          'rule', v_disc_rule_label, 'matched', v_disc_matched));
    end if;
  end if;

  -- Group discount on the ticket subtotal (when dispensing to attendees).
  if p_attendees is not null and v_lines is null and jsonb_typeof(p_attendees) = 'array' and jsonb_array_length(p_attendees) > 0
     and coalesce((v_meta->'ticketRules'->>'groupPurchase')::boolean, false) then
    v_group := v_meta->'groupPurchase';
    v_group_pct := coalesce((v_group->>'discountPercent')::numeric, 0);
    if v_group_pct > 0 then
      v_group_amt := round(v_ticket_subtotal * v_group_pct / 100, 2);
      v_group_amt := greatest(0, least(v_group_amt, v_total));
      v_total := v_total - v_group_amt;
      p_meta := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object(
        'group', jsonb_build_object('discountPercent', v_group_pct, 'amount', v_group_amt));
    end if;
  end if;

  -- The buyer paid the quote, so the order records exactly that: a price or a code may have changed since.
  if v_quote is not null then
    v_total := (v_quote->>'total')::numeric;
    v_unit := coalesce((v_quote->>'unit')::numeric, v_unit);
    p_meta := (p_meta - 'discount' - 'group' - 'earlybird' - 'donation') || coalesce(v_quote->'record', '{}'::jsonb);
  end if;

  v_total := greatest(0, v_total);

  -- ---- Insert order(s) ------------------------------------------------------
  if p_attendees is not null and v_lines is null and jsonb_typeof(p_attendees) = 'array' and jsonb_array_length(p_attendees) > 0 then
    -- Group fan-out: one email-keyed order row per attendee, sharing a groupId,
    -- so each attendee sees their own ticket in their own portal.
    v_att_count := jsonb_array_length(p_attendees);
    v_group_id := gen_random_uuid()::text;
    v_ticket_total := greatest(0, v_total - v_donation);  -- donation rides the primary row
    v_per := round(v_ticket_total / v_att_count, 2);
    v_i := 0;
    for v_att in select value from jsonb_array_elements(p_attendees)
    loop
      v_att_email := lower(coalesce(v_att->>'email', ''));
      v_att_name := coalesce(v_att->>'name', '');
      if v_i = 0 then
        v_att_total := (v_ticket_total - v_per * (v_att_count - 1)) + v_donation;
      else
        v_att_total := v_per;
      end if;
      v_att_total := coalesce((v_quote->'rows'->v_i->>'total')::numeric, v_att_total);
      insert into events.event_orders
        (event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, metadata,
         stripe_session_id, stripe_payment_intent_id)
      values
        (p_event_id, v_project, v_att_name, v_att_email, coalesce(p_ticket, 'General Admission'),
         v_unit, 1, v_att_total,
         coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('group',
           coalesce(p_meta->'group', '{}'::jsonb) || jsonb_build_object(
             'id', v_group_id, 'size', v_att_count, 'index', v_i, 'organizer', coalesce(p_email, '')))
           || coalesce(v_quote->'rows'->v_i->'record', '{}'::jsonb),
         case when v_i = 0 then p_stripe_session_id else null end,
         case when v_i = 0 then p_stripe_payment_intent_id else null end)
      returning id into v_order;
      if v_i = 0 then v_first := v_order; end if;
      if v_att_email <> '' then
        insert into events.portal_members (email, name)
        values (v_att_email, v_att_name)
        on conflict (lower(email)) do update
          set name = case when events.portal_members.name = '' then excluded.name else events.portal_members.name end;
      end if;
      v_i := v_i + 1;
    end loop;
    v_order := v_first;
  else
    insert into events.event_orders
      (event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, metadata,
       stripe_session_id, stripe_payment_intent_id)
    values
      (p_event_id, v_project, coalesce(p_name, ''), coalesce(p_email, ''), coalesce(p_ticket, 'General Admission'),
       v_unit, v_qty, v_total, coalesce(p_meta, '{}'::jsonb), p_stripe_session_id, p_stripe_payment_intent_id)
    returning id into v_order;

    if coalesce(p_email, '') <> '' then
      insert into events.portal_members (email, name)
      values (lower(p_email), coalesce(p_name, ''))
      on conflict (lower(email)) do update
        set name = case when events.portal_members.name = ''
                      then excluded.name else events.portal_members.name end;
    end if;
  end if;

  -- ---- Bump counters --------------------------------------------------------
  v_meta_out := coalesce(v_meta, '{}'::jsonb);
  -- Ensure the counter objects exist so jsonb_set can write nested keys.
  if v_meta_out->'ticketSold' is null then v_meta_out := v_meta_out || '{"ticketSold":{}}'::jsonb; end if;
  if v_meta_out->'slotsSold' is null then v_meta_out := v_meta_out || '{"slotsSold":{}}'::jsonb; end if;
  if v_meta_out->'releaseSoldOutAt' is null then v_meta_out := v_meta_out || '{"releaseSoldOutAt":{}}'::jsonb; end if;

  if v_bundle is not null then
    for v_item in select it.val from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
    loop
      v_meta_out := jsonb_set(
        v_meta_out, array['ticketSold', v_item->>'ticketId'],
        to_jsonb(coalesce((v_meta_out->'ticketSold'->>(v_item->>'ticketId'))::integer, 0)
                 + greatest(1, coalesce((v_item->>'qty')::integer, 1)) * v_times), true);
    end loop;
  elsif p_tier_id is not null then
    v_meta_out := jsonb_set(
      v_meta_out, array['ticketSold', p_tier_id],
      to_jsonb(coalesce((v_meta->'ticketSold'->>p_tier_id)::integer, 0) + v_qty), true);
  end if;
  if p_slot_id is not null then
    v_meta_out := jsonb_set(
      v_meta_out, array['slotsSold', p_slot_id],
      to_jsonb(coalesce((v_meta->'slotsSold'->>p_slot_id)::integer, 0) + v_qty), true);
  end if;

  -- Stamp release sell-out moments (drives after_stockout + delayDays).
  -- For every touched ticket with releases, FIFO-allocate the NEW sold count;
  -- any tranche now full without a stamp gets one.
  if p_tier_id is not null and p_bundle_id is null then
    select t.val into v_tier
      from jsonb_array_elements(coalesce(v_meta_out->'tickets', '[]'::jsonb)) as t(val)
      where t.val->>'id' = p_tier_id limit 1;
    if v_tier is not null and jsonb_typeof(coalesce(v_tier->'releases', '[]'::jsonb)) = 'array' then
      v_rel_releases := v_tier->'releases';
      v_rel_sold := coalesce((v_meta_out->'ticketSold'->>p_tier_id)::integer, 0);
      select count(*) into v_rel_n from jsonb_array_elements(v_rel_releases);
      v_rel_left := v_rel_sold;
      for v_rel_idx in 0..v_rel_n - 1 loop
        v_rel_r := v_rel_releases -> v_rel_idx;
        v_rel_cap := greatest(0, coalesce((v_rel_r->>'qty')::integer, 0));
        v_rel_id := coalesce(v_rel_r->>'id', '');
        if v_rel_cap > 0 and v_rel_id <> '' then
          v_rel_take := least(v_rel_cap, v_rel_left);
          v_rel_left := v_rel_left - v_rel_take;
          if v_rel_take >= v_rel_cap
             and not (v_meta_out->'releaseSoldOutAt' ? v_rel_id) then
            v_meta_out := jsonb_set(
              v_meta_out, array['releaseSoldOutAt', v_rel_id],
              to_jsonb(v_now::text), true);
          end if;
        end if;
      end loop;
    end if;
  end if;
  if v_bundle is not null then
    for v_item in select it.val from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
    loop
      select t.val into v_item_ticket
        from jsonb_array_elements(coalesce(v_meta_out->'tickets', '[]'::jsonb)) t(val)
        where t.val->>'id' = v_item->>'ticketId' limit 1;
      if v_item_ticket is not null and jsonb_typeof(coalesce(v_item_ticket->'releases', '[]'::jsonb)) = 'array' then
        v_rel_releases := v_item_ticket->'releases';
        v_rel_sold := coalesce((v_meta_out->'ticketSold'->>(v_item->>'ticketId'))::integer, 0);
        select count(*) into v_rel_n from jsonb_array_elements(v_rel_releases);
        v_rel_left := v_rel_sold;
        for v_rel_idx in 0..v_rel_n - 1 loop
          v_rel_r := v_rel_releases -> v_rel_idx;
          v_rel_cap := greatest(0, coalesce((v_rel_r->>'qty')::integer, 0));
          v_rel_id := coalesce(v_rel_r->>'id', '');
          if v_rel_cap > 0 and v_rel_id <> '' then
            v_rel_take := least(v_rel_cap, v_rel_left);
            v_rel_left := v_rel_left - v_rel_take;
            if v_rel_take >= v_rel_cap
               and not (v_meta_out->'releaseSoldOutAt' ? v_rel_id) then
              v_meta_out := jsonb_set(
                v_meta_out, array['releaseSoldOutAt', v_rel_id],
                to_jsonb(v_now::text), true);
            end if;
          end if;
        end loop;
      end if;
    end loop;
  end if;

  update events.events as e
    set sold = e.sold + v_seat_count,
        revenue = e.revenue + v_total,
        metadata = v_meta_out
    where e.id = p_event_id
    returning e.sold, e.capacity into v_sold, v_cap;

  return query select true, v_order, v_sold, v_cap, greatest(0, v_effcap - v_sold), true;
end;
$$;

revoke all on function events.buy_ticket(uuid, text, text, text, numeric, integer, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text) from public, anon, authenticated;
grant execute on function events.buy_ticket(uuid, text, text, text, numeric, integer, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text) to service_role;

-- 6. Lookups --------------------------------------------------------------------------
create index if not exists event_orders_event_buyer_idx on events.event_orders (event_id, lower(buyer_email));

notify pgrst, 'reload schema';

-- @down
-- buy_ticket, standing_places_left, public_event and unlocked_event stay as they are: roll forward instead. So does the trigger that gives
-- places back, as cancel_unpaid_order counts on it.
drop index if exists events.event_orders_event_buyer_idx;

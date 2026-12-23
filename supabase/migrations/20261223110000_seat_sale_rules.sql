-- @up
-- Seat sale rules. Buyers can no longer hold house, inactive or other maps' seats, and a standing zone stops selling at its capacity.
-- The app works before and after this is pushed; without it, two buyers racing for the last standing places could both get in.

-- 1. Standing places ----------------------------------------------------------
-- Places left in the standing zones a ticket opens, or null when it opens none with a capacity set.
-- Orders record the ticket and not the zone, so zones sold under one ticket share a pool. A sale counts as standing unless it came with chairs.
-- Seated sales are counted per order because ticketSold never goes back down: a refund frees the chair but not the tally, and moving a buyer adds a row. A group's chairs all hang off its first order.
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

  select coalesce(sum(coalesce((o.metadata->'group'->>'size')::integer, o.quantity)), 0) into v_seated
    from events.event_orders o
    where o.id in (
      select a.order_id from events.seat_assignments a
        where a.event_id = p_event_id and a.ticket_id = p_ticket_id
          and a.status = 'sold' and a.order_id is not null);

  return greatest(0, v_places - greatest(0,
    coalesce((v_meta->'ticketSold'->>p_ticket_id)::integer, 0) - v_seated))::integer;
end;
$$;
revoke all on function events.standing_places_left(uuid, text) from public, anon, authenticated;
grant execute on function events.standing_places_left(uuid, text) to service_role;

-- 2. Holding seats ------------------------------------------------------------
create or replace function events.hold_seats(
  p_event_id uuid,
  p_seat_ids uuid[],
  p_token text,
  p_minutes integer default 10
)
returns table (ok boolean, held uuid[], rejected uuid[], expires_at timestamptz)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_expires timestamptz;
  v_map uuid;
  v_held uuid[] := '{}';
  v_rejected uuid[] := '{}';
  v_seat uuid;
  v_hit uuid;
begin
  if p_event_id is null or coalesce(btrim(p_token), '') = '' or cardinality(coalesce(p_seat_ids, '{}'::uuid[])) > 50 then
    return query select false, '{}'::uuid[], coalesce(p_seat_ids, '{}'::uuid[]), null::timestamptz;
    return;
  end if;

  v_expires := now() + (least(greatest(1, coalesce(p_minutes, 10)), 45) || ' minutes')::interval;

  select nullif(e.metadata->'seating'->>'seatMapId', '')::uuid into v_map
    from events.events e where e.id = p_event_id and e.deleted_at is null;

  -- Drop this token's prior holds so a changed selection doesn't strand seats.
  delete from events.seat_holds
    where event_id = p_event_id and session_token = p_token;

  foreach v_seat in array coalesce(p_seat_ids, '{}'::uuid[])
  loop
    -- Buyers only get active chairs in the seated sections of this event's own map. House seats are the organiser's to give out.
    perform 1 from events.seats s
      join events.seat_map_sections sec on sec.id = s.section_id
      where s.id = v_seat and s.seat_map_id = v_map and s.active and s.kind <> 'house' and sec.kind <> 'ga';
    if not found then
      v_rejected := v_rejected || v_seat;
      continue;
    end if;

    -- Already sold, comped or blocked: reject without touching holds.
    perform 1 from events.seat_assignments a
      where a.event_id = p_event_id and a.seat_id = v_seat and a.released_at is null;
    if found then
      v_rejected := v_rejected || v_seat;
      continue;
    end if;

    -- Take the hold, stealing it only if the existing one has expired.
    insert into events.seat_holds (event_id, seat_id, session_token, expires_at)
    values (p_event_id, v_seat, p_token, v_expires)
    on conflict (event_id, seat_id) do update
      set session_token = excluded.session_token,
          expires_at = excluded.expires_at
      where events.seat_holds.expires_at < now()
    returning seat_id into v_hit;

    if v_hit is null then
      v_rejected := v_rejected || v_seat;
    else
      v_held := v_held || v_hit;
    end if;
    v_hit := null;
  end loop;

  return query select coalesce(array_length(v_rejected, 1), 0) = 0, v_held, v_rejected, v_expires;
end;
$$;

-- 3. Selling ------------------------------------------------------------------
-- buy_ticket as in 20261222100000, plus the standing places check.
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
  v_eb jsonb;
  v_eb_unit numeric := 0;
  v_in_window boolean;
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
begin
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
  if p_tier_id is not null and coalesce((v_meta->'ticketRules'->>'accessCode')::boolean, false) then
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

  v_buffer := greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0));
  v_effcap := case when coalesce(v_cap, 0) > 0 then v_cap + v_buffer else 0 end;

  -- Seat count = tickets consumed from inventory. A bundle consumes the sum of
  -- its items × qty; otherwise it's the plain quantity.
  v_seat_count := v_qty;
  if p_bundle_id is not null then
    select b.val into v_bundle
      from jsonb_array_elements(coalesce(v_meta->'bundles', '[]'::jsonb)) b(val)
      where b.val->>'id' = p_bundle_id limit 1;
    if v_bundle is null then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_effcap, 0) - v_sold), false;
      return;
    end if;
    select coalesce(sum(greatest(1, coalesce((it.val->>'qty')::integer, 1))), 0) * v_qty
      into v_seat_count
      from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val);
  end if;

  -- Event capacity guard (reserved holds reduce availability).
  if v_effcap > 0 and v_sold + v_seat_count + v_reserved_total > v_effcap then
    return query select false, null::uuid, v_sold, v_cap, greatest(0, v_effcap - v_sold - v_reserved_total), false;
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

  -- Per-item inventory for bundles: every included tier must have room.
  if p_bundle_id is not null then
    for v_item in select it.val from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
    loop
      select t.val into v_item_ticket
        from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
        where t.val->>'id' = v_item->>'ticketId' limit 1;
      if v_item_ticket is not null then
        v_tier_qty := coalesce((v_item_ticket->>'qty')::integer, 0);
        v_tier_sold := coalesce((v_meta->'ticketSold'->>(v_item->>'ticketId'))::integer, 0);
        v_item_qty := greatest(1, coalesce((v_item->>'qty')::integer, 1)) * v_qty;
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
  else
    -- Early-bird: re-derive the reduction from config + the server clock.
    if coalesce((v_meta->'ticketRules'->>'earlybird')::boolean, false) then
      v_eb := v_meta->'earlybird';
      if v_eb is not null then
        v_in_window := true;
        if coalesce(v_eb->>'startAt', '') <> '' then
          begin
            if v_now < (v_eb->>'startAt')::timestamptz then v_in_window := false; end if;
          exception when others then null;
          end;
        end if;
        if coalesce(v_eb->>'endAt', '') <> '' then
          begin
            if v_now > (v_eb->>'endAt')::timestamptz then v_in_window := false; end if;
          exception when others then null;
          end;
        end if;
        if v_in_window then
          if coalesce(v_eb->>'mode', 'percent') = 'flat' then
            v_eb_unit := coalesce((v_eb->>'amount')::numeric, 0);
          else
            v_eb_unit := round(coalesce(p_price, 0) * coalesce((v_eb->>'percent')::numeric, 0) / 100, 2);
          end if;
          v_eb_unit := greatest(0, least(v_eb_unit, coalesce(p_price, 0)));
        end if;
      end if;
    end if;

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

    select d.ok, d.id, d.amount, d.discount_type, d.value, d.apply_per,
           d.rule_id, d.rule_label, d.matched, d.reason
      into v_disc_ok, v_disc_id, v_disc_amt, v_disc_type, v_disc_value,
           v_disc_per, v_disc_rule_id, v_disc_rule_label, v_disc_matched,
           v_disc_reason
      from events.resolve_ticket_discount(
             p_event_id, p_discount_code, p_tier_id, v_qty, v_disc_base) d;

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
  if p_attendees is not null and jsonb_typeof(p_attendees) = 'array' and jsonb_array_length(p_attendees) > 0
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

  v_total := greatest(0, v_total);

  -- ---- Insert order(s) ------------------------------------------------------
  if p_attendees is not null and jsonb_typeof(p_attendees) = 'array' and jsonb_array_length(p_attendees) > 0 then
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
      insert into events.event_orders
        (event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, metadata,
         stripe_session_id, stripe_payment_intent_id)
      values
        (p_event_id, v_project, v_att_name, v_att_email, coalesce(p_ticket, 'General Admission'),
         v_unit, 1, v_att_total,
         coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('group',
           coalesce(p_meta->'group', '{}'::jsonb) || jsonb_build_object(
             'id', v_group_id, 'size', v_att_count, 'index', v_i, 'organizer', coalesce(p_email, ''))),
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

  if p_bundle_id is not null then
    for v_item in select it.val from jsonb_array_elements(coalesce(v_bundle->'items', '[]'::jsonb)) it(val)
    loop
      v_meta_out := jsonb_set(
        v_meta_out, array['ticketSold', v_item->>'ticketId'],
        to_jsonb(coalesce((v_meta_out->'ticketSold'->>(v_item->>'ticketId'))::integer, 0)
                 + greatest(1, coalesce((v_item->>'qty')::integer, 1)) * v_qty), true);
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
  if p_bundle_id is not null then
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

-- buy_seats as in 20260726194141, plus the seatCount mark. A paid seat is also booked when its hold ran out, as long as nobody else has it.
create or replace function events.buy_seats(
  p_event_id uuid,
  p_name text,
  p_email text,
  p_ticket text,
  p_price numeric,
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
  p_access_code text default null,
  p_seat_ids uuid[] default '{}',
  p_seat_token text default null
)
returns table (ok boolean, order_id uuid, sold integer, capacity integer, remaining integer, created boolean)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_seats uuid[] := coalesce(p_seat_ids, '{}'::uuid[]);
  v_qty integer;
  v_map_id uuid;
  v_bad integer;
  v_res record;
  v_seat uuid;
  v_name text := coalesce(p_name, '');
  v_email text := coalesce(p_email, '');
begin
  -- Checkout sends the exact seats it priced. Only sessions opened before that carry just the token, so read its live holds.
  if coalesce(array_length(v_seats, 1), 0) = 0 and coalesce(btrim(p_seat_token), '') <> '' then
    select coalesce(array_agg(h.seat_id), '{}'::uuid[])
      into v_seats
      from events.seat_holds h
      where h.event_id = p_event_id
        and h.session_token = p_seat_token
        and h.expires_at > now();
  end if;

  v_qty := coalesce(array_length(v_seats, 1), 0);
  if v_qty = 0 then
    return query select false, null::uuid, 0, 0, 0, false;
    return;
  end if;

  select nullif(e.metadata->'seating'->>'seatMapId', '')::uuid
    into v_map_id
    from events.events e
    where e.id = p_event_id and e.deleted_at is null;

  if v_map_id is null then
    return query select false, null::uuid, 0, 0, 0, false;
    return;
  end if;

  -- Every seat must belong to this event's map and still be active.
  select count(*) into v_bad
    from unnest(v_seats) as req(seat_id)
    where not exists (
      select 1 from events.seats s
      where s.id = req.seat_id and s.seat_map_id = v_map_id and s.active);
  if v_bad > 0 then
    return query select false, null::uuid, 0, 0, 0, false;
    return;
  end if;

  -- No seat may be sold, comped or blocked already, or held by another buyer.
  select count(*) into v_bad
    from unnest(v_seats) as req(seat_id)
    where exists (
      select 1 from events.seat_assignments a
      where a.event_id = p_event_id and a.seat_id = req.seat_id and a.released_at is null)
    or exists (
      select 1 from events.seat_holds h
      where h.event_id = p_event_id
        and h.seat_id = req.seat_id
        and h.session_token <> coalesce(p_seat_token, '')
        and h.expires_at > now());
  if v_bad > 0 then
    return query select false, null::uuid, 0, 0, 0, false;
    return;
  end if;

  -- Money, capacity, tiers, discounts and counters. seatCount marks the order as seated, so it takes no standing places.
  select * into v_res from events.buy_ticket(
    p_event_id, p_name, p_email, p_ticket, p_price, v_qty,
    coalesce(p_addons, 0), coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('seatCount', v_qty), p_stripe_session_id, p_stripe_payment_intent_id,
    p_tier_id, p_slot_id, p_discount_code, p_donation, p_bundle_id,
    p_attendees, p_access_code);

  if not v_res.ok then
    return query select v_res.ok, v_res.order_id, v_res.sold, v_res.capacity, v_res.remaining, v_res.created;
    return;
  end if;

  -- An idempotent re-hit of an existing Stripe session already has its seats.
  if v_res.created then
    foreach v_seat in array v_seats
    loop
      insert into events.seat_assignments
        (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status)
      values
        (p_event_id, v_seat, v_res.order_id, v_name, v_email, p_tier_id,
         coalesce(p_price, 0), 'sold');
    end loop;

    delete from events.seat_holds
      where event_id = p_event_id and session_token = coalesce(p_seat_token, '');
  end if;

  return query select v_res.ok, v_res.order_id, v_res.sold, v_res.capacity, v_res.remaining, v_res.created;
end;
$$;

revoke all on function events.buy_seats(uuid, text, text, text, numeric, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text, uuid[], text) from public, anon, authenticated;
grant execute on function events.buy_seats(uuid, text, text, text, numeric, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text, uuid[], text) to service_role;

-- 4. The storefront's map -----------------------------------------------------
-- Standing sections now carry the places left under their ticket.
create or replace function events.public_event_seat_map(p_event_id uuid)
returns table (map jsonb, sections jsonb, seats jsonb, taken jsonb)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_map_id uuid;
begin
  select nullif(e.metadata->'seating'->>'seatMapId', '')::uuid
    into v_map_id
    from events.events e
    where e.id = p_event_id and e.deleted_at is null;

  if v_map_id is null then
    return query select null::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb;
    return;
  end if;

  return query
  select
    (select jsonb_build_object('id', m.id, 'name', m.name, 'config', m.config)
       from events.seat_maps m
       where m.id = v_map_id and m.deleted_at is null),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'id', s.id, 'name', s.name, 'kind', s.kind,
              'x', s.x, 'y', s.y, 'width', s.width, 'height', s.height,
              'rotation', s.rotation, 'layout', s.layout,
              'capacity', s.capacity, 'sortOrder', s.sort_order,
              'ticketPlacesLeft', case when s.kind = 'ga' then events.standing_places_left(
                p_event_id,
                (select e.metadata->'seating'->'sectionTiers'->>(s.id::text) from events.events e where e.id = p_event_id)) end
            ) order by s.sort_order), '[]'::jsonb)
       from events.seat_map_sections s
       where s.seat_map_id = v_map_id),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'id', st.id, 'sectionId', st.section_id,
              'rowLabel', st.row_label, 'seatLabel', st.seat_label,
              'x', st.x, 'y', st.y, 'kind', st.kind,
              'companionOf', st.companion_of
            )), '[]'::jsonb)
       from events.seats st
       where st.seat_map_id = v_map_id and st.active),
    (select coalesce(jsonb_agg(t.seat_id), '[]'::jsonb) from (
       select a.seat_id from events.seat_assignments a
         where a.event_id = p_event_id and a.released_at is null
       union
       select h.seat_id from events.seat_holds h
         where h.event_id = p_event_id and h.expires_at > now()
     ) t);
end;
$$;

-- @down
-- buy_ticket and the map keep calling standing_places_left, so it stays and stops limiting anything.
create or replace function events.standing_places_left(p_event_id uuid, p_ticket_id text)
returns integer
language sql
stable
security definer
set search_path = events, public
as $$ select null::integer $$;

create or replace function events.hold_seats(
  p_event_id uuid,
  p_seat_ids uuid[],
  p_token text,
  p_minutes integer default 10
)
returns table (ok boolean, held uuid[], rejected uuid[], expires_at timestamptz)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_expires timestamptz;
  v_held uuid[] := '{}';
  v_rejected uuid[] := '{}';
  v_seat uuid;
  v_hit uuid;
begin
  if p_event_id is null or coalesce(btrim(p_token), '') = '' or cardinality(coalesce(p_seat_ids, '{}'::uuid[])) > 50 then
    return query select false, '{}'::uuid[], coalesce(p_seat_ids, '{}'::uuid[]), null::timestamptz;
    return;
  end if;

  v_expires := now() + (least(greatest(1, coalesce(p_minutes, 10)), 45) || ' minutes')::interval;

  -- Drop this token's prior holds so a changed selection doesn't strand seats.
  delete from events.seat_holds
    where event_id = p_event_id and session_token = p_token;

  foreach v_seat in array coalesce(p_seat_ids, '{}'::uuid[])
  loop
    -- Already sold, comped or blocked: reject without touching holds.
    perform 1 from events.seat_assignments a
      where a.event_id = p_event_id and a.seat_id = v_seat and a.released_at is null;
    if found then
      v_rejected := v_rejected || v_seat;
      continue;
    end if;

    -- Take the hold, stealing it only if the existing one has expired.
    insert into events.seat_holds (event_id, seat_id, session_token, expires_at)
    values (p_event_id, v_seat, p_token, v_expires)
    on conflict (event_id, seat_id) do update
      set session_token = excluded.session_token,
          expires_at = excluded.expires_at
      where events.seat_holds.expires_at < now()
    returning seat_id into v_hit;

    if v_hit is null then
      v_rejected := v_rejected || v_seat;
    else
      v_held := v_held || v_hit;
    end if;
    v_hit := null;
  end loop;

  return query select coalesce(array_length(v_rejected, 1), 0) = 0, v_held, v_rejected, v_expires;
end;
$$;

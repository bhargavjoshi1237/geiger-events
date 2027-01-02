-- Each person of a group booking gets their own seat on their own order.
-- @up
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
  v_lines jsonb := case when jsonb_typeof(p_meta->'lines') = 'array' and jsonb_array_length(p_meta->'lines') > 0 then p_meta->'lines' end;
  v_name text := coalesce(p_name, '');
  v_email text := coalesce(p_email, '');
  v_group text;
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

  -- A mixed order's lines must cover exactly these seats, once each.
  if v_lines is not null and (
    select array_agg(x.id order by x.id) from (
      select s.val::uuid as id from jsonb_array_elements(v_lines) l(val), jsonb_array_elements_text(l.val->'seatIds') s(val)) x
  ) is distinct from (select array_agg(u.id order by u.id) from unnest(v_seats) u(id)) then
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
    -- A group booking is one order per person, and each keeps its own seat: refunding one frees only that one.
    select o.metadata#>>'{group,id}' into v_group from events.event_orders o where o.id = v_res.order_id;
    insert into events.seat_assignments
      (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status)
    select p_event_id, u.id, coalesce(g.id, v_res.order_id), coalesce(g.buyer_name, v_name), coalesce(g.buyer_email, v_email),
           case when v_lines is null then p_tier_id else l.val->>'ticketId' end,
           coalesce(case when v_lines is null then p_price else (l.val->>'price')::numeric end, 0), 'sold'
      from unnest(v_seats) with ordinality u(id, n)
      left join jsonb_array_elements(coalesce(v_lines, '[]'::jsonb)) l(val) on l.val->'seatIds' ? u.id::text
      left join events.event_orders g on g.event_id = p_event_id and v_group is not null
        and g.metadata#>>'{group,id}' = v_group and (g.metadata#>>'{group,index}')::integer = u.n - 1;

    delete from events.seat_holds
      where event_id = p_event_id and session_token = coalesce(p_seat_token, '');
  end if;

  return query select v_res.ok, v_res.order_id, v_res.sold, v_res.capacity, v_res.remaining, v_res.created;
end;
$$;

-- @down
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
  v_lines jsonb := case when jsonb_typeof(p_meta->'lines') = 'array' and jsonb_array_length(p_meta->'lines') > 0 then p_meta->'lines' end;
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

  -- A mixed order's lines must cover exactly these seats, once each.
  if v_lines is not null and (
    select array_agg(x.id order by x.id) from (
      select s.val::uuid as id from jsonb_array_elements(v_lines) l(val), jsonb_array_elements_text(l.val->'seatIds') s(val)) x
  ) is distinct from (select array_agg(u.id order by u.id) from unnest(v_seats) u(id)) then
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
    insert into events.seat_assignments
      (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status)
    select p_event_id, u.id, v_res.order_id, v_name, v_email,
           case when v_lines is null then p_tier_id else l.val->>'ticketId' end,
           coalesce(case when v_lines is null then p_price else (l.val->>'price')::numeric end, 0), 'sold'
      from unnest(v_seats) u(id)
      left join jsonb_array_elements(coalesce(v_lines, '[]'::jsonb)) l(val) on l.val->'seatIds' ? u.id::text;

    delete from events.seat_holds
      where event_id = p_event_id and session_token = coalesce(p_seat_token, '');
  end if;

  return query select v_res.ok, v_res.order_id, v_res.sold, v_res.capacity, v_res.remaining, v_res.created;
end;
$$;

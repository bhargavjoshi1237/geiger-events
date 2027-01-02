-- A place from the waiting list is booked at the price the server worked out, like every other order: with its tax, member
-- discount and order size price. Without p_quote it books as before, so a card held earlier keeps the price it was held at.
-- @up
drop function if exists events.book_waitlist_entry(uuid, numeric, text, text);
create or replace function events.book_waitlist_entry(p_entry_id uuid, p_price numeric, p_key text default null, p_intent text default null, p_quote jsonb default null)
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
    p_meta => jsonb_strip_nulls(jsonb_build_object('tierId', nullif(v_entry.ticket_id, ''), 'waitlistEntry', v_entry.id))
      || case when jsonb_typeof(p_quote) = 'object' then jsonb_build_object('quote', p_quote) else '{}'::jsonb end,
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

revoke all on function events.book_waitlist_entry(uuid, numeric, text, text, jsonb) from public, anon, authenticated;
grant execute on function events.book_waitlist_entry(uuid, numeric, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.book_waitlist_entry(uuid, numeric, text, text, jsonb);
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

revoke all on function events.book_waitlist_entry(uuid, numeric, text, text) from public, anon, authenticated;
grant execute on function events.book_waitlist_entry(uuid, numeric, text, text) to service_role;

notify pgrst, 'reload schema';

-- Buyers change their own seats and pay the difference. Push this before deploying the app.
-- @up
-- One row per change a buyer asked for. status: Awaiting payment | Done | Replaced (a newer one took its place) | Failed (its payment goes back).
create table if not exists events.seat_changes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references events.event_orders(id) on delete cascade on update cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  project_id uuid not null,
  status text not null default 'Awaiting payment' check (status in ('Awaiting payment', 'Done', 'Replaced', 'Failed')),
  -- [{ assignmentId, fromSeat, toSeat, ticketId, paid }], `paid` being what the seat has cost once the change is done.
  moves jsonb not null,
  -- The order as it was priced, and what it becomes: { total, lines, tierId } and { ticketName, ticketPrice, metadata }.
  seen jsonb not null,
  after jsonb not null,
  -- What the buyer pays, tax included, and what goes back to them for a cheaper seat. Never both.
  amount numeric(14, 2) not null default 0 check (amount >= 0),
  give_back numeric(14, 2) not null default 0 check (give_back >= 0),
  currency text not null,
  session_token text not null,
  summary text not null default '',
  requested_by text not null default '',
  intent_id text,
  channel text,
  stripe_account text,
  -- How much of this payment later refunds sent back, in the currency's smallest unit.
  refunded bigint not null default 0,
  returned_at timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists seat_changes_open_idx on events.seat_changes (order_id) where status = 'Awaiting payment';
create index if not exists seat_changes_order_idx on events.seat_changes (order_id);
create index if not exists seat_changes_intent_idx on events.seat_changes (intent_id) where intent_id is not null;

alter table events.seat_changes enable row level security;
revoke all on events.seat_changes from public, anon, authenticated;
-- Staff read everything but the hold and payment details; only the server writes.
grant select (id, order_id, event_id, project_id, status, moves, amount, give_back, currency, summary, requested_by, refunded, returned_at, created_at, decided_at)
  on events.seat_changes to authenticated;
grant all on events.seat_changes to service_role;
drop policy if exists seat_changes_member_read on events.seat_changes;
create policy seat_changes_member_read on events.seat_changes
  for select to authenticated using (events.can_access_project(project_id));

-- Moves the seats, the ticket counts and the order together, or nothing at all.
-- Returns done, already, over, closed, checked_in, changed (the order isn't what was priced), taken or sold_out.
create or replace function events.apply_seat_change(p_change uuid, p_intent text default null, p_channel text default null, p_account text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_change events.seat_changes%rowtype;
  v_order events.event_orders%rowtype;
  v_meta jsonb;
  v_moves jsonb;
  v_map uuid;
  v_sold jsonb;
  v_stamps jsonb;
  v_ticket jsonb;
  v_unlocked integer;
  v_count integer;
  v_left integer;
  v_release jsonb;
  v_row record;
begin
  select c.order_id into v_change.order_id from events.seat_changes c where c.id = p_change;
  if not found then return 'over'; end if;
  -- The door and a transfer take the same lock, so a scan and a move can't both go through.
  perform pg_advisory_xact_lock(hashtext('checkin:' || v_change.order_id::text));
  select * into v_change from events.seat_changes c where c.id = p_change for update;
  if v_change.status = 'Done' then
    return case when v_change.intent_id is not distinct from p_intent then 'already' else 'over' end;
  end if;
  if v_change.status <> 'Awaiting payment' then return 'over'; end if;

  -- The order before the event, as a refund locks them.
  select * into v_order from events.event_orders o where o.id = v_change.order_id for update;
  if not found or events.order_closed(v_order.status, v_order.cancelled_at, v_order.total, v_order.refunded_total) then return 'closed'; end if;
  select e.metadata, nullif(e.metadata#>>'{seating,seatMapId}', '')::uuid into v_meta, v_map
    from events.events e where e.id = v_change.event_id and e.deleted_at is null for update;
  if not found then return 'closed'; end if;
  if exists (select 1 from events.checkin_attendance a where a.order_id = v_order.id and a.deleted_at is null) then return 'checked_in'; end if;
  if exists (select 1 from events.ticket_transfers t where t.order_id = v_order.id and t.status in ('Offered', 'Pending')) then return 'changed'; end if;
  if v_order.total <> (v_change.seen->>'total')::numeric
     or lower(btrim(coalesce(v_order.buyer_email, ''))) <> lower(btrim(v_change.requested_by))
     or coalesce(v_order.metadata->'lines', 'null'::jsonb) <> coalesce(v_change.seen->'lines', 'null'::jsonb)
     or coalesce(v_order.metadata->>'tierId', '') <> coalesce(v_change.seen->>'tierId', '') then
    return 'changed';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('assignment', a.id, 'to_seat', m.val->>'toSeat', 'paid', m.val->'paid',
           'old_ticket', coalesce(a.ticket_id, v_order.metadata->>'tierId', ''), 'new_ticket', m.val->>'ticketId')), '[]'::jsonb) into v_moves
    from jsonb_array_elements(v_change.moves) m(val)
    join events.seat_assignments a on a.id = (m.val->>'assignmentId')::uuid
    where a.order_id = v_order.id and a.released_at is null and a.status = 'sold' and a.seat_id = (m.val->>'fromSeat')::uuid;
  if jsonb_array_length(v_moves) = 0 or jsonb_array_length(v_moves) <> jsonb_array_length(v_change.moves) then return 'changed'; end if;

  -- The new chairs: on this event's map, for sale, and nobody else's.
  if exists (select 1 from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) where not exists (
        select 1 from events.seats s join events.seat_map_sections sec on sec.id = s.section_id
          where s.id = m.to_seat and s.seat_map_id = v_map and s.active and s.kind <> 'house' and sec.kind <> 'ga'))
     or exists (select 1 from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) join events.seat_assignments a on a.seat_id = m.to_seat
          where a.event_id = v_change.event_id and a.released_at is null)
     or exists (select 1 from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) join events.seat_holds h on h.seat_id = m.to_seat
          where h.event_id = v_change.event_id and h.session_token <> v_change.session_token and h.expires_at > now()) then
    return 'taken';
  end if;

  -- Seats that change ticket move the ticket counts too, inside the same limits as a sale.
  v_sold := coalesce(v_meta->'ticketSold', '{}'::jsonb);
  v_stamps := coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb);
  for v_row in select m.old_ticket as id, count(*)::integer as n from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) where m.old_ticket <> m.new_ticket and m.old_ticket <> '' group by 1 loop
    v_sold := v_sold || jsonb_build_object(v_row.id, greatest(0, coalesce((v_sold->>v_row.id)::integer, 0) - v_row.n));
  end loop;
  for v_row in select m.new_ticket as id, count(*)::integer as n from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) where m.old_ticket <> m.new_ticket group by 1 loop
    select t.val into v_ticket from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val) where t.val->>'id' = v_row.id limit 1;
    if v_ticket is null then return 'changed'; end if;
    v_count := coalesce((v_sold->>v_row.id)::integer, 0);
    if coalesce((v_ticket->>'qty')::integer, 0) > 0
       and v_count + v_row.n + greatest(0, coalesce((v_meta->'reserved'->v_row.id->>'qty')::integer, 0)) > (v_ticket->>'qty')::integer then
      return 'sold_out';
    end if;
    v_unlocked := events.unlocked_release_qty(v_ticket->'releases', v_count, v_stamps, now());
    if v_unlocked is not null and v_unlocked >= 0 and v_count + v_row.n > v_unlocked then return 'sold_out'; end if;
    v_left := v_count + v_row.n;
    v_sold := v_sold || jsonb_build_object(v_row.id, v_left);
    -- A wave that is now full gets its time, as buy_ticket does, or the next one would never open.
    if jsonb_typeof(v_ticket->'releases') = 'array' then
      for v_release in select r.val from jsonb_array_elements(v_ticket->'releases') with ordinality r(val, n) order by r.n loop
        v_count := greatest(0, coalesce((v_release->>'qty')::integer, 0));
        if v_count > 0 and v_left >= v_count and coalesce(v_release->>'id', '') <> '' and not v_stamps ? (v_release->>'id') then
          v_stamps := v_stamps || jsonb_build_object(v_release->>'id', now()::text);
        end if;
        v_left := greatest(0, v_left - v_count);
      end loop;
    end if;
  end loop;
  if v_sold <> coalesce(v_meta->'ticketSold', '{}'::jsonb) then
    update events.events e set metadata = e.metadata || jsonb_build_object('ticketSold', v_sold, 'releaseSoldOutAt', v_stamps) where e.id = v_change.event_id;
  end if;

  insert into events.seat_assignments (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status, note)
    select a.event_id, m.to_seat, a.order_id, a.attendee_name, a.attendee_email, m.new_ticket, m.paid, 'sold', a.note
      from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) join events.seat_assignments a on a.id = m.assignment;
  -- The old row takes the new ticket: standing_places_left counts an order under every ticket its rows name, released ones too.
  update events.seat_assignments a set released_at = now(), ticket_id = m.new_ticket from jsonb_to_recordset(v_moves) as m(assignment uuid, to_seat uuid, paid numeric, old_ticket text, new_ticket text) where a.id = m.assignment;
  delete from events.seat_holds h where h.event_id = v_change.event_id and h.session_token = v_change.session_token;

  update events.event_orders o set
      total = o.total + v_change.amount,
      ticket_name = v_change.after->>'ticketName',
      ticket_price = (v_change.after->>'ticketPrice')::numeric,
      metadata = (coalesce(o.metadata, '{}'::jsonb) || (v_change.after->'metadata'))
        - array(select k.key from jsonb_each(v_change.after->'metadata') k where jsonb_typeof(k.value) = 'null')
    where o.id = v_order.id;
  update events.seat_changes c set status = 'Done', decided_at = now(), intent_id = p_intent, channel = p_channel, stripe_account = p_account where c.id = p_change;
  insert into events.order_events (order_id, project_id, type, summary, amount, actor)
    values (v_order.id, v_change.project_id, 'seats_changed', v_change.summary, v_change.amount, v_change.requested_by);
  return 'done';
end;
$$;
revoke all on function events.apply_seat_change(uuid, text, text, text) from public, anon, authenticated;
grant execute on function events.apply_seat_change(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.apply_seat_change(uuid, text, text, text);
drop table if exists events.seat_changes;
notify pgrst, 'reload schema';

-- @up
-- Seat selling: price levels, orders that mix ticket types, named holds and the box office.
-- Everything here is additive, so the app works before and after it is pushed; levels and holds need it.

-- 1. Price levels -------------------------------------------------------------
-- What a level is lives in the event's metadata; this is where it's painted. Both nulls mean the whole section, row_label alone a row.
create table if not exists events.event_seat_levels (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events(id) on delete cascade,
  section_id uuid not null references events.seat_map_sections(id) on delete cascade,
  row_label text,
  seat_id uuid references events.seats(id) on delete cascade,
  level_id text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists events_event_seat_levels_target_idx
  on events.event_seat_levels (event_id, section_id, coalesce(row_label, ''), coalesce(seat_id, '00000000-0000-0000-0000-000000000000'::uuid), (row_label is null));
create index if not exists events_event_seat_levels_seat_idx on events.event_seat_levels (seat_id) where seat_id is not null;
create index if not exists events_event_seat_levels_section_idx on events.event_seat_levels (section_id);

alter table events.event_seat_levels enable row level security;
drop policy if exists event_seat_levels_member_all on events.event_seat_levels;
create policy event_seat_levels_member_all on events.event_seat_levels for all to authenticated
  using (exists (select 1 from events.events e where e.id = event_seat_levels.event_id and events.can_access_project(e.project_id)))
  with check (exists (select 1 from events.events e where e.id = event_seat_levels.event_id and events.can_access_project(e.project_id)));
revoke all on events.event_seat_levels from anon;
grant select, insert, update, delete on events.event_seat_levels to authenticated, service_role;

-- Paints a level over sections, rows [{ sectionId, rowLabel }] and seats, clearing the finer paint underneath. A null level only clears.
create or replace function events.paint_seats(
  p_event uuid,
  p_level text,
  p_sections uuid[] default '{}',
  p_rows jsonb default '[]'::jsonb,
  p_seats uuid[] default '{}'
)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
  v_map uuid;
  v_level text := nullif(btrim(coalesce(p_level, '')), '');
  v_count integer := 0;
  v_n integer;
begin
  select e.project_id, nullif(e.metadata->'seating'->>'seatMapId', '')::uuid into v_project, v_map
    from events.events e where e.id = p_event and e.deleted_at is null for update;
  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  perform events.require_project_access(v_project);

  delete from events.event_seat_levels l where l.event_id = p_event and l.section_id = any(coalesce(p_sections, '{}'));
  delete from events.event_seat_levels l
    using jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r(val)
    where l.event_id = p_event and l.section_id = (r.val->>'sectionId')::uuid
      and (l.row_label = r.val->>'rowLabel'
        or l.seat_id in (select s.id from events.seats s where s.section_id = l.section_id and s.row_label = r.val->>'rowLabel'));
  delete from events.event_seat_levels l where l.event_id = p_event and l.seat_id = any(coalesce(p_seats, '{}'));
  if v_level is null then
    return 0;
  end if;

  insert into events.event_seat_levels (event_id, section_id, level_id)
    select p_event, s.id, v_level from events.seat_map_sections s
      where s.id = any(coalesce(p_sections, '{}')) and s.seat_map_id = v_map and s.kind <> 'ga';
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  insert into events.event_seat_levels (event_id, section_id, row_label, level_id)
    select distinct p_event, s.id, r.val->>'rowLabel', v_level
      from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r(val)
      join events.seat_map_sections s on s.id = (r.val->>'sectionId')::uuid and s.seat_map_id = v_map and s.kind <> 'ga'
      where r.val->>'rowLabel' is not null;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  insert into events.event_seat_levels (event_id, section_id, seat_id, level_id)
    select p_event, s.section_id, s.id, v_level from events.seats s
      where s.id = any(coalesce(p_seats, '{}')) and s.seat_map_id = v_map;
  get diagnostics v_n = row_count; v_count := v_count + v_n;
  return v_count;
end;
$$;
revoke all on function events.paint_seats(uuid, text, uuid[], jsonb, uuid[]) from public, anon;
grant execute on function events.paint_seats(uuid, text, uuid[], jsonb, uuid[]) to authenticated, service_role;

-- Takes seats out of their price level. Paint on a whole section or row can't have a hole in it, so it is split into its rows and seats first.
create or replace function events.unpaint_seats(p_event uuid, p_seats uuid[])
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
  v_seating jsonb;
  v_count integer;
begin
  select e.project_id, coalesce(e.metadata->'seating', '{}'::jsonb) into v_project, v_seating
    from events.events e where e.id = p_event and e.deleted_at is null for update;
  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  perform events.require_project_access(v_project);

  -- Paint left by a deleted level counts for nothing, so it mustn't cover the paint being split.
  delete from events.event_seat_levels l where l.event_id = p_event and not exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(v_seating->'levels') = 'array' then v_seating->'levels' else '[]'::jsonb end) v(val)
      where v.val->>'id' = l.level_id);

  select count(*) into v_count from events.seats s
    where s.id = any(coalesce(p_seats, '{}')) and exists (
      select 1 from events.event_seat_levels l where l.event_id = p_event and l.section_id = s.section_id
        and (l.seat_id = s.id or (l.seat_id is null and (l.row_label is null or l.row_label = s.row_label))));

  with split as (
    delete from events.event_seat_levels l
      where l.event_id = p_event and l.seat_id is null and l.row_label is null
        and l.section_id in (select s.section_id from events.seats s where s.id = any(p_seats))
      returning l.section_id, l.level_id
  )
  insert into events.event_seat_levels (event_id, section_id, row_label, level_id)
    select distinct p_event, s.section_id, s.row_label, split.level_id
      from split join events.seats s on s.section_id = split.section_id
    on conflict do nothing;

  with split as (
    delete from events.event_seat_levels l
      where l.event_id = p_event and l.seat_id is null and l.row_label is not null
        and (l.section_id, l.row_label) in (select s.section_id, s.row_label from events.seats s where s.id = any(p_seats))
      returning l.section_id, l.row_label, l.level_id
  )
  insert into events.event_seat_levels (event_id, section_id, seat_id, level_id)
    select p_event, s.section_id, s.id, split.level_id
      from split join events.seats s on s.section_id = split.section_id and s.row_label = split.row_label
      where not (s.id = any(p_seats))
    on conflict do nothing;

  delete from events.event_seat_levels l where l.event_id = p_event and l.seat_id = any(p_seats);
  return v_count;
end;
$$;
revoke all on function events.unpaint_seats(uuid, uuid[]) from public, anon;
grant execute on function events.unpaint_seats(uuid, uuid[]) to authenticated, service_role;

-- For duplicating an event: the copy gets the same levels in the same places. Returns how many places.
create or replace function events.copy_seat_levels(p_from uuid, p_to uuid)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_count integer;
begin
  perform events.require_project_access((select e.project_id from events.events e where e.id = p_from));
  perform events.require_project_access((select e.project_id from events.events e where e.id = p_to));
  insert into events.event_seat_levels (event_id, section_id, row_label, seat_id, level_id)
    select p_to, l.section_id, l.row_label, l.seat_id, l.level_id from events.event_seat_levels l where l.event_id = p_from
    on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function events.copy_seat_levels(uuid, uuid) from public, anon;
grant execute on function events.copy_seat_levels(uuid, uuid) to authenticated, service_role;

-- A row's paint goes by its label, so it follows the chairs when the map editor relabels them; otherwise they'd sell at another price.
create or replace function events.move_row_paint()
returns trigger
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_moved jsonb;
  v_paint jsonb;
begin
  select jsonb_agg(distinct jsonb_build_object('section', o.section_id, 'was', o.row_label, 'now', n.row_label)) into v_moved
    from old_seats o join new_seats n on n.id = o.id
    where o.row_label is distinct from n.row_label
      and exists (select 1 from events.event_seat_levels l where l.section_id = o.section_id and l.seat_id is null and l.row_label is not null);
  if v_moved is null then
    return null;
  end if;

  select jsonb_agg(jsonb_build_object('event', l.event_id, 'section', l.section_id, 'row', l.row_label, 'level', l.level_id)) into v_paint
    from events.event_seat_levels l
    where l.seat_id is null and (l.section_id, l.row_label) in (select (m.val->>'section')::uuid, m.val->>'was' from jsonb_array_elements(v_moved) m(val));
  if v_paint is null then
    return null;
  end if;

  -- A row that still has chairs which didn't move keeps its paint.
  delete from events.event_seat_levels l
    using jsonb_array_elements(v_paint) p(val)
    where l.seat_id is null and l.event_id = (p.val->>'event')::uuid and l.section_id = (p.val->>'section')::uuid and l.row_label = p.val->>'row'
      and not exists (select 1 from events.seats s where s.section_id = l.section_id and s.row_label = l.row_label
                        and not exists (select 1 from old_seats o where o.id = s.id and o.row_label is distinct from s.row_label));
  insert into events.event_seat_levels (event_id, section_id, row_label, level_id)
    select distinct on (1, 2, 3) (p.val->>'event')::uuid, (p.val->>'section')::uuid, m.val->>'now', p.val->>'level'
      from jsonb_array_elements(v_paint) p(val)
      join jsonb_array_elements(v_moved) m(val) on m.val->>'section' = p.val->>'section' and m.val->>'was' = p.val->>'row'
    on conflict do nothing;
  return null;
end;
$$;
revoke all on function events.move_row_paint() from public, anon, authenticated;
drop trigger if exists seats_move_row_paint on events.seats;
create trigger seats_move_row_paint
  after update on events.seats
  referencing old table as old_seats new table as new_seats
  for each statement execute function events.move_row_paint();

-- 2. Named holds --------------------------------------------------------------
-- Which of the event's hold types a blocked seat is under; null is a plain hold.
alter table events.seat_assignments add column if not exists hold_id text;

create or replace function events.hold_off_sale(p_event uuid, p_seats uuid[], p_hold text default null)
returns table (held integer, skipped integer)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
  v_map uuid;
  v_hold text := nullif(btrim(coalesce(p_hold, '')), '');
  v_moved integer;
  v_new integer;
begin
  select e.project_id, nullif(e.metadata->'seating'->>'seatMapId', '')::uuid into v_project, v_map
    from events.events e where e.id = p_event and e.deleted_at is null;
  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  perform events.require_project_access(v_project);

  update events.seat_assignments a set hold_id = v_hold
    where a.event_id = p_event and a.seat_id = any(p_seats) and a.status = 'blocked' and a.released_at is null;
  get diagnostics v_moved = row_count;

  insert into events.seat_assignments (event_id, seat_id, status, hold_id, created_by)
    select p_event, s.id, 'blocked', v_hold, auth.uid() from events.seats s
      where s.id = any(p_seats) and s.seat_map_id = v_map and s.active
        and not exists (select 1 from events.seat_holds h where h.event_id = p_event and h.seat_id = s.id and h.expires_at > now())
    on conflict (event_id, seat_id) where released_at is null do nothing;
  get diagnostics v_new = row_count;
  return query select v_moved + v_new, cardinality(p_seats) - v_moved - v_new;
end;
$$;
revoke all on function events.hold_off_sale(uuid, uuid[], text) from public, anon;
grant execute on function events.hold_off_sale(uuid, uuid[], text) to authenticated, service_role;

create or replace function events.release_from_hold(p_event uuid, p_seats uuid[])
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_count integer;
begin
  perform events.require_project_access((select e.project_id from events.events e where e.id = p_event));
  update events.seat_assignments a set released_at = now()
    where a.event_id = p_event and a.seat_id = any(p_seats) and a.status = 'blocked' and a.released_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function events.release_from_hold(uuid, uuid[]) from public, anon;
grant execute on function events.release_from_hold(uuid, uuid[]) to authenticated, service_role;

-- 3. Box office ---------------------------------------------------------------
-- A free order for exactly these seats. Seats on hold come off it first; sold seats and ones in a checkout refuse the whole request.
create or replace function events.give_seats(
  p_event uuid,
  p_seats uuid[],
  p_name text,
  p_email text default '',
  p_ticket_id text default null,
  p_note text default ''
)
returns table (ok boolean, order_id uuid, reason text)
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_event events.events%rowtype;
  v_ids uuid[] := array(select distinct unnest(coalesce(p_seats, '{}'::uuid[])));
  v_qty integer := cardinality(v_ids);
  v_ticket jsonb;
  v_order uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into v_event from events.events e where e.id = p_event and e.deleted_at is null for update;
  if not found then
    raise exception 'Event not found' using errcode = 'P0002';
  end if;
  perform events.require_project_access(v_event.project_id);

  if v_qty = 0 or v_qty > 50 or (
    select count(*) from events.seats s
      where s.id = any(v_ids) and s.active and s.seat_map_id = nullif(v_event.metadata->'seating'->>'seatMapId', '')::uuid) <> v_qty then
    return query select false, null::uuid, 'unavailable'; return;
  end if;
  if exists (select 1 from events.seat_assignments a where a.event_id = p_event and a.seat_id = any(v_ids) and a.released_at is null and a.status <> 'blocked')
     or exists (select 1 from events.seat_holds h where h.event_id = p_event and h.seat_id = any(v_ids) and h.expires_at > now()) then
    return query select false, null::uuid, 'taken'; return;
  end if;

  select t.val into v_ticket from jsonb_array_elements(coalesce(v_event.metadata->'tickets', '[]'::jsonb)) t(val)
    where t.val->>'id' = p_ticket_id limit 1;

  insert into events.event_orders (event_id, project_id, buyer_name, buyer_email, ticket_name, ticket_price, quantity, total, metadata)
    values (p_event, v_event.project_id, btrim(coalesce(p_name, '')), v_email, coalesce(nullif(v_ticket->>'name', ''), 'Complimentary'), 0, v_qty, 0,
      jsonb_strip_nulls(jsonb_build_object('tierId', v_ticket->>'id', 'seatCount', v_qty,
        'comp', jsonb_build_object('note', btrim(coalesce(p_note, '')), 'by', auth.uid()))))
    returning id into v_order;

  update events.seat_assignments a set released_at = now()
    where a.event_id = p_event and a.seat_id = any(v_ids) and a.status = 'blocked' and a.released_at is null;
  insert into events.seat_assignments (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status, note, created_by)
    select p_event, s.id, v_order, btrim(coalesce(p_name, '')), v_email, v_ticket->>'id', 0, 'comp', btrim(coalesce(p_note, '')), auth.uid()
      from unnest(v_ids) s(id);

  if v_email <> '' then
    insert into events.portal_members (email, name) values (v_email, btrim(coalesce(p_name, '')))
      on conflict (lower(email)) do update set name = case when events.portal_members.name = '' then excluded.name else events.portal_members.name end;
  end if;

  update events.events e
    set sold = e.sold + v_qty,
        metadata = case when v_ticket is null then e.metadata else jsonb_set(
          e.metadata || jsonb_build_object('ticketSold', coalesce(e.metadata->'ticketSold', '{}'::jsonb)),
          array['ticketSold', v_ticket->>'id'],
          to_jsonb(coalesce((e.metadata->'ticketSold'->>(v_ticket->>'id'))::integer, 0) + v_qty), true) end
    where e.id = p_event;
  return query select true, v_order, null::text;
end;
$$;
revoke all on function events.give_seats(uuid, uuid[], text, text, text, text) from public, anon;
grant execute on function events.give_seats(uuid, uuid[], text, text, text, text) to authenticated, service_role;

-- Moves one buyer to another seat of the same map: 'ok', 'taken' or 'unavailable'. A seat on hold can be used; the ticket and price stay.
create or replace function events.move_seat(p_assignment uuid, p_seat uuid)
returns text
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_from events.seat_assignments%rowtype;
begin
  select * into v_from from events.seat_assignments a where a.id = p_assignment;
  if not found then
    return 'unavailable';
  end if;
  perform events.require_project_access((select e.project_id from events.events e where e.id = v_from.event_id));
  perform 1 from events.events e where e.id = v_from.event_id for update;

  select * into v_from from events.seat_assignments a where a.id = p_assignment and a.released_at is null and a.status in ('sold', 'comp');
  if not found or not exists (
    select 1 from events.seats s join events.seats o on o.id = v_from.seat_id
      where s.id = p_seat and s.active and s.seat_map_id = o.seat_map_id and s.id <> o.id) then
    return 'unavailable';
  end if;
  if exists (select 1 from events.seat_assignments a where a.event_id = v_from.event_id and a.seat_id = p_seat and a.released_at is null and a.status <> 'blocked')
     or exists (select 1 from events.seat_holds h where h.event_id = v_from.event_id and h.seat_id = p_seat and h.expires_at > now()) then
    return 'taken';
  end if;

  update events.seat_assignments a set released_at = now()
    where a.event_id = v_from.event_id and a.released_at is null and (a.id = v_from.id or (a.seat_id = p_seat and a.status = 'blocked'));
  insert into events.seat_assignments (event_id, seat_id, order_id, attendee_name, attendee_email, ticket_id, price, status, note, created_by)
    values (v_from.event_id, p_seat, v_from.order_id, v_from.attendee_name, v_from.attendee_email, v_from.ticket_id, v_from.price, v_from.status, v_from.note, auth.uid());
  return 'ok';
end;
$$;
revoke all on function events.move_seat(uuid, uuid) from public, anon;
grant execute on function events.move_seat(uuid, uuid) to authenticated, service_role;

-- Every active chair in the rows these seats are in, and whether someone else could still buy it. For checkout's lone seat check.
create or replace function events.event_row_state(p_event uuid, p_seats uuid[], p_token text default '')
returns table (id uuid, section_id uuid, row_label text, seat_label text, x numeric, y numeric, kind text, open boolean)
language sql
stable
security definer
set search_path = events, public
as $$
  select s.id, s.section_id, s.row_label, s.seat_label, s.x, s.y, s.kind,
    s.kind <> 'house'
      and not exists (select 1 from events.seat_assignments a where a.event_id = p_event and a.seat_id = s.id and a.released_at is null)
      and not exists (select 1 from events.seat_holds h where h.event_id = p_event and h.seat_id = s.id and h.expires_at > now() and h.session_token <> coalesce(p_token, ''))
  from events.seats s
  where s.active and (s.section_id, s.row_label) in (select c.section_id, c.row_label from events.seats c where c.id = any(p_seats));
$$;
revoke all on function events.event_row_state(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function events.event_row_state(uuid, uuid[], text) to service_role;

-- 4. Pricing helpers ----------------------------------------------------------
-- What early bird takes off a price right now, as buy_ticket worked it out inline before.
create or replace function events.earlybird_off(p_meta jsonb, p_price numeric, p_now timestamptz default now())
returns numeric
language plpgsql
stable
set search_path = events, public
as $$
declare
  v_eb jsonb := p_meta->'earlybird';
  v_off numeric;
begin
  if v_eb is null or not coalesce((p_meta->'ticketRules'->>'earlybird')::boolean, false) then
    return 0;
  end if;
  if coalesce(v_eb->>'startAt', '') <> '' then
    begin
      if p_now < (v_eb->>'startAt')::timestamptz then return 0; end if;
    exception when others then null;
    end;
  end if;
  if coalesce(v_eb->>'endAt', '') <> '' then
    begin
      if p_now > (v_eb->>'endAt')::timestamptz then return 0; end if;
    exception when others then null;
    end;
  end if;
  if coalesce(v_eb->>'mode', 'percent') = 'flat' then
    v_off := coalesce((v_eb->>'amount')::numeric, 0);
  else
    v_off := round(coalesce(p_price, 0) * coalesce((v_eb->>'percent')::numeric, 0) / 100, 2);
  end if;
  return greatest(0, least(v_off, coalesce(p_price, 0)));
end;
$$;
revoke all on function events.earlybird_off(jsonb, numeric, timestamptz) from public, anon, authenticated;
grant execute on function events.earlybird_off(jsonb, numeric, timestamptz) to service_role;

-- A code on a mixed order counts only the lines [{ ticketId, qty, unit }] whose ticket lists it, as one purchase of those tickets.
create or replace function events.resolve_lines_discount(p_event_id uuid, p_code text, p_lines jsonb, p_addon_unit numeric default 0)
returns table (ok boolean, id uuid, code text, discount_type text, value numeric, amount numeric, max_discount numeric, apply_per text, rule_id text, rule_label text, matched boolean, reason text)
language plpgsql
security definer
set search_path = events, public
as $$
#variable_conflict use_column
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_lines jsonb := case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end;
  v_meta jsonb;
  v_coupon uuid;
  v_ticket text;
  v_qty integer;
  v_base numeric;
begin
  select e.metadata into v_meta from events.events e where e.id = p_event_id and e.deleted_at is null;

  select r.id into v_coupon
    from events.ticketing_records r
    where r.module = 'discount' and r.kind = 'coupon' and r.active is true and r.deleted_at is null
      and upper(btrim(coalesce(r.config->>'code', ''))) = v_code
      and exists (
        select 1 from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val), jsonb_array_elements(v_lines) l(val)
          where t.val->>'id' = l.val->>'ticketId' and coalesce(t.val->'discountIds', '[]'::jsonb) ? r.id::text)
    limit 1;

  select min(l.val->>'ticketId'), sum((l.val->>'qty')::integer),
         sum((l.val->>'qty')::integer * (greatest(0, (l.val->>'unit')::numeric)
           + case when coalesce(v_meta->'discountSettings'->>'appliesTo', 'order') = 'tickets' then 0 else greatest(0, coalesce(p_addon_unit, 0)) end))
    into v_ticket, v_qty, v_base
    from jsonb_array_elements(v_lines) l(val)
    join jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val) on t.val->>'id' = l.val->>'ticketId'
    where v_coupon is not null and coalesce(t.val->'discountIds', '[]'::jsonb) ? v_coupon::text;

  -- With no line accepting it, asking for the first ticket gives the usual refusal.
  return query select * from events.resolve_ticket_discount(
    p_event_id, p_code, coalesce(v_ticket, v_lines->0->>'ticketId', '-'), coalesce(v_qty, 1), coalesce(v_base, 0));
end;
$$;
revoke all on function events.resolve_lines_discount(uuid, text, jsonb, numeric) from public;
grant execute on function events.resolve_lines_discount(uuid, text, jsonb, numeric) to anon, authenticated, service_role;

-- 5. Booking ------------------------------------------------------------------
-- As in 20261223110000, but a mixed order counts only its line for this ticket.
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

-- buy_ticket as in 20261223110000, plus p_meta.lines for orders that mix ticket types.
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
begin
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

  -- Every gated ticket in a mixed order needs the code too.
  if v_lines is not null and coalesce((v_meta->'ticketRules'->>'accessCode')::boolean, false) then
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
    v_times := v_qty;
  elsif v_lines is not null then
    -- Lines take stock the way a bundle's items do, once each.
    v_bundle := jsonb_build_object('items', v_lines);
    if (select sum(greatest(1, coalesce((l.val->>'qty')::integer, 1))) from jsonb_array_elements(v_lines) l(val)) <> v_qty then
      return query select false, null::uuid, v_sold, v_cap, greatest(0, coalesce(v_effcap, 0) - v_sold), false;
      return;
    end if;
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

-- buy_seats as in 20261223110000, plus a ticket and price per seat for those orders.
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

revoke all on function events.buy_seats(uuid, text, text, text, numeric, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text, uuid[], text) from public, anon, authenticated;
grant execute on function events.buy_seats(uuid, text, text, text, numeric, numeric, jsonb, text, text, text, text, text, numeric, text, jsonb, text, uuid[], text) to service_role;

-- 6. Items issued per ticket ---------------------------------------------------
-- As in 20260726194139, but an order that mixes ticket types collects only for the matching seats.
create or replace function events.issue_subject(p_event uuid, p_kind text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_o record;
  v_r record;
begin
  if p_kind = 'order' and p_id is not null then
    select o.id, o.buyer_name, o.buyer_email, o.ticket_name, o.quantity, o.metadata, o.status, o.cancelled_at
      into v_o
      from events.event_orders o
      where o.id = p_id and o.event_id = p_event;
    if not found or v_o.cancelled_at is not null or coalesce(v_o.status, 'confirmed') = 'cancelled' then
      return null;
    end if;
    return jsonb_build_object(
      'kind', 'order',
      'id', v_o.id,
      'key', v_o.id::text,
      'name', coalesce(v_o.buyer_name, ''),
      'email', lower(coalesce(v_o.buyer_email, '')),
      'units', greatest(1, coalesce(v_o.quantity, 1)),
      'tierId', coalesce(v_o.metadata->>'tierId', ''),
      'ticketName', coalesce(v_o.ticket_name, ''),
      'lines', coalesce(v_o.metadata->'lines', '[]'::jsonb),
      'purchasables', coalesce(v_o.metadata->'purchasables', '[]'::jsonb),
      'sessions', coalesce(v_o.metadata->'sessions', '[]'::jsonb),
      'offerings', coalesce(v_o.metadata->'offerings', '{}'::jsonb));
  end if;

  if p_kind = 'registration' and p_id is not null then
    select r.id, r.name, r.email, r.party_size, r.status, r.metadata
      into v_r
      from events.registrations r
      where r.id = p_id and r.event_id = p_event and r.deleted_at is null;
    if not found or v_r.status in ('Cancelled', 'Declined') then
      return null;
    end if;
    return jsonb_build_object(
      'kind', 'registration',
      'id', v_r.id,
      'key', v_r.id::text,
      'name', coalesce(v_r.name, ''),
      'email', lower(coalesce(v_r.email, '')),
      'units', greatest(1, coalesce(v_r.party_size, 1)),
      'tierId', '',
      'ticketName', '',
      'purchasables', '[]'::jsonb,
      'sessions', coalesce(v_r.metadata->'sessions', '[]'::jsonb),
      'offerings', '{}'::jsonb);
  end if;

  return null;
end;
$$;

create or replace function events.issue_entitled_units(p_alloc events.inventory_allocations, p_subject jsonb)
returns numeric
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_units numeric := greatest(1, coalesce((p_subject->>'units')::numeric, 1));
  v_per numeric := greatest(0, coalesce(p_alloc.qty_per_attendee, 1));
  v_tier text := coalesce(p_subject->>'tierId', '');
  v_ticket text := coalesce(p_subject->>'ticketName', '');
  v_email text := lower(coalesce(p_subject->>'email', ''));
  v_meta jsonb;
  v_entry jsonb;
  v_qty numeric;
  v_per_attendee boolean;
  v_spec jsonb;
  v_filters jsonb;
  v_matched boolean;
  -- Set on an order that mixes ticket types: [{ ticketId, qty }].
  v_lines jsonb := case when jsonb_typeof(p_subject->'lines') = 'array' and jsonb_array_length(p_subject->'lines') > 0 then p_subject->'lines' end;
begin
  if p_subject is null or v_per <= 0 then
    return 0;
  end if;

  -- internal: no buyer link at all; only a walk-up issue can draw on it.
  if p_alloc.issuance = 'internal' then
    return 0;
  end if;

  if p_alloc.issuance = 'all' then
    return v_units * v_per;
  end if;

  if p_alloc.issuance = 'ticket' then
    -- Only the seats bought under one of these tickets count.
    if v_lines is not null then
      return v_per * (select coalesce(sum((l.val->>'qty')::numeric), 0) from jsonb_array_elements(v_lines) l(val)
                       where p_alloc.ticket_ids ? (l.val->>'ticketId'));
    end if;
    -- Prefer the stable tier id; fall back to the ticket NAME for orders placed
    -- before buy_ticket recorded tierId (a rename breaks only that fallback).
    if v_tier <> '' and p_alloc.ticket_ids ? v_tier then
      return v_units * v_per;
    end if;
    if v_ticket <> '' then
      select e.metadata into v_meta from events.events e where e.id = p_alloc.event_id;
      if exists (
        select 1
        from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
        where p_alloc.ticket_ids ? (t.val->>'id')
          and lower(btrim(coalesce(t.val->>'name', ''))) = lower(btrim(v_ticket))
      ) then
        return v_units * v_per;
      end if;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'addon' then
    if coalesce(p_alloc.purchasable_id, '') = '' then
      return 0;
    end if;
    select pa.val into v_entry
      from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
      where pa.val->>'id' = p_alloc.purchasable_id
      limit 1;
    if v_entry is null then
      return 0;
    end if;
    v_qty := greatest(0, coalesce((v_entry->>'quantity')::numeric, 0));
    -- A per-attendee add-on yields one unit per seat on the order.
    select e.metadata into v_meta from events.events e where e.id = p_alloc.event_id;
    select coalesce(p.val->>'priceType', '') = 'perAttendee' into v_per_attendee
      from jsonb_array_elements(coalesce(v_meta->'purchasables', '[]'::jsonb)) p(val)
      where p.val->>'id' = p_alloc.purchasable_id
      limit 1;
    if coalesce(v_per_attendee, false) then
      v_qty := v_qty * v_units;
    end if;
    return v_qty * v_per;
  end if;

  if p_alloc.issuance = 'session' then
    if exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_subject->'sessions', '[]'::jsonb)) s(val)
      where p_alloc.session_ids ? s.val
    ) then
      return v_units * v_per;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'audience' then
    v_spec := coalesce(p_alloc.audience, '{}'::jsonb);
    v_filters := coalesce(v_spec->'filters', '{}'::jsonb);

    -- Explicit exclusions always win.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'exclude', '[]'::jsonb)) x(val)
      where lower(x.val) = v_email
    ) then
      return 0;
    end if;
    -- Explicit inclusions always qualify.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'include', '[]'::jsonb)) i(val)
      where lower(i.val) = v_email
    ) then
      return v_units * v_per;
    end if;

    if coalesce(v_spec->>'mode', 'all') = 'all' then
      return v_units * v_per;
    end if;

    -- Fail closed on facets this function cannot evaluate.
    if jsonb_array_length(coalesce(v_filters->'tags', '[]'::jsonb)) > 0
       or coalesce(v_filters->>'segmentId', '') <> '' then
      return 0;
    end if;

    v_matched := true;
    if jsonb_array_length(coalesce(v_filters->'tickets', '[]'::jsonb)) > 0 then
      if v_lines is null then
        v_matched := v_matched and (v_tier <> '' and v_filters->'tickets' ? v_tier);
      else
        select coalesce(sum((l.val->>'qty')::numeric), 0) into v_units from jsonb_array_elements(v_lines) l(val)
          where v_filters->'tickets' ? (l.val->>'ticketId');
        v_matched := v_matched and v_units > 0;
      end if;
    end if;
    if jsonb_array_length(coalesce(v_filters->'purchasables', '[]'::jsonb)) > 0 then
      v_matched := v_matched and exists (
        select 1
        from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
        where v_filters->'purchasables' ? (pa.val->>'id')
      );
    end if;
    if v_matched then
      return v_units * v_per;
    end if;
    return 0;
  end if;

  return 0;
end;
$$;

-- 7. The storefront's map, now with its paint ---------------------------------
drop function if exists events.public_event_seat_map(uuid);
create or replace function events.public_event_seat_map(p_event_id uuid)
returns table (map jsonb, sections jsonb, seats jsonb, taken jsonb, paint jsonb)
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
    return query select null::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb;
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
     ) t),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'sectionId', l.section_id, 'rowLabel', l.row_label, 'seatId', l.seat_id, 'levelId', l.level_id)), '[]'::jsonb)
       from events.event_seat_levels l
       join events.seat_map_sections s on s.id = l.section_id
       where l.event_id = p_event_id and s.seat_map_id = v_map_id);
end;
$$;

revoke all on function events.public_event_seat_map(uuid) from public;
grant execute on function events.public_event_seat_map(uuid) to anon, authenticated, service_role;

-- @down
-- Booking and item issuing keep their new versions, which treat orders without lines exactly as before.
create or replace function events.public_event_seat_map(p_event_id uuid)
returns table (map jsonb, sections jsonb, seats jsonb, taken jsonb, paint jsonb)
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
    return query select null::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb;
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
     ) t),
    '[]'::jsonb;
end;
$$;

drop trigger if exists seats_move_row_paint on events.seats;
drop function if exists events.move_row_paint();
drop function if exists events.copy_seat_levels(uuid, uuid);
drop function if exists events.unpaint_seats(uuid, uuid[]);
drop function if exists events.paint_seats(uuid, text, uuid[], jsonb, uuid[]);
drop function if exists events.hold_off_sale(uuid, uuid[], text);
drop function if exists events.release_from_hold(uuid, uuid[]);
drop function if exists events.give_seats(uuid, uuid[], text, text, text, text);
drop function if exists events.move_seat(uuid, uuid);
drop function if exists events.event_row_state(uuid, uuid[], text);
drop table if exists events.event_seat_levels;
alter table events.seat_assignments drop column if exists hold_id;

-- The door obeys its settings: every switch, staff role, gate, zone and ticket is checked here, so no page or reader can skip them.
--   door_rules          what is switched on for an event: the project's switch and the event's own together
--   door_refusal        why a code may not admit this way or at this place, or null
--   zone_places         how many people on a ticket may enter a zone, or null when the zone is open to every ticket
--   door_list           an event's tickets and guests with whether they are inside, for the scanner and Name-search Lookup
--   self_checkin        a guest checking in with their own code
-- An order that moved to a new holder answers "transferred" for its old code.
-- @up

create or replace function events.switched(p_config jsonb, p_path text[], p_default boolean)
returns boolean
language sql immutable set search_path = ''
as $$ select case p_config #>> p_path when 'true' then true when 'false' then false else p_default end; $$;

create or replace function events.as_list(p_value jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$ select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end; $$;

create or replace function events.door_rules(p_event uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'scanner', jsonb_build_object(
      'on', events.switched(x.cfg, '{checkinApp,enabled}', true),
      'qr', events.switched(x.cfg, '{checkinApp,methods,qr}', true) and events.switched(x.meta, '{checkin,methods,qr}', true),
      'manual', events.switched(x.cfg, '{checkinApp,methods,manual}', true) and events.switched(x.meta, '{checkin,methods,manual}', true)),
    'self', jsonb_build_object(
      'on', events.switched(x.cfg, '{selfCheckin,enabled}', false) and events.switched(x.meta, '{checkin,selfCheckin}', false),
      'requireQr', events.switched(x.cfg, '{selfCheckin,requireQr}', true),
      'confirmScreen', events.switched(x.cfg, '{selfCheckin,confirmScreen}', true)),
    'door', jsonb_build_object(
      'on', x.door,
      'cash', events.switched(x.cfg, '{doorSales,methods,cash}', true),
      'online', events.switched(x.cfg, '{doorSales,methods,online}', true),
      'card', events.switched(x.cfg, '{doorSales,methods,card}', true),
      'comp', events.switched(x.cfg, '{doorSales,methods,comp}', true),
      'autoCheckin', events.switched(x.cfg, '{doorSales,autoCheckin}', true),
      'requireEmail', events.switched(x.cfg, '{doorSales,requireEmail}', false)),
    'kiosk', jsonb_build_object(
      'on', events.switched(x.cfg, '{kiosk,enabled}', false) and events.switched(x.meta, '{checkinDoorKiosk,kiosk}', false),
      'mode', case when x.cfg #>> '{kiosk,mode}' = 'tablet' then 'tablet' else 'kiosk' end,
      'idleMessage', left(coalesce(x.cfg #>> '{kiosk,idleMessage}', ''), 200),
      'checkin', events.switched(x.cfg, '{kiosk,actions,checkin}', true),
      'register', events.switched(x.cfg, '{kiosk,actions,register}', true),
      'buy', events.switched(x.cfg, '{kiosk,actions,buy}', false) and x.door),
    'nfc', events.switched(x.cfg, '{rfid,enabled}', false) and events.switched(x.meta, '{checkinDoorKiosk,rfid}', false),
    'sessions', events.switched(x.cfg, '{session,enabled}', false),
    'gates', events.switched(x.cfg, '{multiGate,enabled}', false),
    -- The resale rule can ask staff to match the guest's ID with the name on the ticket.
    'checkId', coalesce(events.sale_defaults(x.e) #>> '{records,resale_rule,0,config,identityCheck}', 'false') = 'true',
    -- Every gate and zone a staff role can be limited to, by id: the project's list and the event's own.
    'catalog', jsonb_build_object(
      'gates', events.as_list(x.cfg #> '{multiGate,gates}') || events.as_list(x.meta #> '{checkinGates,gates}'),
      'zones', events.as_list(x.cfg #> '{multiGate,zones}') || events.as_list(x.meta #> '{checkinGates,zones}')))
  from (
    select e, m.meta, c.cfg, events.switched(c.cfg, '{doorSales,enabled}', false) and events.switched(m.meta, '{checkinDoorKiosk,doorSales}', false) as door
      from events.events e
      cross join lateral (select case when jsonb_typeof(e.metadata) = 'object' then e.metadata else '{}'::jsonb end as meta) m
      left join lateral (select s.config from events.checkin_settings s where s.project_id = e.project_id and s.deleted_at is null limit 1) s on true
      cross join lateral (select case when jsonb_typeof(s.config) = 'object' then s.config else '{}'::jsonb end as cfg) c
     where e.id = p_event and e.deleted_at is null) x;
$$;

-- The gate and zone names a role may work, or null when it may work everywhere.
create or replace function events.door_scope(p_rules jsonb, p_role jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when p_rules ->> 'gates' = 'true' and coalesce(p_role ->> 'type', '') = 'staff' and jsonb_array_length(x.gates || x.zones) > 0 then
    jsonb_build_object(
      'gates', (select coalesce(jsonb_agg(distinct btrim(c ->> 'name')), '[]'::jsonb) from jsonb_array_elements(events.as_list(p_rules #> '{catalog,gates}')) c where jsonb_exists(x.gates, c ->> 'id')),
      'zones', (select coalesce(jsonb_agg(distinct btrim(c ->> 'name')), '[]'::jsonb) from jsonb_array_elements(events.as_list(p_rules #> '{catalog,zones}')) c where jsonb_exists(x.zones, c ->> 'id'))) end
  from (select events.as_list(p_role #> '{permissions,gates}') as gates, events.as_list(p_role #> '{permissions,zones}') as zones) x;
$$;

create or replace function events.door_has(p_names jsonb, p_name text)
returns boolean
language sql immutable set search_path = ''
as $$ select exists (select 1 from jsonb_array_elements_text(events.as_list(p_names)) n where lower(btrim(n)) = lower(btrim(coalesce(p_name, '')))); $$;

-- A role limited to gates and zones works at those gates and in those zones, nowhere else. The dashboard and API keys have their own access rules.
create or replace function events.door_refusal(p_rules jsonb, p_role jsonb, p_method text, p_gate text, p_zone text)
returns text
language plpgsql stable set search_path = ''
as $$
declare
  v_type text := coalesce(p_role ->> 'type', '');
  v_scope jsonb;
  v_gate text := nullif(btrim(coalesce(p_gate, '')), '');
  v_zone text := nullif(btrim(coalesce(p_zone, '')), '');
begin
  if v_type = 'self' then
    if p_rules #>> '{self,on}' is distinct from 'true' then return 'self_off'; end if;
    if p_rules ->> 'checkId' = 'true' then return 'check_id'; end if;
    return null;
  end if;
  if v_type = 'kiosk' then
    if p_rules #>> '{kiosk,on}' is distinct from 'true' then return 'kiosk_off'; end if;
    if p_method = 'self' and p_rules #>> '{kiosk,checkin}' is distinct from 'true' then return 'kiosk_checkin_off'; end if;
    if p_method = 'self' and p_rules ->> 'checkId' = 'true' then return 'check_id'; end if;
    return null;
  end if;
  if v_type = 'issue' then return 'code_not_allowed'; end if;
  if v_type <> 'staff' then return null; end if;
  if p_method = 'api' and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role' then return null; end if;
  if p_method = 'door' then
    if p_role #>> '{permissions,canSell}' is distinct from 'true' then return 'code_not_allowed'; end if;
    if p_rules #>> '{door,on}' is distinct from 'true' then return 'door_off'; end if;
    return null;
  end if;

  if p_role #>> '{permissions,canScan}' is distinct from 'true' then return 'code_not_allowed'; end if;
  if p_rules #>> '{scanner,on}' is distinct from 'true' then return 'scanner_off'; end if;
  if p_method = 'qr' and p_rules #>> '{scanner,qr}' is distinct from 'true' then return 'qr_off'; end if;
  if p_method <> 'qr' and p_rules #>> '{scanner,manual}' is distinct from 'true' then return 'manual_off'; end if;

  v_scope := events.door_scope(p_rules, p_role);
  if v_scope is null then return null; end if;
  if v_zone is not null then
    if not events.door_has(v_scope -> 'zones', v_zone) then return 'zone_not_allowed'; end if;
    if v_gate is not null and jsonb_array_length(v_scope -> 'gates') > 0 and not events.door_has(v_scope -> 'gates', v_gate) then return 'gate_not_allowed'; end if;
    return null;
  end if;
  if v_gate is null then return 'place_needed'; end if;
  return case when events.door_has(v_scope -> 'gates', v_gate) then null else 'gate_not_allowed' end;
end;
$$;

-- The tickets a zone is for, as the event editor saved them; empty means every ticket.
create or replace function events.zone_tickets(p_rules jsonb, p_metadata jsonb, p_zone text)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when p_rules ->> 'gates' = 'true' and nullif(btrim(coalesce(p_zone, '')), '') is not null then coalesce(
    (select events.as_list(z -> 'ticketIds') from jsonb_array_elements(events.as_list(p_metadata #> '{checkinGates,zones}')) z
      where lower(btrim(coalesce(z ->> 'name', ''))) = lower(btrim(p_zone)) limit 1), '[]'::jsonb) else '[]'::jsonb end;
$$;

-- How many people an order's tickets let in, counting only the ticket types in p_tickets.
create or replace function events.order_places(p_order jsonb, p_event jsonb, p_tickets jsonb)
returns integer
language sql stable set search_path = ''
as $$
  select case
    when jsonb_typeof(p_order #> '{metadata,lines}') = 'array' and jsonb_array_length(p_order #> '{metadata,lines}') > 0 then
      (select coalesce(sum(greatest(1, coalesce(events.as_number(l ->> 'qty'), 1))) filter (where jsonb_exists(p_tickets, l ->> 'ticketId')), 0)::integer
         from jsonb_array_elements(p_order #> '{metadata,lines}') l)
    when jsonb_typeof(p_order #> '{metadata,bundle,items}') = 'array' then
      (select coalesce(sum(greatest(1, coalesce(events.as_number(i ->> 'qty'), 1))) filter (where jsonb_exists(p_tickets, i ->> 'ticketId')), 0)::integer
         from jsonb_array_elements(p_order #> '{metadata,bundle,items}') i) * greatest(1, coalesce((p_order ->> 'quantity')::integer, 1))
    when exists (
      select 1 from jsonb_array_elements(events.as_list(p_event -> 'tickets')) t
       where jsonb_exists(p_tickets, t ->> 'id')
         and (t ->> 'id' = p_order #>> '{metadata,tierId}'
           -- Orders from before ticket ids were kept only have the ticket's name.
           or (coalesce(p_order #>> '{metadata,tierId}', '') = '' and lower(btrim(t ->> 'name')) = lower(btrim(coalesce(p_order ->> 'ticket_name', ''))))))
      then greatest(1, coalesce((p_order ->> 'quantity')::integer, 1))
    else 0 end;
$$;

-- Null: the zone is open to every ticket. A guest on the list without a ticket of their own counts through the orders under their email.
create or replace function events.zone_places(p_event uuid, p_zone text, p_registration uuid, p_order uuid)
returns integer
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_meta jsonb;
  v_tickets jsonb;
begin
  select e.metadata into v_meta from events.events e where e.id = p_event;
  v_tickets := events.zone_tickets(events.door_rules(p_event), v_meta, p_zone);
  if jsonb_array_length(v_tickets) = 0 then return null; end if;
  if p_order is not null then
    return (select coalesce(sum(events.order_places(to_jsonb(o), v_meta, v_tickets)), 0) from events.event_orders o where o.id = p_order and o.event_id = p_event);
  end if;
  return (select coalesce(sum(events.order_places(to_jsonb(o), v_meta, v_tickets)), 0)
            from events.registrations r join events.event_orders o on o.event_id = r.event_id and lower(btrim(o.buyer_email)) = lower(btrim(r.email))
           where r.id = p_registration and r.event_id = p_event and coalesce(btrim(r.email), '') <> ''
             and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total));
end;
$$;

-- Whether a guest can check themselves in now: on the event's days, until six in the morning after the last one. An event without a date has no such limit.
create or replace function events.door_day(p_event uuid, p_now timestamptz default now())
returns text
language sql stable security definer set search_path = ''
as $$
  select case when e.event_date is null then 'open'
    when x.at < e.event_date::timestamp then 'early'
    when x.at >= greatest(e.event_date, x.last)::timestamp + interval '30 hours' then 'over'
    else 'open' end
  from events.events e
  cross join lateral (select p_now at time zone events.safe_zone(e.timezone) as at,
    -- The last day as the editor saved it, counted from the first of its month so a day that doesn't exist can't fail.
    (select max(to_date(left(d, 7) || '-01', 'YYYY-MM-DD') + (substr(d, 9, 2)::integer - 1)) from unnest(array[e.metadata #>> '{location,ends}', e.metadata ->> 'endDate']) d
      where d ~ '^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])') as last) x
  where e.id = p_event and e.deleted_at is null;
$$;

-- Everyone who can turn up, with whether they are inside this session and zone. A buyer's own place on the guest list is their order, listed once.
create or replace function events.door_list(p_event uuid, p_query text default '', p_session text default null, p_zone text default null)
returns table (kind text, registration_id uuid, order_id uuid, name text, email text, phone text, ticket_code text, ticket_name text, party integer, status text, admissible boolean, inside boolean, listed_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with q as materialized (
    select lower(btrim(coalesce(p_query, ''))) as text, upper(btrim(coalesce(p_query, ''))) as code, lower(replace(btrim(coalesce(p_query, '')), '-', '')) as hex
  ), hits as materialized (
    select 'registration'::text as kind, r.id as ref, coalesce(r.name, '') as name, coalesce(r.email, '') as email, coalesce(r.phone, '') as phone, ''::text as ticket,
           greatest(1, coalesce(r.party_size, 1)) as party, coalesce(r.status, '') as status, coalesce(r.status, '') in ('Confirmed', 'Checked-in') as admissible, r.created_at
      from events.registrations r cross join q
     where r.event_id = p_event and r.deleted_at is null
       and (q.text = '' or position(q.text in lower(coalesce(r.name, ''))) > 0 or position(q.text in lower(coalesce(r.email, ''))) > 0
         or upper(left(replace(r.id::text, '-', ''), 8)) = q.code or replace(r.id::text, '-', '') = q.hex)
       and not exists (select 1 from events.event_orders o where o.event_id = p_event and coalesce(btrim(r.email), '') <> '' and lower(btrim(o.buyer_email)) = lower(btrim(r.email)))
    union all
    select 'order', o.id, coalesce(o.buyer_name, ''), coalesce(o.buyer_email, ''), '', coalesce(o.ticket_name, ''), greatest(1, coalesce(o.quantity, 1)),
           case when o.cancelled_at is not null or o.status = 'cancelled' then 'Cancelled'
                when events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total) then 'Refunded' else 'Confirmed' end,
           not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total), o.created_at
      from events.event_orders o cross join q
     where o.event_id = p_event
       and (q.text = '' or position(q.text in lower(coalesce(o.buyer_name, ''))) > 0 or position(q.text in lower(coalesce(o.buyer_email, ''))) > 0
         or upper(left(replace(o.id::text, '-', ''), 8)) = q.code or replace(o.id::text, '-', '') = q.hex)
    union all
    -- A code that moved on with a transfer, found only by that code.
    select 'order', t.old_order_id, coalesce(t.from_name, ''), '', '', '', 1, 'Transferred', false, t.created_at
      from events.ticket_transfers t cross join q
     where t.event_id = p_event and t.old_order_id is not null and t.status = 'Completed'
       and (upper(left(replace(t.old_order_id::text, '-', ''), 8)) = q.code or replace(t.old_order_id::text, '-', '') = q.hex)
  ), moves as materialized (
    select a.registration_id, a.order_id, a.status, a.checked_in_at, a.created_at, lower(btrim(coalesce(r.email, ''))) as guest_email, lower(btrim(coalesce(o.buyer_email, ''))) as buyer_email
      from events.checkin_attendance a
      left join events.registrations r on r.id = a.registration_id and r.deleted_at is null
      left join events.event_orders o on o.id = a.order_id
     where a.event_id = p_event and a.deleted_at is null and a.status in ('in', 'out')
       and a.session_id is not distinct from nullif(btrim(coalesce(p_session, '')), '')
       and lower(coalesce(btrim(a.zone), '')) = lower(coalesce(btrim(p_zone), ''))
  ), linked as (
    select h.ref, m.status, m.checked_in_at, m.created_at from hits h join moves m on m.order_id = h.ref where h.kind = 'order'
    union all
    select h.ref, m.status, m.checked_in_at, m.created_at from hits h join moves m on m.registration_id = h.ref where h.kind = 'registration'
    union all
    select h.ref, m.status, m.checked_in_at, m.created_at from hits h join moves m on m.guest_email = lower(btrim(h.email)) where h.kind = 'order' and m.guest_email <> ''
  ), latest as (
    select distinct on (l.ref) l.ref, l.status from linked l order by l.ref, l.checked_in_at desc, l.created_at desc
  )
  select h.kind, case when h.kind = 'registration' then h.ref end, case when h.kind = 'order' then h.ref end, h.name, h.email, h.phone,
         upper(left(replace(h.ref::text, '-', ''), 8)), h.ticket, h.party, h.status, h.admissible, coalesce(l.status = 'in', false), h.created_at
    from hits h left join latest l on l.ref = h.ref;
$$;

-- 3. A guest checking in with their own code -----------------------------------------------
-- p_ticket is the full id a ticket's QR code holds. The short number is only taken with the email the ticket was booked under, and only when a QR code isn't required.
create or replace function events.self_checkin(p_event uuid, p_ticket uuid, p_number text default '', p_email text default '', p_client uuid default null, p_now timestamptz default now())
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rules jsonb := events.door_rules(p_event);
  v_day text := events.door_day(p_event, p_now);
  v_number text := upper(regexp_replace(coalesce(p_number, ''), '[^0-9A-Za-z]', '', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_order uuid;
  v_registration uuid;
  v_result jsonb;
begin
  if v_rules is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_rules #>> '{self,on}' is distinct from 'true' then return jsonb_build_object('ok', false, 'reason', 'self_off'); end if;
  if v_rules ->> 'checkId' = 'true' then return jsonb_build_object('ok', false, 'reason', 'check_id'); end if;
  if v_day <> 'open' then return jsonb_build_object('ok', false, 'reason', v_day); end if;

  if p_ticket is not null then
    select o.id into v_order from events.event_orders o where o.id = p_ticket and o.event_id = p_event;
    if v_order is null then
      select r.id into v_registration from events.registrations r where r.id = p_ticket and r.event_id = p_event and r.deleted_at is null;
    end if;
    if v_order is null and v_registration is null then
      return jsonb_build_object('ok', false, 'reason', case when exists (
        select 1 from events.ticket_transfers t where t.old_order_id = p_ticket and t.event_id = p_event and t.status = 'Completed') then 'transferred' else 'not_found' end);
    end if;
  elsif v_rules #>> '{self,requireQr}' = 'true' then
    return jsonb_build_object('ok', false, 'reason', 'code_needed');
  else
    if v_number ~ '^[0-9A-F]{8}$' and v_email <> '' then
      select o.id into v_order from events.event_orders o
       where o.event_id = p_event and upper(left(replace(o.id::text, '-', ''), 8)) = v_number and lower(btrim(o.buyer_email)) = v_email limit 1;
      if v_order is null then
        select r.id into v_registration from events.registrations r
         where r.event_id = p_event and r.deleted_at is null and upper(left(replace(r.id::text, '-', ''), 8)) = v_number and lower(btrim(r.email)) = v_email limit 1;
      end if;
    end if;
    if v_order is null and v_registration is null then return jsonb_build_object('ok', false, 'reason', 'no_match'); end if;
  end if;

  v_result := events.checkin_with_payment(p_event, v_registration, events.checkin_admit_core(
    p_event, '{"name": "Self check-in", "type": "self"}'::jsonb, v_registration, v_order, '', null, null, null, null, 'self', 'Self check-in', p_client, null, null, null, false));
  return v_result || jsonb_build_object('seats', coalesce((select s.found_seats from events.checkin_seats(p_event, array[v_order]) s limit 1), '[]'::jsonb));
end;
$$;

-- 4. Name-search Lookup: tickets and guests together, a page at a time ------------------------
create or replace function events.checkin_lookup(p_event uuid, p_query text default '', p_filter text default 'all', p_status text default 'all', p_sort text default 'name-asc', p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_out jsonb;
begin
  if not events.event_allows(p_event, 'events.check_in.view') then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  with l as materialized (
    select * from events.door_list(p_event, p_query)
     where (p_status = 'all' or status = p_status) and (p_filter = 'all' or inside = (p_filter = 'in'))
  ), page as (
    select l.*, row_number() over (order by
        case when p_sort = 'name-asc' then lower(l.name) end, case when p_sort = 'name-desc' then lower(l.name) end desc,
        case when p_sort = 'party-desc' then l.party end desc, case when p_sort = 'recent' then l.listed_at end desc, lower(l.name), coalesce(l.order_id, l.registration_id)) as n
      from l order by n limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total', (select count(*) from l),
    'checkId', events.door_rules(p_event) -> 'checkId',
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', p.kind, 'registrationId', p.registration_id, 'orderId', p.order_id, 'name', p.name, 'email', p.email, 'ticketCode', p.ticket_code, 'ticketName', p.ticket_name,
        'partySize', p.party, 'status', p.status, 'admissible', p.admissible, 'checkedIn', p.inside, 'seats', coalesce(s.found_seats, '[]'::jsonb)) order by p.n)
      from page p left join events.checkin_seats(p_event, (select array_agg(x.order_id) from page x where x.order_id is not null)) s on s.for_order = p.order_id), '[]'::jsonb))
    into v_out;
  return v_out;
end;
$$;

-- 5. The staff functions, now asking the rules above ----------------------------------------

-- A guest let in by their ticket is also inside when their own place on the guest list is looked up.
CREATE OR REPLACE FUNCTION events.checkin_scope_state(p_event uuid, p_registration uuid, p_order uuid, p_email text, p_session text, p_zone text)
 RETURNS TABLE(inside boolean, exited boolean, last_id uuid, last_at timestamp with time zone, last_gate text, last_device text, last_offline boolean, party integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
  with moves as (
    select a.id, a.status, a.checked_in_at, a.created_at, a.gate, a.device_id, a.admitted_offline, a.party_size
    from events.checkin_attendance a
    where a.event_id = p_event
      and a.deleted_at is null
      and a.status in ('in', 'out')
      and a.session_id is not distinct from p_session
      and lower(coalesce(btrim(a.zone), '')) = lower(coalesce(btrim(p_zone), ''))
      and (
        (p_registration is not null and (
          a.registration_id = p_registration
          or a.order_id in (
            select o.id from events.registrations r
            join events.event_orders o on o.event_id = r.event_id and lower(btrim(o.buyer_email)) = lower(btrim(r.email))
            where r.id = p_registration and r.event_id = p_event and coalesce(btrim(r.email), '') <> ''
          )
        ))
        or (p_order is not null and (
          a.order_id = p_order
          or (coalesce(btrim(p_email), '') <> '' and a.registration_id in (
            select r.id from events.registrations r
            where r.event_id = p_event and r.deleted_at is null
              and lower(btrim(r.email)) = lower(btrim(p_email))
          ))
        ))
      )
  ),
  latest as (
    select status, party_size from moves order by checked_in_at desc, created_at desc limit 1
  ),
  latest_in as (
    select id, checked_in_at, gate, device_id, admitted_offline
    from moves where status = 'in'
    order by checked_in_at desc, created_at desc limit 1
  )
  select
    coalesce((select status = 'in' from latest), false),
    exists (select 1 from moves where status = 'out'),
    (select id from latest_in),
    (select checked_in_at from latest_in),
    (select gate from latest_in),
    (select device_id from latest_in),
    coalesce((select admitted_offline from latest_in), false),
    coalesce((select party_size from latest), 1);
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_admit_core(p_event uuid, p_role jsonb, p_registration uuid, p_order uuid, p_name text, p_ticket_code text, p_gate text, p_zone text, p_session text, p_method text, p_staff text, p_client_id uuid, p_device text, p_scanned_at timestamp with time zone, p_override_reason text, p_offline boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_project uuid;
  v_cfg jsonb;
  v_session text := nullif(btrim(coalesce(p_session, '')), '');
  v_zone text := nullif(btrim(coalesce(p_zone, '')), '');
  v_gate text := nullif(btrim(coalesce(p_gate, '')), '');
  v_device text := left(nullif(btrim(coalesce(p_device, '')), ''), 64);
  v_reason text := nullif(btrim(coalesce(p_override_reason, '')), '');
  v_method text := coalesce(nullif(btrim(coalesce(p_method, '')), ''), 'manual');
  v_staff text := nullif(btrim(coalesce(p_staff, '')), '');
  v_name text := coalesce(p_name, '');
  v_email text := '';
  v_code text := nullif(btrim(coalesce(p_ticket_code, '')), '');
  v_party integer := 1;
  v_offline boolean := coalesce(p_offline, false);
  v_can_override boolean := coalesce(p_role #>> '{permissions,canOverride}', 'false') = 'true';
  v_reg events.registrations;
  v_order events.event_orders;
  v_prev events.checkin_attendance;
  v_conflict events.checkin_conflicts;
  v_state record;
  v_cap events.checkin_capacity;
  v_has_cap boolean;
  v_reentry text;
  v_occ integer;
  v_at timestamptz := now();
  v_id uuid;
  v_conflict_id uuid;
  v_blocked text;
  v_over boolean := false;
  v_override boolean := false;
  v_rules jsonb := events.door_rules(p_event);
  v_places integer;
begin
  select project_id into v_project from events.events where id = p_event;
  select s.config into v_cfg from events.checkin_settings s
    where s.project_id = v_project and s.deleted_at is null limit 1;
  v_cfg := coalesce(v_cfg, '{}'::jsonb);

  -- Trust the device clock only within a sane window.
  if p_scanned_at is not null and p_scanned_at between now() - interval '48 hours' and now() + interval '5 minutes' then
    v_at := least(p_scanned_at, now());
  end if;

  -- One ticket at a time, so two scanners (or a replayed queue) can't both admit it.
  perform pg_advisory_xact_lock(hashtext('checkin:' || coalesce(p_registration, p_order, p_client_id)::text));

  -- Idempotent replay: the same client_id always gets its original outcome.
  if p_client_id is not null then
    select * into v_prev from events.checkin_attendance where client_id = p_client_id;
    if v_prev.id is not null then
      return jsonb_build_object('ok', true, 'already', false, 'replay', true, 'id', v_prev.id,
        'name', v_prev.attendee_name, 'party', v_prev.party_size, 'zone', coalesce(v_prev.zone, ''),
        'overCapacity', v_prev.over_capacity, 'at', v_prev.checked_in_at);
    end if;
    select * into v_conflict from events.checkin_conflicts where client_id = p_client_id;
    if v_conflict.id is not null then
      return jsonb_build_object('ok', false,
        'already', v_conflict.kind in ('duplicate', 'reentry'),
        'blocked', v_conflict.kind = 'invalid_ticket',
        'reason', coalesce(v_conflict.reason, case when v_conflict.kind = 'reentry' then 'no_reentry' else 'inside' end),
        'replay', true, 'conflict', true, 'conflictId', v_conflict.id, 'name', v_conflict.attendee_name,
        'firstAt', v_conflict.first_at, 'firstGate', v_conflict.first_gate, 'firstDevice', v_conflict.first_device_id);
    end if;
  end if;

  if p_registration is not null then
    select * into v_reg from events.registrations
      where id = p_registration and event_id = p_event and deleted_at is null;
    if v_reg.id is null then
      v_blocked := 'not_found';
    else
      if v_name = '' then v_name := coalesce(v_reg.name, ''); end if;
      v_party := greatest(1, coalesce(v_reg.party_size, 1));
      if coalesce(v_reg.status, '') not in ('Confirmed', 'Checked-in') then
        v_blocked := lower(coalesce(nullif(v_reg.status, ''), 'unknown'));
      end if;
    end if;
  elsif p_order is not null then
    select * into v_order from events.event_orders
      where id = p_order and event_id = p_event;
    if v_order.id is null then
      v_blocked := case when exists (select 1 from events.ticket_transfers t
        where t.old_order_id = p_order and t.event_id = p_event and t.status = 'Completed') then 'transferred' else 'not_found' end;
    else
      if v_name = '' then v_name := coalesce(v_order.buyer_name, ''); end if;
      v_email := lower(btrim(coalesce(v_order.buyer_email, '')));
      v_party := greatest(1, coalesce(v_order.quantity, 1));
      if v_order.cancelled_at is not null or v_order.status = 'cancelled' then
        v_blocked := 'cancelled';
      elsif v_order.status = 'refunded' or (v_order.total > 0 and v_order.refunded_total >= v_order.total) then
        v_blocked := 'refunded';
      end if;
    end if;
  end if;

  if v_code is null and coalesce(p_registration, p_order) is not null then
    v_code := upper(substring(replace(coalesce(p_registration, p_order)::text, '-', ''), 1, 8));
  end if;

  v_blocked := coalesce(events.door_refusal(v_rules, p_role, v_method, v_gate, v_zone), v_blocked);

  -- A zone kept for some tickets lets in only as many people as those tickets are for.
  if v_blocked is null and v_zone is not null and coalesce(p_registration, p_order) is not null then
    v_places := events.zone_places(p_event, v_zone, p_registration, p_order);
    if v_places = 0 then
      v_blocked := 'no_zone_access';
    elsif v_places is not null then
      v_party := least(v_party, v_places);
    end if;
  end if;

  if v_blocked is not null then
    -- The guest already walked in on an offline device: keep it for review rather than drop it.
    if v_offline and p_client_id is not null then
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         client_id, device_id, gate, method, staff, scanned_at, reason)
      values
        (v_project, p_event, 'invalid_ticket', p_registration, p_order, v_name, v_code, v_session, v_zone,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at, v_blocked)
      on conflict (client_id) where client_id is not null do nothing
      returning id into v_conflict_id;
    end if;
    return jsonb_build_object('ok', false, 'already', false, 'blocked', true, 'reason', v_blocked,
      'name', v_name, 'conflict', v_conflict_id is not null, 'conflictId', v_conflict_id);
  end if;

  select * into v_state
    from events.checkin_scope_state(p_event, p_registration, p_order, v_email, v_session, v_zone);

  select * into v_cap from events.checkin_capacity c
    where c.event_id = p_event and c.deleted_at is null
      and (
        (v_zone is not null and c.zone_key <> '' and lower(btrim(c.zone_name)) = lower(v_zone))
        or (v_zone is null and v_session is null and c.zone_key = '')
      )
    limit 1;
  v_has_cap := v_cap.id is not null and v_cap.hard_cap is not null;
  v_reentry := case
    when v_cap.id is not null and v_cap.reentry <> 'inherit' then v_cap.reentry
    else coalesce(nullif(v_cfg #>> '{checkinApp,reentry}', ''), 'once')
  end;

  if coalesce(p_registration, p_order) is not null
     and (v_state.inside or (v_state.exited and v_reentry = 'once')) then
    if v_offline and p_client_id is not null and v_state.last_device is distinct from v_device then
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         first_attendance_id, first_at, first_gate, first_device_id, first_offline,
         client_id, device_id, gate, method, staff, scanned_at, reason)
      values
        (v_project, p_event, case when v_state.inside then 'duplicate' else 'reentry' end,
         p_registration, p_order, v_name, v_code, v_session, v_zone,
         v_state.last_id, v_state.last_at, v_state.last_gate, v_state.last_device, v_state.last_offline,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at,
         case when v_state.inside then 'inside' else 'no_reentry' end)
      on conflict (client_id) where client_id is not null do nothing
      returning id into v_conflict_id;
    end if;
    return jsonb_build_object('ok', false, 'already', true,
      'reason', case when v_state.inside then 'inside' else 'no_reentry' end,
      'name', v_name, 'party', v_party,
      'firstAt', v_state.last_at, 'firstGate', v_state.last_gate, 'firstDevice', v_state.last_device,
      'conflict', v_conflict_id is not null, 'conflictId', v_conflict_id);
  end if;

  -- Online admits enforce the hard cap; the per-zone lock keeps concurrent gates from overshooting it.
  if v_has_cap and not v_offline then
    perform pg_advisory_xact_lock(hashtext('checkin-cap:' || p_event::text || ':' || lower(coalesce(v_zone, ''))));
    v_occ := events.checkin_zone_occupancy(p_event, v_zone);
    if v_occ + v_party > v_cap.hard_cap then
      if v_reason is not null and v_can_override then
        v_override := true;
      else
        return jsonb_build_object('ok', false, 'already', false, 'capacity', true, 'reason', 'capacity_full',
          'name', v_name, 'party', v_party, 'zone', coalesce(v_zone, ''), 'occupancy', v_occ,
          'cap', v_cap.hard_cap, 'canOverride', v_can_override);
      end if;
    end if;
  end if;

  begin
    insert into events.checkin_attendance
      (event_id, project_id, registration_id, order_id, attendee_name, ticket_code,
       gate, zone, session_id, method, checked_in_by, status, checked_in_at, party_size,
       client_id, device_id, admitted_offline, scanned_at, metadata)
    values
      (p_event, v_project, p_registration, p_order, v_name, v_code,
       v_gate, v_zone, v_session, v_method, v_staff, 'in', v_at, v_party,
       p_client_id, v_device, v_offline, p_scanned_at,
       jsonb_build_object('party', v_party)
         || case when v_override then '{"override": true}'::jsonb else '{}'::jsonb end
         || case when coalesce(v_state.exited, false) then '{"reentry": true}'::jsonb else '{}'::jsonb end)
    returning id into v_id;
  exception when unique_violation then
    select * into v_prev from events.checkin_attendance where client_id = p_client_id;
    return jsonb_build_object('ok', true, 'already', false, 'replay', true, 'id', v_prev.id,
      'name', v_prev.attendee_name, 'party', v_prev.party_size, 'zone', coalesce(v_prev.zone, ''),
      'overCapacity', v_prev.over_capacity, 'at', v_prev.checked_in_at);
  end;

  if v_has_cap then
    if v_override then
      insert into events.capacity_overrides
        (project_id, event_id, attendance_id, zone, registration_id, order_id, attendee_name, party_size,
         occupancy, cap, reason, role_id, role_name, staff, device_id)
      values
        (v_project, p_event, v_id, coalesce(v_zone, ''), p_registration, p_order, v_name, v_party,
         v_occ, v_cap.hard_cap, v_reason, nullif(p_role->>'id', '')::uuid, coalesce(p_role->>'name', ''),
         v_staff, v_device);
    end if;
    v_occ := events.checkin_zone_occupancy(p_event, v_zone);
    -- An offline admit that lands past the cap is kept (the guest is inside) but flagged for both screens.
    if v_offline and v_occ > v_cap.hard_cap then
      v_over := true;
      update events.checkin_attendance set over_capacity = true where id = v_id;
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         client_id, device_id, gate, method, staff, scanned_at, attendance_id, occupancy, cap, reason)
      values
        (v_project, p_event, 'over_capacity', p_registration, p_order, v_name, v_code, v_session, v_zone,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at, v_id, v_occ, v_cap.hard_cap, 'over_capacity')
      on conflict (client_id) where client_id is not null do nothing;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'already', false, 'id', v_id, 'name', v_name, 'party', v_party,
    'zone', coalesce(v_zone, ''), 'at', v_at,
    'occupancy', case when v_has_cap then v_occ end,
    'cap', case when v_has_cap then v_cap.hard_cap end,
    'warnPct', case when v_has_cap then v_cap.warn_pct end,
    'overCapacity', v_over, 'override', v_override, 'reentry', coalesce(v_state.exited, false));
end;
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_exit(p_event uuid, p_code text, p_registration uuid DEFAULT NULL::uuid, p_order uuid DEFAULT NULL::uuid, p_name text DEFAULT ''::text, p_gate text DEFAULT NULL::text, p_zone text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_method text DEFAULT 'manual'::text, p_staff text DEFAULT NULL::text, p_client_id uuid DEFAULT NULL::uuid, p_device text DEFAULT NULL::text, p_scanned_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_role jsonb;
  v_refused text;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  -- Leaving follows the same places as coming in; how the ticket was read doesn't matter.
  v_refused := events.door_refusal(events.door_rules(p_event) || '{"scanner": {"on": true, "qr": true, "manual": true}}'::jsonb, v_role, 'manual', p_gate, p_zone);
  if v_refused is not null then
    return jsonb_build_object('ok', false, 'exited', false, 'blocked', true, 'reason', v_refused, 'name', coalesce(p_name, ''));
  end if;
  return events.checkin_exit_core(p_event, p_registration, p_order, p_name, p_gate, p_zone, p_session,
    p_method, p_staff, p_client_id, p_device, p_scanned_at, false);
end;
$function$
;

-- The zone is new: without it a guest who came in at the door looked already checked in at every zone.
drop function if exists events.checkin_search(uuid, text, text, text);
create or replace function events.checkin_search(p_event uuid, p_code text, p_query text, p_session text default null, p_zone text default null)
returns table (kind text, registration_id uuid, order_id uuid, name text, email text, ticket_code text, ticket_name text, party_size integer, status text, admissible boolean, checked_in boolean, seats jsonb)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role jsonb := events.checkin_validate_code(p_event, p_code);
  v_query text := btrim(coalesce(p_query, ''));
begin
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  -- An issue desk has its own search, so its code doesn't open the door's.
  if v_role ->> 'type' = 'issue' then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  -- A kiosk stands in public: it needs a real part of a name and never shows an address.
  if v_role ->> 'type' = 'kiosk' and length(v_query) < 3 then return; end if;
  return query
    with hits as (select l.* from events.door_list(p_event, v_query, p_session, p_zone) l order by lower(l.name), coalesce(l.order_id, l.registration_id) limit 25)
    select h.kind, h.registration_id, h.order_id, h.name, case when v_role ->> 'type' = 'kiosk' then '' else h.email end, h.ticket_code, h.ticket_name, h.party, h.status, h.admissible, h.inside,
           coalesce(s.found_seats, '[]'::jsonb)
      from hits h
      left join events.checkin_seats(p_event, (select array_agg(x.order_id) from hits x where x.order_id is not null)) s on s.for_order = h.order_id
     order by lower(h.name), coalesce(h.order_id, h.registration_id);
end;
$$;

-- People inside now, and people expected: a ticket for four counts four.
create or replace function events.checkin_stats(p_event uuid, p_code text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_project uuid;
begin
  if events.checkin_validate_code(p_event, p_code) is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  select e.project_id into v_project from events.events e where e.id = p_event;
  return jsonb_build_object('checkedIn', events.report_inside(p_event),
    'expected', (select coalesce(sum(p.party) filter (where p.kind <> 'extra'), 0) from events.report_people(v_project, array[p_event]) p));
end;
$$;

-- What a staff page needs to show only what its code may do. The rules travel in checkin_snapshot too, for a device without signal.
create or replace function events.door_setup(p_event uuid, p_role jsonb)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select (x.rules - 'catalog') || jsonb_build_object('scope', events.door_scope(x.rules, p_role)) from (select events.door_rules(p_event) as rules) x; $$;

CREATE OR REPLACE FUNCTION events.checkin_snapshot(p_event uuid, p_code text, p_device text DEFAULT NULL::text, p_route text DEFAULT NULL::text, p_app_version text DEFAULT NULL::text, p_agent text DEFAULT NULL::text, p_queued integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_role jsonb;
  v_event events.events;
  v_cfg jsonb;
  v_offline jsonb;
  v_enabled boolean;
  v_refresh integer;
  v_allow_capped boolean;
  v_reentry text;
  v_caps jsonb;
  v_tickets jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_sells boolean;
  v_rules jsonb := events.door_rules(p_event);
  v_kept jsonb;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null or v_role ->> 'type' = 'issue' then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  select * into v_event from events.events where id = p_event and deleted_at is null;
  select s.config into v_cfg from events.checkin_settings s
    where s.project_id = v_event.project_id and s.deleted_at is null limit 1;
  v_cfg := coalesce(v_cfg, '{}'::jsonb);
  v_offline := coalesce(v_cfg->'offline', '{}'::jsonb);

  -- Per-event switch, then the project default, then the older Check-in App "Offline caching" toggle.
  v_enabled := coalesce(
    case when jsonb_typeof(v_offline #> array['events', p_event::text]) = 'boolean'
      then (v_offline #>> array['events', p_event::text])::boolean end,
    case when jsonb_typeof(v_offline->'enabled') = 'boolean' then (v_offline->>'enabled')::boolean end,
    case when jsonb_typeof(v_cfg #> '{checkinApp,offlineCache}') = 'boolean'
      then (v_cfg #>> '{checkinApp,offlineCache}')::boolean end,
    false);
  v_refresh := least(120, greatest(1, coalesce(
    case when jsonb_typeof(v_offline->'refreshMinutes') = 'number' then round((v_offline->>'refreshMinutes')::numeric)::integer end,
    5)));
  v_allow_capped := coalesce(
    case when jsonb_typeof(v_offline->'allowCappedZones') = 'boolean' then (v_offline->>'allowCappedZones')::boolean end,
    false);
  v_reentry := coalesce(nullif(v_cfg #>> '{checkinApp,reentry}', ''), 'once');

  select coalesce(jsonb_agg(jsonb_build_object(
      'zoneKey', c.zone_key, 'zone', c.zone_name, 'hardCap', c.hard_cap, 'warnPct', c.warn_pct, 'reentry', c.reentry
    )), '[]'::jsonb)
    into v_caps
    from events.checkin_capacity c
    where c.event_id = p_event and c.deleted_at is null;

  v_sells := events.event_sells_tickets(v_event.metadata);
  -- Zones kept for some tickets, so a device without signal can refuse the others: zone name -> ticket ids.
  select coalesce(jsonb_object_agg(lower(btrim(z ->> 'name')), z -> 'ticketIds'), '{}'::jsonb) into v_kept
    from jsonb_array_elements(events.as_list(v_event.metadata #> '{checkinGates,zones}')) z
    where v_rules ->> 'gates' = 'true' and btrim(coalesce(z ->> 'name', '')) <> '' and jsonb_array_length(events.as_list(z -> 'ticketIds')) > 0;
  if v_enabled then
    with att as (
      select a.registration_id, a.order_id, coalesce(a.session_id, '') as s,
             lower(coalesce(btrim(a.zone), '')) as zk, a.status, a.checked_in_at as moved_at, a.created_at,
             a.gate, a.device_id
      from events.checkin_attendance a
      where a.event_id = p_event and a.deleted_at is null and a.status in ('in', 'out')
    ),
    reg_email as (
      select r.id, lower(btrim(r.email)) as em
      from events.registrations r
      where r.event_id = p_event and r.deleted_at is null and coalesce(btrim(r.email), '') <> ''
    ),
    ord as (
      select o.id, o.buyer_name, o.buyer_email, o.ticket_name, o.quantity, o.status, o.cancelled_at,
             o.total, o.refunded_total, lower(btrim(coalesce(o.buyer_email, ''))) as em
      from events.event_orders o
      where o.event_id = p_event
    ),
    linked as (
      select att.registration_id as tid, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att where att.registration_id is not null
      union all
      select att.order_id, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att where att.order_id is not null
      union all
      select ord.id, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att
      join reg_email re on re.id = att.registration_id
      join ord on ord.em = re.em and ord.em <> ''
    ),
    scope_rows as (
      select tid, s, zk,
        (array_agg(status order by moved_at desc, created_at desc))[1] = 'in' as inside,
        bool_or(status = 'out') as exited,
        (array_agg(moved_at order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_at,
        (array_agg(gate order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_gate,
        (array_agg(device_id order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_device
      from linked
      group by tid, s, zk
    ),
    scopes as (
      select tid, jsonb_object_agg(s || '|' || zk, jsonb_strip_nulls(jsonb_build_object(
        'in', inside, 'out', exited, 'at', last_at, 'gate', last_gate, 'device', last_device))) as doc
      from scope_rows
      group by tid
    ),
    covered as (
      select distinct em from ord where em <> ''
    ),
    seated as (
      select c.for_order, c.found_seats
      from events.checkin_seats(p_event, (select array_agg(ord.id) from ord)) c
    ),
    tickets as (
      select jsonb_build_object(
        'id', r.id, 'kind', 'registration',
        'name', coalesce(r.name, ''), 'email', case when v_role ->> 'type' = 'kiosk' then '' else coalesce(r.email, '') end,
        'code', upper(substring(replace(r.id::text, '-', ''), 1, 8)), 'ticket', '',
        'party', greatest(1, coalesce(r.party_size, 1)), 'status', coalesce(r.status, ''),
        'admissible', coalesce(r.status, '') in ('Confirmed', 'Checked-in'),
        'due', v_sells and (r.approved_at is not null or r.source = 'Online'),
        'scopes', coalesce(sc.doc, '{}'::jsonb))
        || case when v_kept = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('places', (select jsonb_object_agg(k.key, 0) from jsonb_each(v_kept) k)) end as doc
      from events.registrations r
      left join scopes sc on sc.tid = r.id
      where r.event_id = p_event and r.deleted_at is null
        and not exists (
          select 1 from covered c
          where coalesce(btrim(r.email), '') <> '' and c.em = lower(btrim(r.email))
        )
      union all
      select jsonb_build_object(
        'id', o.id, 'kind', 'order',
        'name', coalesce(o.buyer_name, ''), 'email', case when v_role ->> 'type' = 'kiosk' then '' else coalesce(o.buyer_email, '') end,
        'code', upper(substring(replace(o.id::text, '-', ''), 1, 8)), 'ticket', coalesce(o.ticket_name, ''),
        'party', greatest(1, coalesce(o.quantity, 1)),
        'status', case
          when o.cancelled_at is not null or o.status = 'cancelled' then 'Cancelled'
          when o.status = 'refunded' or (o.total > 0 and o.refunded_total >= o.total) then 'Refunded'
          else 'Confirmed'
        end,
        'admissible', o.cancelled_at is null
          and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded')
          and not (o.total > 0 and o.refunded_total >= o.total),
        'scopes', coalesce(sc.doc, '{}'::jsonb))
        || case when v_kept = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('places', (
          select jsonb_object_agg(k.key, events.order_places((select to_jsonb(eo) from events.event_orders eo where eo.id = o.id), v_event.metadata, k.value)) from jsonb_each(v_kept) k)) end
        || case when st.found_seats is null then '{}'::jsonb else jsonb_build_object('seats', st.found_seats) end
      from ord o
      left join scopes sc on sc.tid = o.id
      left join seated st on st.for_order = o.id
    )
    select coalesce(jsonb_agg(t.doc), '[]'::jsonb), count(*)::integer
      into v_tickets, v_count
      from tickets t;
  end if;

  perform events.checkin_touch_device(p_event, p_device, p_route, v_role->>'name', p_app_version, p_agent,
    p_queued, 'snapshot', v_count, 0, 0);

  return jsonb_build_object(
    'version', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'generatedAt', now(),
    'enabled', v_enabled,
    'settings', jsonb_build_object('refreshMinutes', v_refresh, 'allowCappedZones', v_allow_capped, 'reentry', v_reentry),
    'event', jsonb_build_object(
      'id', p_event,
      'name', coalesce(v_event.name, ''),
      'rules', events.door_setup(p_event, v_role),
      'gates', case when v_rules ->> 'gates' = 'true' then coalesce(v_event.metadata #> '{checkinGates,gates}', '[]'::jsonb) else '[]'::jsonb end,
      'zones', case when v_rules ->> 'gates' = 'true' then coalesce(v_event.metadata #> '{checkinGates,zones}', '[]'::jsonb) else '[]'::jsonb end,
      'sessions', case when v_rules ->> 'sessions' = 'true' then coalesce(v_event.metadata #> '{checkinSessions,sessions}', '[]'::jsonb) else '[]'::jsonb end),
    'caps', v_caps,
    'count', v_count,
    'tickets', v_tickets);
end;
$function$
;

CREATE OR REPLACE FUNCTION events.nfc_tap(p_device_key text, p_nfc_uid text, p_idempotency_key text DEFAULT NULL::text, p_tapped_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_point events.nfc_entry_points%rowtype;
  v_cred events.nfc_credentials%rowtype;
  v_existing events.nfc_taps%rowtype;
  v_reg events.registrations%rowtype;
  v_order events.event_orders%rowtype;
  v_uid text;
  v_key text;
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_at timestamptz := coalesce(p_tapped_at, now());
  v_purpose text;
  v_prior integer;
  v_amount integer := 0;
  v_status text := 'free';
  v_attendance uuid;
  v_already boolean := false;
  v_tap_id uuid := gen_random_uuid();
  v_name text;
  v_holder text;
  v_session text;
  v_lead uuid;
  v_lead_new boolean := false;
  v_outcome text := 'logged';
  v_ticket_ok boolean := true;
  v_email text;
  v_phone text;
  v_company text;
  v_title text;
  v_ct_company text;
  v_ct_title text;
  v_ct_phone text;
  v_exhibitor_ref text;
  v_attendee_ref text;
  v_last_move text;
  v_full jsonb;
begin
  if p_device_key is null or btrim(p_device_key) = '' then
    return jsonb_build_object('ok', false, 'reason', 'INVALID_POINT');
  end if;
  v_uid := upper(btrim(coalesce(p_nfc_uid, '')));
  v_key := events.nfc_uid_key(v_uid);
  if v_key = '' then
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID');
  end if;

  select * into v_point
    from events.nfc_entry_points
    where device_key = btrim(p_device_key) and deleted_at is null
    limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'INVALID_POINT');
  end if;
  if v_point.active = false then
    return jsonb_build_object('ok', false, 'reason', 'POINT_INACTIVE');
  end if;
  -- Entry and paid taps follow the RFID / NFC switches; session and lead readers belong to Smart Badges.
  if coalesce(nullif(v_point.purpose, ''), 'gate') in ('gate', 'payment') and events.door_rules(v_point.event_id) ->> 'nfc' is distinct from 'true' then
    return jsonb_build_object('ok', false, 'reason', 'POINT_INACTIVE');
  end if;
  v_purpose := coalesce(nullif(v_point.purpose, ''), 'gate');

  -- Idempotent replay: same point + key returns the original receipt untouched.
  if v_idem is not null then
    select * into v_existing
      from events.nfc_taps
      where entry_point_id = v_point.id and idempotency_key = v_idem and deleted_at is null
      limit 1;
    if found then
      return events.nfc_tap_receipt(v_existing, v_point, true, false);
    end if;
  end if;

  select * into v_cred
    from events.nfc_credentials c
    where c.event_id = v_point.event_id
      and c.deleted_at is null
      and c.nfc_uid <> ''
      and events.nfc_uid_key(c.nfc_uid) = v_key
    order by (c.status = 'active') desc, c.updated_at desc
    limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID');
  end if;
  if v_cred.status = 'unassigned' then
    perform events.smart_badge_log_rejection(v_point, v_cred.id, 'UNASSIGNED', v_idem, v_at);
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID', 'badge_status', 'unassigned');
  end if;
  if v_cred.status in ('lost', 'revoked', 'replaced') or v_cred.active = false then
    perform events.smart_badge_log_rejection(v_point, v_cred.id, upper(v_cred.status), v_idem, v_at);
    return jsonb_build_object('ok', false, 'reason', 'CREDENTIAL_INACTIVE', 'badge_status', v_cred.status);
  end if;

  if v_cred.registration_id is not null then
    select * into v_reg from events.registrations where id = v_cred.registration_id;
  end if;
  if v_cred.order_id is not null then
    select * into v_order from events.event_orders where id = v_cred.order_id;
  end if;
  v_name := coalesce(
    nullif(btrim(v_cred.label), ''),
    nullif(btrim(v_reg.name), ''),
    nullif(btrim(v_order.buyer_name), ''),
    v_uid
  );
  v_holder := nullif(btrim(coalesce(v_cred.attendee_key, '')), '');

  -- A cancelled / refunded / declined ticket no longer gets through doors or into sessions.
  if v_purpose in ('gate', 'session') then
    if v_order.id is not null and (
      v_order.cancelled_at is not null
      or coalesce(v_order.status, '') in ('cancelled', 'refunded')
      or (v_order.total > 0 and coalesce(v_order.refunded_total, 0) >= v_order.total)
    ) then
      v_ticket_ok := false;
    end if;
    if v_reg.id is not null and (
      v_reg.deleted_at is not null
      or coalesce(v_reg.status, '') ~* '(waitlist|cancel|declin|reject|pending)'
    ) then
      v_ticket_ok := false;
    end if;
    -- A ticket that doesn't open this zone. Badges without a ticket, such as crew and speakers, pass.
    if v_ticket_ok and v_purpose = 'gate' and coalesce(v_cred.registration_id, v_cred.order_id) is not null
       and events.zone_places(v_point.event_id, v_point.zone, case when v_cred.order_id is null then v_cred.registration_id end, v_cred.order_id) = 0 then
      v_ticket_ok := false;
    end if;
    if not v_ticket_ok then
      perform events.smart_badge_log_rejection(v_point, v_cred.id, 'TICKET_INVALID', v_idem, v_at);
      return jsonb_build_object('ok', false, 'reason', 'TICKET_INVALID', 'badge_status', v_cred.status,
        'attendee', jsonb_build_object('name', v_name));
    end if;
  end if;

  -- Serialise taps of one badge so two readers can't double-admit, double-bill or double-capture.
  perform pg_advisory_xact_lock(hashtext('nfc_tap:' || v_cred.id::text));
  if v_idem is not null then
    select * into v_existing
      from events.nfc_taps
      where entry_point_id = v_point.id and idempotency_key = v_idem and deleted_at is null
      limit 1;
    if found then
      return events.nfc_tap_receipt(v_existing, v_point, true, false);
    end if;
  end if;

  -- Billing (gate + payment only).
  if v_purpose in ('gate', 'payment') then
    if v_point.billing_mode = 'free' then
      v_amount := 0;
      v_status := 'free';
    elsif v_point.billing_mode = 'paid_once' then
      -- Once per holder: a replacement chip doesn't pay again.
      select count(*) into v_prior
        from events.nfc_taps t
        where t.entry_point_id = v_point.id
          and t.status in ('pending', 'settled')
          and t.deleted_at is null
          and (
            t.credential_id = v_cred.id
            or (v_holder is not null and t.credential_id in (
              select c.id from events.nfc_credentials c
              where c.event_id = v_point.event_id and c.attendee_key = v_holder
            ))
          );
      if coalesce(v_prior, 0) > 0 then
        v_amount := 0;
        v_status := 'free';
      else
        v_amount := greatest(0, coalesce(v_point.amount_cents, 0));
        v_status := case when v_amount = 0 then 'free' else 'pending' end;
      end if;
    else
      v_amount := greatest(0, coalesce(v_point.amount_cents, 0));
      v_status := case when v_amount = 0 then 'free' else 'pending' end;
    end if;
  end if;

  -- Presence: the door for gates, the linked session for session points. Deduped per holder, so each badge on a
  -- multi-ticket order counts once, while a party admitted by QR (no holder) covers every badge on it.
  if v_purpose = 'session' then
    v_session := nullif(btrim(coalesce(v_point.session_id, '')), '');
  end if;
  if v_purpose = 'gate' or (v_purpose = 'session' and v_session is not null) then
    -- Speakers, sponsors and team hold badges without a ticket; their roster key is the identity.
    if v_cred.registration_id is not null or v_cred.order_id is not null or v_holder is not null then
      -- Inside = the latest in/out movement for this holder in this (session, zone) scope is an 'in'; after an exit a tap re-admits.
      select a.status into v_last_move
        from events.checkin_attendance a
        where a.event_id = v_point.event_id
          and a.status in ('in', 'out')
          and a.deleted_at is null
          and a.session_id is not distinct from v_session
          and lower(coalesce(btrim(a.zone), '')) = lower(coalesce(btrim(v_point.zone), ''))
          and (
            (v_cred.registration_id is not null and a.registration_id = v_cred.registration_id)
            or (v_cred.order_id is not null and a.order_id = v_cred.order_id)
            or (v_cred.registration_id is null and v_cred.order_id is null and a.metadata->>'holder' = v_holder)
          )
          and (v_holder is null or coalesce(a.metadata->>'holder', '') in ('', v_holder))
        order by a.checked_in_at desc, a.created_at desc
        limit 1;
      if v_last_move = 'in' then
        v_already := true;
      else
        -- Same hard caps as the scanners; a reader can't override, so a full area refuses (someone already inside never gets here).
        v_full := events.checkin_capacity_full(v_point.event_id, v_point.zone, v_session, 1);
        if v_full is not null then
          perform events.smart_badge_log_rejection(v_point, v_cred.id, 'CAPACITY_FULL', v_idem, v_at);
          return jsonb_build_object('ok', false, 'reason', 'CAPACITY_FULL', 'badge_status', v_cred.status,
            'attendee', jsonb_build_object('name', v_name)) || v_full;
        end if;
        insert into events.checkin_attendance
          (event_id, project_id, registration_id, order_id, attendee_name, ticket_code, gate, zone, session_id,
           method, checked_in_by, status, metadata)
        values
          (v_point.event_id, v_point.project_id, v_cred.registration_id, v_cred.order_id, v_name,
           upper(substring(replace(coalesce(v_cred.order_id, v_cred.registration_id)::text, '-', ''), 1, 8)),
           coalesce(nullif(btrim(v_point.gate), ''), v_point.name), nullif(btrim(v_point.zone), ''), v_session,
           'rfid', 'nfc:' || v_point.name, 'in',
           jsonb_strip_nulls(jsonb_build_object('party', 1, 'holder', v_holder, 'badgeId', v_cred.id, 'entryPointId', v_point.id)))
        returning id into v_attendance;
      end if;
    end if;
    v_outcome := case
      when v_attendance is not null and v_purpose = 'session' then 'checked_in'
      when v_attendance is not null then 'admitted'
      when v_already then 'already_in'
      else 'logged'
    end;
  elsif v_purpose = 'payment' then
    v_outcome := case when v_status = 'pending' then 'charged' else 'free' end;
  end if;

  -- Lead capture for the linked exhibitor, deduped per exhibitor + attendee.
  if v_purpose = 'lead' and btrim(coalesce(v_point.exhibitor_name, '')) <> '' then
    v_exhibitor_ref := case
      when v_point.exhibitor_id is not null then coalesce(v_point.exhibitor_kind, 'custom') || ':' || v_point.exhibitor_id::text
      else 'name:' || lower(btrim(v_point.exhibitor_name))
    end;
    v_attendee_ref := coalesce(
      v_holder,
      case when v_cred.registration_id is not null then 'reg:' || v_cred.registration_id::text end,
      case when v_cred.order_id is not null then 'order:' || v_cred.order_id::text end,
      'badge:' || v_cred.id::text
    );
    v_email := coalesce(
      nullif(btrim(v_reg.email), ''),
      nullif(btrim(v_order.buyer_email), ''),
      nullif(btrim(v_cred.metadata->'holder'->>'email'), '')
    );
    v_phone := coalesce(nullif(btrim(v_reg.phone), ''), nullif(btrim(v_cred.metadata->'holder'->>'phone'), ''));
    v_company := coalesce(
      nullif(btrim(v_reg.metadata->>'company'), ''),
      (select nullif(btrim(kv.value), '') from jsonb_each_text(coalesce(v_reg.answers, '{}'::jsonb)) kv
         where kv.key ~* '(company|organi[sz]ation|employer|business)' limit 1),
      nullif(btrim(v_cred.metadata->'holder'->>'company'), '')
    );
    v_title := nullif(btrim(v_cred.metadata->'holder'->>'title'), '');
    if v_email is not null then
      select nullif(btrim(ct.company), ''), nullif(btrim(ct.title), ''), nullif(btrim(ct.phone), '')
        into v_ct_company, v_ct_title, v_ct_phone
        from events.contacts ct
        where ct.project_id = v_point.project_id and lower(ct.email) = lower(v_email) and ct.deleted_at is null
        limit 1;
      v_company := coalesce(v_company, v_ct_company);
      v_title := coalesce(v_title, v_ct_title);
      v_phone := coalesce(v_phone, v_ct_phone);
    end if;

    insert into events.checkin_leads
      (event_id, project_id, exhibitor, attendee_name, contact, captured_at, metadata,
       registration_id, order_id, exhibitor_ref, attendee_ref)
    values
      (v_point.event_id, v_point.project_id, btrim(v_point.exhibitor_name), v_name,
       jsonb_strip_nulls(jsonb_build_object('email', v_email, 'phone', v_phone, 'company', v_company, 'title', v_title)),
       v_at,
       jsonb_strip_nulls(jsonb_build_object(
         'source', 'smart_badge', 'badgeId', v_cred.id, 'entryPointId', v_point.id, 'tapId', v_tap_id,
         'taps', 1, 'lastTapAt', v_at, 'exhibitorKind', v_point.exhibitor_kind, 'exhibitorId', v_point.exhibitor_id)),
       v_cred.registration_id, v_cred.order_id, v_exhibitor_ref, v_attendee_ref)
    on conflict do nothing
    returning id into v_lead;
    if v_lead is not null then
      v_lead_new := true;
    else
      update events.checkin_leads l
        set metadata = l.metadata || jsonb_build_object(
          'taps', case when l.metadata->>'taps' ~ '^\d+$' then (l.metadata->>'taps')::integer + 1 else 2 end,
          'lastTapAt', v_at)
        where l.event_id = v_point.event_id
          and l.exhibitor_ref = v_exhibitor_ref
          and l.attendee_ref = v_attendee_ref
          and l.deleted_at is null
        returning l.id into v_lead;
    end if;
    v_outcome := case when v_lead_new then 'lead_captured' else 'lead_repeat' end;
  end if;

  insert into events.nfc_taps
    (id, project_id, event_id, entry_point_id, credential_id, registration_id, order_id, nfc_uid, attendee_name,
     amount_cents, currency, status, billing_mode, idempotency_key, tapped_at, attendance_id,
     purpose, outcome, session_id, lead_id, metadata)
  values
    (v_tap_id, v_point.project_id, v_point.event_id, v_point.id, v_cred.id, v_cred.registration_id, v_cred.order_id,
     v_uid, v_name, v_amount, coalesce(v_point.currency, 'usd'), v_status, v_point.billing_mode, v_idem, v_at,
     v_attendance, v_purpose, v_outcome, v_session, v_lead,
     jsonb_strip_nulls(jsonb_build_object(
       'point', v_point.name,
       'location', nullif(btrim(v_point.location), ''),
       'sessionName', nullif(btrim(v_point.session_name), ''),
       'exhibitor', nullif(btrim(v_point.exhibitor_name), ''),
       'holder', v_holder,
       'serial', nullif(v_cred.serial, ''))))
  returning * into v_existing;

  return events.nfc_tap_receipt(v_existing, v_point, false, v_already);
end;
$function$
;

CREATE OR REPLACE FUNCTION events.nfc_point_config(p_device_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_point record;
begin
  select * into v_point
    from events.nfc_entry_points
    where device_key = btrim(coalesce(p_device_key, '')) and deleted_at is null
    limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_point.id,
    'name', v_point.name,
    'location', v_point.location,
    'event_id', v_point.event_id,
    'project_id', v_point.project_id,
    'amount_cents', v_point.amount_cents,
    'currency', v_point.currency,
    'billing_mode', v_point.billing_mode,
    'active', v_point.active and (coalesce(nullif(v_point.purpose, ''), 'gate') not in ('gate', 'payment') or events.door_rules(v_point.event_id) ->> 'nfc' = 'true'),
    'purpose', coalesce(v_point.purpose, 'gate'),
    'session', case when v_point.purpose = 'session' and v_point.session_id is not null
      then jsonb_build_object('id', v_point.session_id, 'name', v_point.session_name) end,
    'exhibitor', case when v_point.purpose = 'lead' and btrim(coalesce(v_point.exhibitor_name, '')) <> ''
      then jsonb_build_object('name', v_point.exhibitor_name, 'kind', v_point.exhibitor_kind) end
  );
end;
$function$
;

revoke all on function events.door_rules(uuid), events.door_scope(jsonb, jsonb), events.door_has(jsonb, text), events.door_refusal(jsonb, jsonb, text, text, text),
  events.zone_tickets(jsonb, jsonb, text), events.order_places(jsonb, jsonb, jsonb), events.zone_places(uuid, text, uuid, uuid), events.door_day(uuid, timestamptz),
  events.door_list(uuid, text, text, text), events.self_checkin(uuid, uuid, text, text, uuid, timestamptz), events.door_setup(uuid, jsonb) from public, anon, authenticated;
grant execute on function events.door_rules(uuid), events.door_scope(jsonb, jsonb), events.door_has(jsonb, text), events.door_refusal(jsonb, jsonb, text, text, text),
  events.zone_tickets(jsonb, jsonb, text), events.order_places(jsonb, jsonb, jsonb), events.zone_places(uuid, text, uuid, uuid), events.door_day(uuid, timestamptz),
  events.door_list(uuid, text, text, text), events.self_checkin(uuid, uuid, text, text, uuid, timestamptz), events.door_setup(uuid, jsonb) to service_role;
revoke all on function events.checkin_lookup(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function events.checkin_lookup(uuid, text, text, text, text, integer, integer) to authenticated, service_role;
revoke all on function events.checkin_search(uuid, text, text, text, text), events.checkin_stats(uuid, text) from public;
grant execute on function events.checkin_search(uuid, text, text, text, text), events.checkin_stats(uuid, text) to anon, authenticated, service_role;
notify pgrst, 'reload schema';

-- @down
drop function if exists events.checkin_search(uuid, text, text, text, text);

CREATE OR REPLACE FUNCTION events.checkin_search(p_event uuid, p_code text, p_query text, p_session text DEFAULT NULL::text)
 RETURNS TABLE(kind text, registration_id uuid, order_id uuid, name text, email text, ticket_code text, ticket_name text, party_size integer, status text, admissible boolean, checked_in boolean, seats jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_code text := upper(btrim(coalesce(p_query, '')));
  v_hex text := lower(replace(btrim(coalesce(p_query, '')), '-', ''));
  v_session text := nullif(btrim(coalesce(p_session, '')), '');
begin
  if events.checkin_validate_code(p_event, p_code) is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  return query
    with hits as (
    select s.s_kind, s.s_registration, s.s_order, s.s_name, s.s_email, s.s_code, s.s_ticket,
           s.s_party, s.s_status, s.s_admissible, s.s_in
    from (
      select
        'registration'::text as s_kind,
        r.id as s_registration,
        null::uuid as s_order,
        coalesce(r.name, '') as s_name,
        coalesce(r.email, '') as s_email,
        upper(substring(replace(r.id::text, '-', ''), 1, 8)) as s_code,
        ''::text as s_ticket,
        greatest(1, coalesce(r.party_size, 1)) as s_party,
        coalesce(r.status, '') as s_status,
        coalesce(r.status, '') in ('Confirmed', 'Checked-in') as s_admissible,
        exists (
          select 1 from events.checkin_attendance a
          where a.registration_id = r.id and a.status = 'in' and a.deleted_at is null
            and a.session_id is not distinct from v_session
        ) as s_in
      from events.registrations r
      where r.event_id = p_event
        and r.deleted_at is null
        and not events.checkin_order_covers(p_event, r.email)
        and (
          v_q = ''
          or r.name ilike '%' || v_q || '%'
          or r.email ilike '%' || v_q || '%'
          or upper(substring(replace(r.id::text, '-', ''), 1, 8)) = v_code
          or replace(r.id::text, '-', '') = v_hex
        )
      union all
      select
        'order'::text,
        null::uuid,
        o.id,
        coalesce(o.buyer_name, ''),
        coalesce(o.buyer_email, ''),
        upper(substring(replace(o.id::text, '-', ''), 1, 8)),
        coalesce(o.ticket_name, ''),
        greatest(1, coalesce(o.quantity, 1)),
        case
          when o.cancelled_at is not null or o.status = 'cancelled' then 'Cancelled'
          when o.status = 'refunded' or (o.total > 0 and o.refunded_total >= o.total) then 'Refunded'
          else 'Confirmed'
        end,
        o.cancelled_at is null
          and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded')
          and not (o.total > 0 and o.refunded_total >= o.total),
        events.checkin_order_in(p_event, o.id, o.buyer_email, v_session)
      from events.event_orders o
      where o.event_id = p_event
        and (
          v_q = ''
          or o.buyer_name ilike '%' || v_q || '%'
          or o.buyer_email ilike '%' || v_q || '%'
          or upper(substring(replace(o.id::text, '-', ''), 1, 8)) = v_code
          or replace(o.id::text, '-', '') = v_hex
        )
    ) s
    order by s.s_name
    limit 25
    )
    select f.s_kind, f.s_registration, f.s_order, f.s_name, f.s_email, f.s_code, f.s_ticket,
           f.s_party, f.s_status, f.s_admissible, f.s_in, coalesce(st.found_seats, '[]'::jsonb)
    from hits f
    left join events.checkin_seats(p_event, (select array_agg(o.s_order) from hits o where o.s_order is not null)) st
      on st.for_order = f.s_order
    order by f.s_name;
end;
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_stats(p_event uuid, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_in integer;
  v_expected integer;
begin
  if events.checkin_validate_code(p_event, p_code) is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  select count(distinct coalesce(a.registration_id::text, a.order_id::text, a.id::text)) into v_in
    from events.checkin_attendance a
    where a.event_id = p_event and a.status = 'in' and a.deleted_at is null and a.session_id is null;
  select
    (select count(*) from events.registrations r
       where r.event_id = p_event and r.deleted_at is null and r.status in ('Confirmed', 'Checked-in')
         and not events.checkin_order_covers(p_event, r.email))
    + (select count(*) from events.event_orders o
       where o.event_id = p_event and o.cancelled_at is null
         and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded')
         and not (o.total > 0 and o.refunded_total >= o.total))
    into v_expected;
  return jsonb_build_object('checkedIn', coalesce(v_in, 0), 'expected', coalesce(v_expected, 0));
end;
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_scope_state(p_event uuid, p_registration uuid, p_order uuid, p_email text, p_session text, p_zone text)
 RETURNS TABLE(inside boolean, exited boolean, last_id uuid, last_at timestamp with time zone, last_gate text, last_device text, last_offline boolean, party integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
  with moves as (
    select a.id, a.status, a.checked_in_at, a.created_at, a.gate, a.device_id, a.admitted_offline, a.party_size
    from events.checkin_attendance a
    where a.event_id = p_event
      and a.deleted_at is null
      and a.status in ('in', 'out')
      and a.session_id is not distinct from p_session
      and lower(coalesce(btrim(a.zone), '')) = lower(coalesce(btrim(p_zone), ''))
      and (
        (p_registration is not null and a.registration_id = p_registration)
        or (p_order is not null and (
          a.order_id = p_order
          or (coalesce(btrim(p_email), '') <> '' and a.registration_id in (
            select r.id from events.registrations r
            where r.event_id = p_event and r.deleted_at is null
              and lower(btrim(r.email)) = lower(btrim(p_email))
          ))
        ))
      )
  ),
  latest as (
    select status, party_size from moves order by checked_in_at desc, created_at desc limit 1
  ),
  latest_in as (
    select id, checked_in_at, gate, device_id, admitted_offline
    from moves where status = 'in'
    order by checked_in_at desc, created_at desc limit 1
  )
  select
    coalesce((select status = 'in' from latest), false),
    exists (select 1 from moves where status = 'out'),
    (select id from latest_in),
    (select checked_in_at from latest_in),
    (select gate from latest_in),
    (select device_id from latest_in),
    coalesce((select admitted_offline from latest_in), false),
    coalesce((select party_size from latest), 1);
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_admit_core(p_event uuid, p_role jsonb, p_registration uuid, p_order uuid, p_name text, p_ticket_code text, p_gate text, p_zone text, p_session text, p_method text, p_staff text, p_client_id uuid, p_device text, p_scanned_at timestamp with time zone, p_override_reason text, p_offline boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_project uuid;
  v_cfg jsonb;
  v_session text := nullif(btrim(coalesce(p_session, '')), '');
  v_zone text := nullif(btrim(coalesce(p_zone, '')), '');
  v_gate text := nullif(btrim(coalesce(p_gate, '')), '');
  v_device text := left(nullif(btrim(coalesce(p_device, '')), ''), 64);
  v_reason text := nullif(btrim(coalesce(p_override_reason, '')), '');
  v_method text := coalesce(nullif(btrim(coalesce(p_method, '')), ''), 'manual');
  v_staff text := nullif(btrim(coalesce(p_staff, '')), '');
  v_name text := coalesce(p_name, '');
  v_email text := '';
  v_code text := nullif(btrim(coalesce(p_ticket_code, '')), '');
  v_party integer := 1;
  v_offline boolean := coalesce(p_offline, false);
  v_can_override boolean := coalesce(p_role #>> '{permissions,canOverride}', 'false') = 'true';
  v_reg events.registrations;
  v_order events.event_orders;
  v_prev events.checkin_attendance;
  v_conflict events.checkin_conflicts;
  v_state record;
  v_cap events.checkin_capacity;
  v_has_cap boolean;
  v_reentry text;
  v_occ integer;
  v_at timestamptz := now();
  v_id uuid;
  v_conflict_id uuid;
  v_blocked text;
  v_over boolean := false;
  v_override boolean := false;
begin
  select project_id into v_project from events.events where id = p_event;
  select s.config into v_cfg from events.checkin_settings s
    where s.project_id = v_project and s.deleted_at is null limit 1;
  v_cfg := coalesce(v_cfg, '{}'::jsonb);

  -- Trust the device clock only within a sane window.
  if p_scanned_at is not null and p_scanned_at between now() - interval '48 hours' and now() + interval '5 minutes' then
    v_at := least(p_scanned_at, now());
  end if;

  -- One ticket at a time, so two scanners (or a replayed queue) can't both admit it.
  perform pg_advisory_xact_lock(hashtext('checkin:' || coalesce(p_registration, p_order, p_client_id)::text));

  -- Idempotent replay: the same client_id always gets its original outcome.
  if p_client_id is not null then
    select * into v_prev from events.checkin_attendance where client_id = p_client_id;
    if v_prev.id is not null then
      return jsonb_build_object('ok', true, 'already', false, 'replay', true, 'id', v_prev.id,
        'name', v_prev.attendee_name, 'party', v_prev.party_size, 'zone', coalesce(v_prev.zone, ''),
        'overCapacity', v_prev.over_capacity, 'at', v_prev.checked_in_at);
    end if;
    select * into v_conflict from events.checkin_conflicts where client_id = p_client_id;
    if v_conflict.id is not null then
      return jsonb_build_object('ok', false,
        'already', v_conflict.kind in ('duplicate', 'reentry'),
        'blocked', v_conflict.kind = 'invalid_ticket',
        'reason', coalesce(v_conflict.reason, case when v_conflict.kind = 'reentry' then 'no_reentry' else 'inside' end),
        'replay', true, 'conflict', true, 'conflictId', v_conflict.id, 'name', v_conflict.attendee_name,
        'firstAt', v_conflict.first_at, 'firstGate', v_conflict.first_gate, 'firstDevice', v_conflict.first_device_id);
    end if;
  end if;

  if p_registration is not null then
    select * into v_reg from events.registrations
      where id = p_registration and event_id = p_event and deleted_at is null;
    if v_reg.id is null then
      v_blocked := 'not_found';
    else
      if v_name = '' then v_name := coalesce(v_reg.name, ''); end if;
      v_party := greatest(1, coalesce(v_reg.party_size, 1));
      if coalesce(v_reg.status, '') not in ('Confirmed', 'Checked-in') then
        v_blocked := lower(coalesce(nullif(v_reg.status, ''), 'unknown'));
      end if;
    end if;
  elsif p_order is not null then
    select * into v_order from events.event_orders
      where id = p_order and event_id = p_event;
    if v_order.id is null then
      v_blocked := 'not_found';
    else
      if v_name = '' then v_name := coalesce(v_order.buyer_name, ''); end if;
      v_email := lower(btrim(coalesce(v_order.buyer_email, '')));
      v_party := greatest(1, coalesce(v_order.quantity, 1));
      if v_order.cancelled_at is not null or v_order.status = 'cancelled' then
        v_blocked := 'cancelled';
      elsif v_order.status = 'refunded' or (v_order.total > 0 and v_order.refunded_total >= v_order.total) then
        v_blocked := 'refunded';
      end if;
    end if;
  end if;

  if v_code is null and coalesce(p_registration, p_order) is not null then
    v_code := upper(substring(replace(coalesce(p_registration, p_order)::text, '-', ''), 1, 8));
  end if;

  if v_blocked is not null then
    -- The guest already walked in on an offline device: keep it for review rather than drop it.
    if v_offline and p_client_id is not null then
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         client_id, device_id, gate, method, staff, scanned_at, reason)
      values
        (v_project, p_event, 'invalid_ticket', p_registration, p_order, v_name, v_code, v_session, v_zone,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at, v_blocked)
      on conflict (client_id) where client_id is not null do nothing
      returning id into v_conflict_id;
    end if;
    return jsonb_build_object('ok', false, 'already', false, 'blocked', true, 'reason', v_blocked,
      'name', v_name, 'conflict', v_conflict_id is not null, 'conflictId', v_conflict_id);
  end if;

  select * into v_state
    from events.checkin_scope_state(p_event, p_registration, p_order, v_email, v_session, v_zone);

  select * into v_cap from events.checkin_capacity c
    where c.event_id = p_event and c.deleted_at is null
      and (
        (v_zone is not null and c.zone_key <> '' and lower(btrim(c.zone_name)) = lower(v_zone))
        or (v_zone is null and v_session is null and c.zone_key = '')
      )
    limit 1;
  v_has_cap := v_cap.id is not null and v_cap.hard_cap is not null;
  v_reentry := case
    when v_cap.id is not null and v_cap.reentry <> 'inherit' then v_cap.reentry
    else coalesce(nullif(v_cfg #>> '{checkinApp,reentry}', ''), 'once')
  end;

  if coalesce(p_registration, p_order) is not null
     and (v_state.inside or (v_state.exited and v_reentry = 'once')) then
    if v_offline and p_client_id is not null and v_state.last_device is distinct from v_device then
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         first_attendance_id, first_at, first_gate, first_device_id, first_offline,
         client_id, device_id, gate, method, staff, scanned_at, reason)
      values
        (v_project, p_event, case when v_state.inside then 'duplicate' else 'reentry' end,
         p_registration, p_order, v_name, v_code, v_session, v_zone,
         v_state.last_id, v_state.last_at, v_state.last_gate, v_state.last_device, v_state.last_offline,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at,
         case when v_state.inside then 'inside' else 'no_reentry' end)
      on conflict (client_id) where client_id is not null do nothing
      returning id into v_conflict_id;
    end if;
    return jsonb_build_object('ok', false, 'already', true,
      'reason', case when v_state.inside then 'inside' else 'no_reentry' end,
      'name', v_name, 'party', v_party,
      'firstAt', v_state.last_at, 'firstGate', v_state.last_gate, 'firstDevice', v_state.last_device,
      'conflict', v_conflict_id is not null, 'conflictId', v_conflict_id);
  end if;

  -- Online admits enforce the hard cap; the per-zone lock keeps concurrent gates from overshooting it.
  if v_has_cap and not v_offline then
    perform pg_advisory_xact_lock(hashtext('checkin-cap:' || p_event::text || ':' || lower(coalesce(v_zone, ''))));
    v_occ := events.checkin_zone_occupancy(p_event, v_zone);
    if v_occ + v_party > v_cap.hard_cap then
      if v_reason is not null and v_can_override then
        v_override := true;
      else
        return jsonb_build_object('ok', false, 'already', false, 'capacity', true, 'reason', 'capacity_full',
          'name', v_name, 'party', v_party, 'zone', coalesce(v_zone, ''), 'occupancy', v_occ,
          'cap', v_cap.hard_cap, 'canOverride', v_can_override);
      end if;
    end if;
  end if;

  begin
    insert into events.checkin_attendance
      (event_id, project_id, registration_id, order_id, attendee_name, ticket_code,
       gate, zone, session_id, method, checked_in_by, status, checked_in_at, party_size,
       client_id, device_id, admitted_offline, scanned_at, metadata)
    values
      (p_event, v_project, p_registration, p_order, v_name, v_code,
       v_gate, v_zone, v_session, v_method, v_staff, 'in', v_at, v_party,
       p_client_id, v_device, v_offline, p_scanned_at,
       jsonb_build_object('party', v_party)
         || case when v_override then '{"override": true}'::jsonb else '{}'::jsonb end
         || case when coalesce(v_state.exited, false) then '{"reentry": true}'::jsonb else '{}'::jsonb end)
    returning id into v_id;
  exception when unique_violation then
    select * into v_prev from events.checkin_attendance where client_id = p_client_id;
    return jsonb_build_object('ok', true, 'already', false, 'replay', true, 'id', v_prev.id,
      'name', v_prev.attendee_name, 'party', v_prev.party_size, 'zone', coalesce(v_prev.zone, ''),
      'overCapacity', v_prev.over_capacity, 'at', v_prev.checked_in_at);
  end;

  if v_has_cap then
    if v_override then
      insert into events.capacity_overrides
        (project_id, event_id, attendance_id, zone, registration_id, order_id, attendee_name, party_size,
         occupancy, cap, reason, role_id, role_name, staff, device_id)
      values
        (v_project, p_event, v_id, coalesce(v_zone, ''), p_registration, p_order, v_name, v_party,
         v_occ, v_cap.hard_cap, v_reason, nullif(p_role->>'id', '')::uuid, coalesce(p_role->>'name', ''),
         v_staff, v_device);
    end if;
    v_occ := events.checkin_zone_occupancy(p_event, v_zone);
    -- An offline admit that lands past the cap is kept (the guest is inside) but flagged for both screens.
    if v_offline and v_occ > v_cap.hard_cap then
      v_over := true;
      update events.checkin_attendance set over_capacity = true where id = v_id;
      insert into events.checkin_conflicts
        (project_id, event_id, kind, registration_id, order_id, attendee_name, ticket_code, session_id, zone,
         client_id, device_id, gate, method, staff, scanned_at, attendance_id, occupancy, cap, reason)
      values
        (v_project, p_event, 'over_capacity', p_registration, p_order, v_name, v_code, v_session, v_zone,
         p_client_id, v_device, v_gate, v_method, v_staff, v_at, v_id, v_occ, v_cap.hard_cap, 'over_capacity')
      on conflict (client_id) where client_id is not null do nothing;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'already', false, 'id', v_id, 'name', v_name, 'party', v_party,
    'zone', coalesce(v_zone, ''), 'at', v_at,
    'occupancy', case when v_has_cap then v_occ end,
    'cap', case when v_has_cap then v_cap.hard_cap end,
    'warnPct', case when v_has_cap then v_cap.warn_pct end,
    'overCapacity', v_over, 'override', v_override, 'reentry', coalesce(v_state.exited, false));
end;
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_exit(p_event uuid, p_code text, p_registration uuid DEFAULT NULL::uuid, p_order uuid DEFAULT NULL::uuid, p_name text DEFAULT ''::text, p_gate text DEFAULT NULL::text, p_zone text DEFAULT NULL::text, p_session text DEFAULT NULL::text, p_method text DEFAULT 'manual'::text, p_staff text DEFAULT NULL::text, p_client_id uuid DEFAULT NULL::uuid, p_device text DEFAULT NULL::text, p_scanned_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_role jsonb;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  return events.checkin_exit_core(p_event, p_registration, p_order, p_name, p_gate, p_zone, p_session,
    p_method, p_staff, p_client_id, p_device, p_scanned_at, false);
end;
$function$
;

CREATE OR REPLACE FUNCTION events.checkin_snapshot(p_event uuid, p_code text, p_device text DEFAULT NULL::text, p_route text DEFAULT NULL::text, p_app_version text DEFAULT NULL::text, p_agent text DEFAULT NULL::text, p_queued integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_role jsonb;
  v_event events.events;
  v_cfg jsonb;
  v_offline jsonb;
  v_enabled boolean;
  v_refresh integer;
  v_allow_capped boolean;
  v_reentry text;
  v_caps jsonb;
  v_tickets jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_sells boolean;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  select * into v_event from events.events where id = p_event and deleted_at is null;
  select s.config into v_cfg from events.checkin_settings s
    where s.project_id = v_event.project_id and s.deleted_at is null limit 1;
  v_cfg := coalesce(v_cfg, '{}'::jsonb);
  v_offline := coalesce(v_cfg->'offline', '{}'::jsonb);

  -- Per-event switch, then the project default, then the older Check-in App "Offline caching" toggle.
  v_enabled := coalesce(
    case when jsonb_typeof(v_offline #> array['events', p_event::text]) = 'boolean'
      then (v_offline #>> array['events', p_event::text])::boolean end,
    case when jsonb_typeof(v_offline->'enabled') = 'boolean' then (v_offline->>'enabled')::boolean end,
    case when jsonb_typeof(v_cfg #> '{checkinApp,offlineCache}') = 'boolean'
      then (v_cfg #>> '{checkinApp,offlineCache}')::boolean end,
    false);
  v_refresh := least(120, greatest(1, coalesce(
    case when jsonb_typeof(v_offline->'refreshMinutes') = 'number' then round((v_offline->>'refreshMinutes')::numeric)::integer end,
    5)));
  v_allow_capped := coalesce(
    case when jsonb_typeof(v_offline->'allowCappedZones') = 'boolean' then (v_offline->>'allowCappedZones')::boolean end,
    false);
  v_reentry := coalesce(nullif(v_cfg #>> '{checkinApp,reentry}', ''), 'once');

  select coalesce(jsonb_agg(jsonb_build_object(
      'zoneKey', c.zone_key, 'zone', c.zone_name, 'hardCap', c.hard_cap, 'warnPct', c.warn_pct, 'reentry', c.reentry
    )), '[]'::jsonb)
    into v_caps
    from events.checkin_capacity c
    where c.event_id = p_event and c.deleted_at is null;

  v_sells := events.event_sells_tickets(v_event.metadata);
  if v_enabled then
    with att as (
      select a.registration_id, a.order_id, coalesce(a.session_id, '') as s,
             lower(coalesce(btrim(a.zone), '')) as zk, a.status, a.checked_in_at as moved_at, a.created_at,
             a.gate, a.device_id
      from events.checkin_attendance a
      where a.event_id = p_event and a.deleted_at is null and a.status in ('in', 'out')
    ),
    reg_email as (
      select r.id, lower(btrim(r.email)) as em
      from events.registrations r
      where r.event_id = p_event and r.deleted_at is null and coalesce(btrim(r.email), '') <> ''
    ),
    ord as (
      select o.id, o.buyer_name, o.buyer_email, o.ticket_name, o.quantity, o.status, o.cancelled_at,
             o.total, o.refunded_total, lower(btrim(coalesce(o.buyer_email, ''))) as em
      from events.event_orders o
      where o.event_id = p_event
    ),
    linked as (
      select att.registration_id as tid, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att where att.registration_id is not null
      union all
      select att.order_id, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att where att.order_id is not null
      union all
      select ord.id, att.s, att.zk, att.status, att.moved_at, att.created_at, att.gate, att.device_id
      from att
      join reg_email re on re.id = att.registration_id
      join ord on ord.em = re.em and ord.em <> ''
    ),
    scope_rows as (
      select tid, s, zk,
        (array_agg(status order by moved_at desc, created_at desc))[1] = 'in' as inside,
        bool_or(status = 'out') as exited,
        (array_agg(moved_at order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_at,
        (array_agg(gate order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_gate,
        (array_agg(device_id order by moved_at desc, created_at desc) filter (where status = 'in'))[1] as last_device
      from linked
      group by tid, s, zk
    ),
    scopes as (
      select tid, jsonb_object_agg(s || '|' || zk, jsonb_strip_nulls(jsonb_build_object(
        'in', inside, 'out', exited, 'at', last_at, 'gate', last_gate, 'device', last_device))) as doc
      from scope_rows
      group by tid
    ),
    covered as (
      select distinct em from ord where em <> ''
    ),
    seated as (
      select c.for_order, c.found_seats
      from events.checkin_seats(p_event, (select array_agg(ord.id) from ord)) c
    ),
    tickets as (
      select jsonb_build_object(
        'id', r.id, 'kind', 'registration',
        'name', coalesce(r.name, ''), 'email', coalesce(r.email, ''),
        'code', upper(substring(replace(r.id::text, '-', ''), 1, 8)), 'ticket', '',
        'party', greatest(1, coalesce(r.party_size, 1)), 'status', coalesce(r.status, ''),
        'admissible', coalesce(r.status, '') in ('Confirmed', 'Checked-in'),
        'due', v_sells and (r.approved_at is not null or r.source = 'Online'),
        'scopes', coalesce(sc.doc, '{}'::jsonb)) as doc
      from events.registrations r
      left join scopes sc on sc.tid = r.id
      where r.event_id = p_event and r.deleted_at is null
        and not exists (
          select 1 from covered c
          where coalesce(btrim(r.email), '') <> '' and c.em = lower(btrim(r.email))
        )
      union all
      select jsonb_build_object(
        'id', o.id, 'kind', 'order',
        'name', coalesce(o.buyer_name, ''), 'email', coalesce(o.buyer_email, ''),
        'code', upper(substring(replace(o.id::text, '-', ''), 1, 8)), 'ticket', coalesce(o.ticket_name, ''),
        'party', greatest(1, coalesce(o.quantity, 1)),
        'status', case
          when o.cancelled_at is not null or o.status = 'cancelled' then 'Cancelled'
          when o.status = 'refunded' or (o.total > 0 and o.refunded_total >= o.total) then 'Refunded'
          else 'Confirmed'
        end,
        'admissible', o.cancelled_at is null
          and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded')
          and not (o.total > 0 and o.refunded_total >= o.total),
        'scopes', coalesce(sc.doc, '{}'::jsonb))
        || case when st.found_seats is null then '{}'::jsonb else jsonb_build_object('seats', st.found_seats) end
      from ord o
      left join scopes sc on sc.tid = o.id
      left join seated st on st.for_order = o.id
    )
    select coalesce(jsonb_agg(t.doc), '[]'::jsonb), count(*)::integer
      into v_tickets, v_count
      from tickets t;
  end if;

  perform events.checkin_touch_device(p_event, p_device, p_route, v_role->>'name', p_app_version, p_agent,
    p_queued, 'snapshot', v_count, 0, 0);

  return jsonb_build_object(
    'version', (extract(epoch from clock_timestamp()) * 1000)::bigint,
    'generatedAt', now(),
    'enabled', v_enabled,
    'settings', jsonb_build_object('refreshMinutes', v_refresh, 'allowCappedZones', v_allow_capped, 'reentry', v_reentry),
    'event', jsonb_build_object(
      'id', p_event,
      'name', coalesce(v_event.name, ''),
      'gates', coalesce(v_event.metadata #> '{checkinGates,gates}', '[]'::jsonb),
      'zones', coalesce(v_event.metadata #> '{checkinGates,zones}', '[]'::jsonb),
      'sessions', coalesce(v_event.metadata #> '{checkinSessions,sessions}', '[]'::jsonb)),
    'caps', v_caps,
    'count', v_count,
    'tickets', v_tickets);
end;
$function$
;

CREATE OR REPLACE FUNCTION events.nfc_tap(p_device_key text, p_nfc_uid text, p_idempotency_key text DEFAULT NULL::text, p_tapped_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_point events.nfc_entry_points%rowtype;
  v_cred events.nfc_credentials%rowtype;
  v_existing events.nfc_taps%rowtype;
  v_reg events.registrations%rowtype;
  v_order events.event_orders%rowtype;
  v_uid text;
  v_key text;
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_at timestamptz := coalesce(p_tapped_at, now());
  v_purpose text;
  v_prior integer;
  v_amount integer := 0;
  v_status text := 'free';
  v_attendance uuid;
  v_already boolean := false;
  v_tap_id uuid := gen_random_uuid();
  v_name text;
  v_holder text;
  v_session text;
  v_lead uuid;
  v_lead_new boolean := false;
  v_outcome text := 'logged';
  v_ticket_ok boolean := true;
  v_email text;
  v_phone text;
  v_company text;
  v_title text;
  v_ct_company text;
  v_ct_title text;
  v_ct_phone text;
  v_exhibitor_ref text;
  v_attendee_ref text;
  v_last_move text;
  v_full jsonb;
begin
  if p_device_key is null or btrim(p_device_key) = '' then
    return jsonb_build_object('ok', false, 'reason', 'INVALID_POINT');
  end if;
  v_uid := upper(btrim(coalesce(p_nfc_uid, '')));
  v_key := events.nfc_uid_key(v_uid);
  if v_key = '' then
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID');
  end if;

  select * into v_point
    from events.nfc_entry_points
    where device_key = btrim(p_device_key) and deleted_at is null
    limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'INVALID_POINT');
  end if;
  if v_point.active = false then
    return jsonb_build_object('ok', false, 'reason', 'POINT_INACTIVE');
  end if;
  v_purpose := coalesce(nullif(v_point.purpose, ''), 'gate');

  -- Idempotent replay: same point + key returns the original receipt untouched.
  if v_idem is not null then
    select * into v_existing
      from events.nfc_taps
      where entry_point_id = v_point.id and idempotency_key = v_idem and deleted_at is null
      limit 1;
    if found then
      return events.nfc_tap_receipt(v_existing, v_point, true, false);
    end if;
  end if;

  select * into v_cred
    from events.nfc_credentials c
    where c.event_id = v_point.event_id
      and c.deleted_at is null
      and c.nfc_uid <> ''
      and events.nfc_uid_key(c.nfc_uid) = v_key
    order by (c.status = 'active') desc, c.updated_at desc
    limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID');
  end if;
  if v_cred.status = 'unassigned' then
    perform events.smart_badge_log_rejection(v_point, v_cred.id, 'UNASSIGNED', v_idem, v_at);
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_UID', 'badge_status', 'unassigned');
  end if;
  if v_cred.status in ('lost', 'revoked', 'replaced') or v_cred.active = false then
    perform events.smart_badge_log_rejection(v_point, v_cred.id, upper(v_cred.status), v_idem, v_at);
    return jsonb_build_object('ok', false, 'reason', 'CREDENTIAL_INACTIVE', 'badge_status', v_cred.status);
  end if;

  if v_cred.registration_id is not null then
    select * into v_reg from events.registrations where id = v_cred.registration_id;
  end if;
  if v_cred.order_id is not null then
    select * into v_order from events.event_orders where id = v_cred.order_id;
  end if;
  v_name := coalesce(
    nullif(btrim(v_cred.label), ''),
    nullif(btrim(v_reg.name), ''),
    nullif(btrim(v_order.buyer_name), ''),
    v_uid
  );
  v_holder := nullif(btrim(coalesce(v_cred.attendee_key, '')), '');

  -- A cancelled / refunded / declined ticket no longer gets through doors or into sessions.
  if v_purpose in ('gate', 'session') then
    if v_order.id is not null and (
      v_order.cancelled_at is not null
      or coalesce(v_order.status, '') in ('cancelled', 'refunded')
      or (v_order.total > 0 and coalesce(v_order.refunded_total, 0) >= v_order.total)
    ) then
      v_ticket_ok := false;
    end if;
    if v_reg.id is not null and (
      v_reg.deleted_at is not null
      or coalesce(v_reg.status, '') ~* '(waitlist|cancel|declin|reject|pending)'
    ) then
      v_ticket_ok := false;
    end if;
    if not v_ticket_ok then
      perform events.smart_badge_log_rejection(v_point, v_cred.id, 'TICKET_INVALID', v_idem, v_at);
      return jsonb_build_object('ok', false, 'reason', 'TICKET_INVALID', 'badge_status', v_cred.status,
        'attendee', jsonb_build_object('name', v_name));
    end if;
  end if;

  -- Serialise taps of one badge so two readers can't double-admit, double-bill or double-capture.
  perform pg_advisory_xact_lock(hashtext('nfc_tap:' || v_cred.id::text));
  if v_idem is not null then
    select * into v_existing
      from events.nfc_taps
      where entry_point_id = v_point.id and idempotency_key = v_idem and deleted_at is null
      limit 1;
    if found then
      return events.nfc_tap_receipt(v_existing, v_point, true, false);
    end if;
  end if;

  -- Billing (gate + payment only).
  if v_purpose in ('gate', 'payment') then
    if v_point.billing_mode = 'free' then
      v_amount := 0;
      v_status := 'free';
    elsif v_point.billing_mode = 'paid_once' then
      -- Once per holder: a replacement chip doesn't pay again.
      select count(*) into v_prior
        from events.nfc_taps t
        where t.entry_point_id = v_point.id
          and t.status in ('pending', 'settled')
          and t.deleted_at is null
          and (
            t.credential_id = v_cred.id
            or (v_holder is not null and t.credential_id in (
              select c.id from events.nfc_credentials c
              where c.event_id = v_point.event_id and c.attendee_key = v_holder
            ))
          );
      if coalesce(v_prior, 0) > 0 then
        v_amount := 0;
        v_status := 'free';
      else
        v_amount := greatest(0, coalesce(v_point.amount_cents, 0));
        v_status := case when v_amount = 0 then 'free' else 'pending' end;
      end if;
    else
      v_amount := greatest(0, coalesce(v_point.amount_cents, 0));
      v_status := case when v_amount = 0 then 'free' else 'pending' end;
    end if;
  end if;

  -- Presence: the door for gates, the linked session for session points. Deduped per holder, so each badge on a
  -- multi-ticket order counts once, while a party admitted by QR (no holder) covers every badge on it.
  if v_purpose = 'session' then
    v_session := nullif(btrim(coalesce(v_point.session_id, '')), '');
  end if;
  if v_purpose = 'gate' or (v_purpose = 'session' and v_session is not null) then
    -- Speakers, sponsors and team hold badges without a ticket; their roster key is the identity.
    if v_cred.registration_id is not null or v_cred.order_id is not null or v_holder is not null then
      -- Inside = the latest in/out movement for this holder in this (session, zone) scope is an 'in'; after an exit a tap re-admits.
      select a.status into v_last_move
        from events.checkin_attendance a
        where a.event_id = v_point.event_id
          and a.status in ('in', 'out')
          and a.deleted_at is null
          and a.session_id is not distinct from v_session
          and lower(coalesce(btrim(a.zone), '')) = lower(coalesce(btrim(v_point.zone), ''))
          and (
            (v_cred.registration_id is not null and a.registration_id = v_cred.registration_id)
            or (v_cred.order_id is not null and a.order_id = v_cred.order_id)
            or (v_cred.registration_id is null and v_cred.order_id is null and a.metadata->>'holder' = v_holder)
          )
          and (v_holder is null or coalesce(a.metadata->>'holder', '') in ('', v_holder))
        order by a.checked_in_at desc, a.created_at desc
        limit 1;
      if v_last_move = 'in' then
        v_already := true;
      else
        -- Same hard caps as the scanners; a reader can't override, so a full area refuses (someone already inside never gets here).
        v_full := events.checkin_capacity_full(v_point.event_id, v_point.zone, v_session, 1);
        if v_full is not null then
          perform events.smart_badge_log_rejection(v_point, v_cred.id, 'CAPACITY_FULL', v_idem, v_at);
          return jsonb_build_object('ok', false, 'reason', 'CAPACITY_FULL', 'badge_status', v_cred.status,
            'attendee', jsonb_build_object('name', v_name)) || v_full;
        end if;
        insert into events.checkin_attendance
          (event_id, project_id, registration_id, order_id, attendee_name, ticket_code, gate, zone, session_id,
           method, checked_in_by, status, metadata)
        values
          (v_point.event_id, v_point.project_id, v_cred.registration_id, v_cred.order_id, v_name,
           upper(substring(replace(coalesce(v_cred.order_id, v_cred.registration_id)::text, '-', ''), 1, 8)),
           coalesce(nullif(btrim(v_point.gate), ''), v_point.name), nullif(btrim(v_point.zone), ''), v_session,
           'rfid', 'nfc:' || v_point.name, 'in',
           jsonb_strip_nulls(jsonb_build_object('party', 1, 'holder', v_holder, 'badgeId', v_cred.id, 'entryPointId', v_point.id)))
        returning id into v_attendance;
      end if;
    end if;
    v_outcome := case
      when v_attendance is not null and v_purpose = 'session' then 'checked_in'
      when v_attendance is not null then 'admitted'
      when v_already then 'already_in'
      else 'logged'
    end;
  elsif v_purpose = 'payment' then
    v_outcome := case when v_status = 'pending' then 'charged' else 'free' end;
  end if;

  -- Lead capture for the linked exhibitor, deduped per exhibitor + attendee.
  if v_purpose = 'lead' and btrim(coalesce(v_point.exhibitor_name, '')) <> '' then
    v_exhibitor_ref := case
      when v_point.exhibitor_id is not null then coalesce(v_point.exhibitor_kind, 'custom') || ':' || v_point.exhibitor_id::text
      else 'name:' || lower(btrim(v_point.exhibitor_name))
    end;
    v_attendee_ref := coalesce(
      v_holder,
      case when v_cred.registration_id is not null then 'reg:' || v_cred.registration_id::text end,
      case when v_cred.order_id is not null then 'order:' || v_cred.order_id::text end,
      'badge:' || v_cred.id::text
    );
    v_email := coalesce(
      nullif(btrim(v_reg.email), ''),
      nullif(btrim(v_order.buyer_email), ''),
      nullif(btrim(v_cred.metadata->'holder'->>'email'), '')
    );
    v_phone := coalesce(nullif(btrim(v_reg.phone), ''), nullif(btrim(v_cred.metadata->'holder'->>'phone'), ''));
    v_company := coalesce(
      nullif(btrim(v_reg.metadata->>'company'), ''),
      (select nullif(btrim(kv.value), '') from jsonb_each_text(coalesce(v_reg.answers, '{}'::jsonb)) kv
         where kv.key ~* '(company|organi[sz]ation|employer|business)' limit 1),
      nullif(btrim(v_cred.metadata->'holder'->>'company'), '')
    );
    v_title := nullif(btrim(v_cred.metadata->'holder'->>'title'), '');
    if v_email is not null then
      select nullif(btrim(ct.company), ''), nullif(btrim(ct.title), ''), nullif(btrim(ct.phone), '')
        into v_ct_company, v_ct_title, v_ct_phone
        from events.contacts ct
        where ct.project_id = v_point.project_id and lower(ct.email) = lower(v_email) and ct.deleted_at is null
        limit 1;
      v_company := coalesce(v_company, v_ct_company);
      v_title := coalesce(v_title, v_ct_title);
      v_phone := coalesce(v_phone, v_ct_phone);
    end if;

    insert into events.checkin_leads
      (event_id, project_id, exhibitor, attendee_name, contact, captured_at, metadata,
       registration_id, order_id, exhibitor_ref, attendee_ref)
    values
      (v_point.event_id, v_point.project_id, btrim(v_point.exhibitor_name), v_name,
       jsonb_strip_nulls(jsonb_build_object('email', v_email, 'phone', v_phone, 'company', v_company, 'title', v_title)),
       v_at,
       jsonb_strip_nulls(jsonb_build_object(
         'source', 'smart_badge', 'badgeId', v_cred.id, 'entryPointId', v_point.id, 'tapId', v_tap_id,
         'taps', 1, 'lastTapAt', v_at, 'exhibitorKind', v_point.exhibitor_kind, 'exhibitorId', v_point.exhibitor_id)),
       v_cred.registration_id, v_cred.order_id, v_exhibitor_ref, v_attendee_ref)
    on conflict do nothing
    returning id into v_lead;
    if v_lead is not null then
      v_lead_new := true;
    else
      update events.checkin_leads l
        set metadata = l.metadata || jsonb_build_object(
          'taps', case when l.metadata->>'taps' ~ '^\d+$' then (l.metadata->>'taps')::integer + 1 else 2 end,
          'lastTapAt', v_at)
        where l.event_id = v_point.event_id
          and l.exhibitor_ref = v_exhibitor_ref
          and l.attendee_ref = v_attendee_ref
          and l.deleted_at is null
        returning l.id into v_lead;
    end if;
    v_outcome := case when v_lead_new then 'lead_captured' else 'lead_repeat' end;
  end if;

  insert into events.nfc_taps
    (id, project_id, event_id, entry_point_id, credential_id, registration_id, order_id, nfc_uid, attendee_name,
     amount_cents, currency, status, billing_mode, idempotency_key, tapped_at, attendance_id,
     purpose, outcome, session_id, lead_id, metadata)
  values
    (v_tap_id, v_point.project_id, v_point.event_id, v_point.id, v_cred.id, v_cred.registration_id, v_cred.order_id,
     v_uid, v_name, v_amount, coalesce(v_point.currency, 'usd'), v_status, v_point.billing_mode, v_idem, v_at,
     v_attendance, v_purpose, v_outcome, v_session, v_lead,
     jsonb_strip_nulls(jsonb_build_object(
       'point', v_point.name,
       'location', nullif(btrim(v_point.location), ''),
       'sessionName', nullif(btrim(v_point.session_name), ''),
       'exhibitor', nullif(btrim(v_point.exhibitor_name), ''),
       'holder', v_holder,
       'serial', nullif(v_cred.serial, ''))))
  returning * into v_existing;

  return events.nfc_tap_receipt(v_existing, v_point, false, v_already);
end;
$function$
;

CREATE OR REPLACE FUNCTION events.nfc_point_config(p_device_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'events', 'public'
AS $function$
declare
  v_point record;
begin
  select * into v_point
    from events.nfc_entry_points
    where device_key = btrim(coalesce(p_device_key, '')) and deleted_at is null
    limit 1;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_point.id,
    'name', v_point.name,
    'location', v_point.location,
    'event_id', v_point.event_id,
    'project_id', v_point.project_id,
    'amount_cents', v_point.amount_cents,
    'currency', v_point.currency,
    'billing_mode', v_point.billing_mode,
    'active', v_point.active,
    'purpose', coalesce(v_point.purpose, 'gate'),
    'session', case when v_point.purpose = 'session' and v_point.session_id is not null
      then jsonb_build_object('id', v_point.session_id, 'name', v_point.session_name) end,
    'exhibitor', case when v_point.purpose = 'lead' and btrim(coalesce(v_point.exhibitor_name, '')) <> ''
      then jsonb_build_object('name', v_point.exhibitor_name, 'kind', v_point.exhibitor_kind) end
  );
end;
$function$
;

grant execute on function events.checkin_search(uuid, text, text, text) to anon, authenticated, service_role;
drop function if exists events.door_setup(uuid, jsonb);
drop function if exists events.checkin_lookup(uuid, text, text, text, text, integer, integer);
drop function if exists events.self_checkin(uuid, uuid, text, text, uuid, timestamptz);
drop function if exists events.door_list(uuid, text, text, text);
drop function if exists events.door_day(uuid, timestamptz);
drop function if exists events.zone_places(uuid, text, uuid, uuid);
drop function if exists events.order_places(jsonb, jsonb, jsonb);
drop function if exists events.zone_tickets(jsonb, jsonb, text);
drop function if exists events.door_refusal(jsonb, jsonb, text, text, text);
drop function if exists events.door_has(jsonb, text);
drop function if exists events.door_scope(jsonb, jsonb);
drop function if exists events.door_rules(uuid);
drop function if exists events.as_list(jsonb);
drop function if exists events.switched(jsonb, text[], boolean);
notify pgrst, 'reload schema';

-- @up
-- Door staff now see each guest's section, row and seat: checkin_search gains a seats column and checkin_snapshot adds
-- seats to each seated order, so the offline guest list carries them too. Nothing else about either function changes.
-- The app works before and after this, so push it before or after the deploy.

-- The live seats behind an event's orders. Internal: only the code-checked functions below call it.
create or replace function events.checkin_seats(p_event uuid, p_orders uuid[])
returns table (for_order uuid, found_seats jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select a.order_id,
         jsonb_agg(jsonb_build_object('section', sec.name, 'row', s.row_label, 'seat', s.seat_label)
           order by sec.name, s.row_label, s.seat_label)
    from events.seat_assignments a
    join events.seats s on s.id = a.seat_id
    join events.seat_map_sections sec on sec.id = s.section_id
   where a.event_id = p_event
     and a.order_id = any(p_orders)
     and a.released_at is null
   group by a.order_id;
$$;
revoke all on function events.checkin_seats(uuid, uuid[]) from public, anon, authenticated;

-- A new result column needs a drop first; the deployed app reads columns by name, so the extra one is ignored.
drop function if exists events.checkin_search(uuid, text, text, text);
create or replace function events.checkin_search(p_event uuid, p_code text, p_query text, p_session text default null)
returns table (
  kind text,
  registration_id uuid,
  order_id uuid,
  name text,
  email text,
  ticket_code text,
  ticket_name text,
  party_size integer,
  status text,
  admissible boolean,
  checked_in boolean,
  seats jsonb
)
language plpgsql
stable
security definer
set search_path = events, public
as $$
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
$$;

grant execute on function events.checkin_search(uuid, text, text, text) to anon, authenticated;

create or replace function events.checkin_snapshot(
  p_event uuid,
  p_code text,
  p_device text default null,
  p_route text default null,
  p_app_version text default null,
  p_agent text default null,
  p_queued integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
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
$$;

-- @down
drop function if exists events.checkin_search(uuid, text, text, text);
create or replace function events.checkin_search(p_event uuid, p_code text, p_query text, p_session text default null)
returns table (
  kind text,
  registration_id uuid,
  order_id uuid,
  name text,
  email text,
  ticket_code text,
  ticket_name text,
  party_size integer,
  status text,
  admissible boolean,
  checked_in boolean
)
language plpgsql
stable
security definer
set search_path = events, public
as $$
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
    limit 25;
end;
$$;

grant execute on function events.checkin_search(uuid, text, text, text) to anon, authenticated;

create or replace function events.checkin_snapshot(
  p_event uuid,
  p_code text,
  p_device text default null,
  p_route text default null,
  p_app_version text default null,
  p_agent text default null,
  p_queued integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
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
      from ord o
      left join scopes sc on sc.tid = o.id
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
$$;

drop function if exists events.checkin_seats(uuid, uuid[]);

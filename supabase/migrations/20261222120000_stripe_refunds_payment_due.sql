-- @up
-- Refunds now go out through Stripe (lib/orders/refund.js) and are recorded here afterwards, so recording is server only.
-- Check-in tells staff when an approved guest has no payment on record; the guest is still admitted.
-- Deploy the app code first, then push.

-- 1. Refunds ------------------------------------------------------------------
alter table events.order_refunds add column if not exists stripe_refund_id text;
create unique index if not exists events_order_refunds_stripe_idx
  on events.order_refunds (stripe_refund_id) where stripe_refund_id is not null;

drop function if exists events.issue_order_refund(uuid, numeric, text, text, text, text);
create or replace function events.issue_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default '',
  p_reason_code text default 'other',
  p_method text default 'original',
  p_actor text default '',
  p_stripe_refund_id text default null
)
returns table (ok boolean, refund_id uuid, refunded_total numeric, order_total numeric)
language plpgsql
security definer
set search_path = events
as $$
#variable_conflict use_column
declare
  v_total numeric;
  v_refunded numeric;
  v_event uuid;
  v_project uuid;
  v_amount numeric;
  v_refund uuid;
begin
  select o.total, o.refunded_total, o.event_id, o.project_id
    into v_total, v_refunded, v_event, v_project
    from events.event_orders o
    where o.id = p_order_id
    for update;

  if not found then
    return query select false, null::uuid, 0::numeric, 0::numeric;
    return;
  end if;

  perform events.require_project_access(v_project);

  -- The same Stripe refund is recorded once, however many times it is reported.
  if p_stripe_refund_id is not null then
    select r.id into v_refund from events.order_refunds r where r.stripe_refund_id = p_stripe_refund_id;
    if found then
      return query select true, v_refund, v_refunded, v_total;
      return;
    end if;
  end if;

  -- Clamp so the running refunded total never exceeds the order total.
  v_amount := least(greatest(coalesce(p_amount, 0), 0), greatest(v_total - v_refunded, 0));
  if v_amount <= 0 then
    return query select false, null::uuid, v_refunded, v_total;
    return;
  end if;

  insert into events.order_refunds
    (order_id, event_id, project_id, amount, reason, reason_code, method, status, stripe_refund_id)
  values
    (p_order_id, v_event, v_project, v_amount, coalesce(p_reason, ''),
     coalesce(p_reason_code, 'other'), coalesce(p_method, 'original'), 'Issued', p_stripe_refund_id)
  returning id into v_refund;

  update events.event_orders
    set refunded_total = refunded_total + v_amount,
        status = case when refunded_total + v_amount >= total then 'refunded' else status end
    where id = p_order_id
    returning refunded_total, total into v_refunded, v_total;

  -- Give the money back on the event's revenue tally.
  if v_event is not null then
    update events.events set revenue = greatest(0, revenue - v_amount) where id = v_event;
  end if;

  insert into events.order_events (order_id, project_id, type, summary, amount, actor)
  values (
    p_order_id, v_project, 'refund_issued',
    case when p_stripe_refund_id is null then 'Refund recorded' else 'Refund sent through Stripe' end || case when coalesce(p_reason, '') <> '' then ' — ' || p_reason else '' end,
    v_amount, coalesce(p_actor, '')
  );

  return query select true, v_refund, v_refunded, v_total;
end;
$$;
revoke all on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) from public, anon, authenticated;
grant execute on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) to service_role;

-- 2. Payment alert at check-in ------------------------------------------------
-- True when at least one of the event's tickets costs money.
create or replace function events.event_sells_tickets(p_metadata jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(p_metadata->'tickets') = 'array' then p_metadata->'tickets' else '[]'::jsonb end) t(val)
    where coalesce(t.val->>'price', '') ~ '[1-9]');
$$;

-- Adds paymentDue to a successful admit: the guest signed up online or was approved, the event sells tickets,
-- and no order still in force covers their email. Guests the organiser added by hand are left alone.
create or replace function events.checkin_with_payment(p_event uuid, p_registration uuid, p_result jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_registration is null or p_result->>'ok' is distinct from 'true' then p_result
    else p_result || jsonb_build_object('paymentDue', exists (
      select 1 from events.registrations r join events.events e on e.id = r.event_id
      where r.id = p_registration and r.event_id = p_event
        and (r.approved_at is not null or r.source = 'Online')
        and events.event_sells_tickets(e.metadata)
        and not exists (
          select 1 from events.event_orders o
          where o.event_id = p_event and coalesce(btrim(r.email), '') <> ''
            and lower(btrim(o.buyer_email)) = lower(btrim(r.email))
            and o.cancelled_at is null
            and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded')
            and not (o.total > 0 and o.refunded_total >= o.total)))) end;
$$;
revoke all on function events.event_sells_tickets(jsonb) from public, anon, authenticated;
revoke all on function events.checkin_with_payment(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function events.checkin_admit(
  p_event uuid,
  p_code text,
  p_registration uuid default null,
  p_order uuid default null,
  p_name text default '',
  p_ticket_code text default null,
  p_gate text default null,
  p_zone text default null,
  p_session text default null,
  p_method text default 'manual',
  p_staff text default null,
  p_client_id uuid default null,
  p_device text default null,
  p_scanned_at timestamptz default null,
  p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_role jsonb;
  v_result jsonb;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  v_result := events.checkin_admit_core(p_event, v_role, p_registration, p_order, p_name, p_ticket_code,
    p_gate, p_zone, p_session, p_method, p_staff, p_client_id, p_device, p_scanned_at, p_override_reason, false);
  if p_device is not null then
    perform events.checkin_touch_device(p_event, p_device, null, v_role->>'name', null, null, null, 'seen');
  end if;
  return events.checkin_with_payment(p_event, p_registration, v_result);
end;
$$;

create or replace function events.checkin_admit_member(
  p_event uuid,
  p_registration uuid default null,
  p_order uuid default null,
  p_name text default '',
  p_method text default 'manual',
  p_staff text default null,
  p_override_reason text default null,
  p_client_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
begin
  select project_id into v_project from events.events where id = p_event and deleted_at is null;
  if v_project is null or not events.can_access_project(v_project) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return events.checkin_with_payment(p_event, p_registration, events.checkin_admit_core(
    p_event,
    jsonb_build_object('name', 'Dashboard', 'permissions', jsonb_build_object('canOverride', true)),
    p_registration, p_order, p_name, null, null, null, null,
    coalesce(nullif(btrim(coalesce(p_method, '')), ''), 'manual'),
    coalesce(nullif(btrim(coalesce(p_staff, '')), ''), 'Name search'),
    p_client_id, null, null, p_override_reason, false));
end;
$$;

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

-- @down
create or replace function events.checkin_admit(
  p_event uuid,
  p_code text,
  p_registration uuid default null,
  p_order uuid default null,
  p_name text default '',
  p_ticket_code text default null,
  p_gate text default null,
  p_zone text default null,
  p_session text default null,
  p_method text default 'manual',
  p_staff text default null,
  p_client_id uuid default null,
  p_device text default null,
  p_scanned_at timestamptz default null,
  p_override_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_role jsonb;
  v_result jsonb;
begin
  v_role := events.checkin_validate_code(p_event, p_code);
  if v_role is null then
    raise exception 'INVALID_CODE' using errcode = 'check_violation';
  end if;
  v_result := events.checkin_admit_core(p_event, v_role, p_registration, p_order, p_name, p_ticket_code,
    p_gate, p_zone, p_session, p_method, p_staff, p_client_id, p_device, p_scanned_at, p_override_reason, false);
  if p_device is not null then
    perform events.checkin_touch_device(p_event, p_device, null, v_role->>'name', null, null, null, 'seen');
  end if;
  return v_result;
end;
$$;

create or replace function events.checkin_admit_member(
  p_event uuid,
  p_registration uuid default null,
  p_order uuid default null,
  p_name text default '',
  p_method text default 'manual',
  p_staff text default null,
  p_override_reason text default null,
  p_client_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_project uuid;
begin
  select project_id into v_project from events.events where id = p_event and deleted_at is null;
  if v_project is null or not events.can_access_project(v_project) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return events.checkin_admit_core(
    p_event,
    jsonb_build_object('name', 'Dashboard', 'permissions', jsonb_build_object('canOverride', true)),
    p_registration, p_order, p_name, null, null, null, null,
    coalesce(nullif(btrim(coalesce(p_method, '')), ''), 'manual'),
    coalesce(nullif(btrim(coalesce(p_staff, '')), ''), 'Name search'),
    p_client_id, null, null, p_override_reason, false);
end;
$$;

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

drop function if exists events.checkin_with_payment(uuid, uuid, jsonb);
drop function if exists events.event_sells_tickets(jsonb);

drop function if exists events.issue_order_refund(uuid, numeric, text, text, text, text, text);
create or replace function events.issue_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default '',
  p_reason_code text default 'other',
  p_method text default 'original',
  p_actor text default ''
)
returns table (ok boolean, refund_id uuid, refunded_total numeric, order_total numeric)
language plpgsql
security definer
set search_path = events
as $$
#variable_conflict use_column
declare
  v_total numeric;
  v_refunded numeric;
  v_event uuid;
  v_project uuid;
  v_amount numeric;
  v_refund uuid;
begin
  select o.total, o.refunded_total, o.event_id, o.project_id
    into v_total, v_refunded, v_event, v_project
    from events.event_orders o
    where o.id = p_order_id
    for update;

  if not found then
    return query select false, null::uuid, 0::numeric, 0::numeric;
    return;
  end if;

  perform events.require_project_access(v_project);

  -- Clamp so the running refunded total never exceeds the order total.
  v_amount := least(greatest(coalesce(p_amount, 0), 0), greatest(v_total - v_refunded, 0));
  if v_amount <= 0 then
    return query select false, null::uuid, v_refunded, v_total;
    return;
  end if;

  insert into events.order_refunds
    (order_id, event_id, project_id, amount, reason, reason_code, method, status)
  values
    (p_order_id, v_event, v_project, v_amount, coalesce(p_reason, ''),
     coalesce(p_reason_code, 'other'), coalesce(p_method, 'original'), 'Issued')
  returning id into v_refund;

  update events.event_orders
    set refunded_total = refunded_total + v_amount,
        status = case when refunded_total + v_amount >= total then 'refunded' else status end
    where id = p_order_id
    returning refunded_total, total into v_refunded, v_total;

  -- Give the money back on the event's revenue tally.
  if v_event is not null then
    update events.events set revenue = greatest(0, revenue - v_amount) where id = v_event;
  end if;

  insert into events.order_events (order_id, project_id, type, summary, amount, actor)
  values (
    p_order_id, v_project, 'refund_issued',
    'Refund issued' || case when coalesce(p_reason, '') <> '' then ' — ' || p_reason else '' end,
    v_amount, coalesce(p_actor, '')
  );

  return query select true, v_refund, v_refunded, v_total;
end;
$$;
revoke all on function events.issue_order_refund(uuid, numeric, text, text, text, text) from public, anon;
grant execute on function events.issue_order_refund(uuid, numeric, text, text, text, text) to authenticated, service_role;
drop index if exists events.events_order_refunds_stripe_idx;
alter table events.order_refunds drop column if exists stripe_refund_id;

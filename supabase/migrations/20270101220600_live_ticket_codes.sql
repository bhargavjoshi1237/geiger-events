-- @up
-- Ticket codes that refresh by themselves. The buyer's account shows a code signed for the half minute it is shown in, and the door checks the signature,
-- offline too. One secret for the whole site makes a key per event; only the server and devices signed in with a staff code get an event's key.
create table if not exists events.live_code_secret (
  id boolean primary key default true check (id),
  secret bytea not null
);
alter table events.live_code_secret enable row level security;
revoke all on table events.live_code_secret from public, anon, authenticated, service_role;
insert into events.live_code_secret (secret)
  values (decode(replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'))
  on conflict (id) do nothing;

-- An event's key, or null while its codes don't refresh.
create or replace function events.live_code_key(p_event uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select encode(sha256(s.secret || convert_to(e.id::text, 'UTF8')), 'hex')
    from events.events e cross join events.live_code_secret s
   where e.id = p_event and e.deleted_at is null and events.switched(e.metadata, '{checkin,liveCodes}', false);
$$;
revoke all on function events.live_code_key(uuid) from public, anon, authenticated;
grant execute on function events.live_code_key(uuid) to service_role;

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
    -- Ticket codes that refresh by themselves; a copied or old one is refused at the entrance.
    'live', events.switched(x.meta, '{checkin,liveCodes}', false),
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

create or replace function events.door_setup(p_event uuid, p_role jsonb)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select (x.rules - 'catalog') || jsonb_build_object('scope', events.door_scope(x.rules, p_role), 'liveKey', case when p_role ->> 'type' = 'kiosk' or p_role #>> '{permissions,canScan}' = 'true' then events.live_code_key(p_event) end) from (select events.door_rules(p_event) as rules) x; $$;
notify pgrst, 'reload schema';

-- @down
create or replace function events.door_setup(p_event uuid, p_role jsonb)
returns jsonb
language sql stable security definer set search_path = ''
as $$ select (x.rules - 'catalog') || jsonb_build_object('scope', events.door_scope(x.rules, p_role)) from (select events.door_rules(p_event) as rules) x; $$;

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
drop function if exists events.live_code_key(uuid);
drop table if exists events.live_code_secret;
notify pgrst, 'reload schema';

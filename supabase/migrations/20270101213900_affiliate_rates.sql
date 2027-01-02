-- @up
-- Rates per ticket type and the tickets left out are kept under the ticket's id, so renaming a ticket doesn't lose them. Names saved earlier still count.
create or replace function events.affiliate_ticket_id(p_event uuid, p_name text)
returns text language sql stable security definer set search_path = ''
as $$
  select t.val ->> 'id' from events.events e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e.metadata -> 'tickets') = 'array' then e.metadata -> 'tickets' else '[]'::jsonb end) t(val)
   where e.id = p_event and t.val ->> 'name' = p_name and coalesce(t.val ->> 'id', '') <> '' limit 1;
$$;

-- The rate set for one ticket type, or null when it has none of its own. Anything that isn't a plain number counts as none.
create or replace function events.affiliate_type_rate(p_rates jsonb, p_event uuid, p_ticket text, p_name text)
returns numeric language sql stable security definer set search_path = ''
as $$
  select case when x.raw ~ '^\d{1,9}(\.\d{1,6})?$' then x.raw::numeric end
    from (select coalesce(p_rates ->> coalesce(nullif(p_ticket, ''), events.affiliate_ticket_id(p_event, p_name)), p_rates ->> p_name) as raw) x
   where jsonb_typeof(p_rates) = 'object' and p_rates <> '{}'::jsonb;
$$;

create or replace function events.affiliate_leaves_out(p_rules jsonb, p_event uuid, p_ticket text, p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case when jsonb_typeof(p_rules -> 'excludedTicketTypes') = 'array' and jsonb_array_length(p_rules -> 'excludedTicketTypes') > 0
    then coalesce(p_rules -> 'excludedTicketTypes' ? p_name, false) or coalesce(p_rules -> 'excludedTicketTypes' ? coalesce(nullif(p_ticket, ''), events.affiliate_ticket_id(p_event, p_name)), false)
    else false end;
$$;

-- Put into the function that books a commission as it stands, so its other checks stay as they are.
do $$
declare
  v_def text := pg_get_functiondef('events.attribute_affiliate_order(uuid, text, text)'::regprocedure);
  v_pair text[];
begin
  if v_def like '%affiliate_type_rate%' then return; end if;
  foreach v_pair slice 1 in array array[
    array['if v_tier.id is not null and v_tier.ticket_type_rates ? v_order.ticket_name then', 'if v_tier.id is not null then'],
    array['v_type_rate := (v_tier.ticket_type_rates ->> v_order.ticket_name)::numeric;', 'v_type_rate := events.affiliate_type_rate(v_tier.ticket_type_rates, v_order.event_id, null, v_order.ticket_name);'],
    array['coalesce((v_tier.ticket_type_rates ->> l.name)::numeric, v_rate_value, 0) as rate', 'coalesce(events.affiliate_type_rate(v_tier.ticket_type_rates, v_order.event_id, l."ticketId", l.name), v_rate_value, 0) as rate'],
    array['from jsonb_to_recordset(v_lines) l(name text, qty integer, unit numeric)', 'from jsonb_to_recordset(v_lines) l("ticketId" text, name text, qty integer, unit numeric)'],
    array['where not coalesce(v_program.rules -> ''excludedTicketTypes'' ? (l.val->>''name''), false);', 'where not events.affiliate_leaves_out(v_program.rules, v_order.event_id, l.val->>''ticketId'', l.val->>''name'');'],
    array['where x = v_order.ticket_name', 'where events.affiliate_leaves_out(v_program.rules, v_order.event_id, null, v_order.ticket_name)']
  ] loop
    if position(v_pair[1] in v_def) = 0 then raise exception 'events.attribute_affiliate_order has changed: % was not found', v_pair[1]; end if;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  end loop;
  execute v_def;
end;
$$;

-- A program can't end before it starts. Programs saved earlier are left alone until they're changed.
alter table events.affiliate_programs drop constraint if exists affiliate_programs_dates_check;
alter table events.affiliate_programs add constraint affiliate_programs_dates_check check (starts_at is null or ends_at is null or ends_at > starts_at) not valid;

revoke all on function events.affiliate_ticket_id(uuid, text), events.affiliate_type_rate(jsonb, uuid, text, text), events.affiliate_leaves_out(jsonb, uuid, text, text) from public, anon, authenticated;

notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_def text := pg_get_functiondef('events.attribute_affiliate_order(uuid, text, text)'::regprocedure);
begin
  v_def := replace(v_def, 'if v_tier.id is not null then', 'if v_tier.id is not null and v_tier.ticket_type_rates ? v_order.ticket_name then');
  v_def := replace(v_def, 'v_type_rate := events.affiliate_type_rate(v_tier.ticket_type_rates, v_order.event_id, null, v_order.ticket_name);', 'v_type_rate := (v_tier.ticket_type_rates ->> v_order.ticket_name)::numeric;');
  v_def := replace(v_def, 'coalesce(events.affiliate_type_rate(v_tier.ticket_type_rates, v_order.event_id, l."ticketId", l.name), v_rate_value, 0) as rate', 'coalesce((v_tier.ticket_type_rates ->> l.name)::numeric, v_rate_value, 0) as rate');
  v_def := replace(v_def, 'from jsonb_to_recordset(v_lines) l("ticketId" text, name text, qty integer, unit numeric)', 'from jsonb_to_recordset(v_lines) l(name text, qty integer, unit numeric)');
  v_def := replace(v_def, 'where not events.affiliate_leaves_out(v_program.rules, v_order.event_id, l.val->>''ticketId'', l.val->>''name'');', 'where not coalesce(v_program.rules -> ''excludedTicketTypes'' ? (l.val->>''name''), false);');
  v_def := replace(v_def, 'where events.affiliate_leaves_out(v_program.rules, v_order.event_id, null, v_order.ticket_name)', 'where x = v_order.ticket_name');
  execute v_def;
end;
$$;
alter table events.affiliate_programs drop constraint if exists affiliate_programs_dates_check;
drop function if exists events.affiliate_leaves_out(jsonb, uuid, text, text), events.affiliate_type_rate(jsonb, uuid, text, text), events.affiliate_ticket_id(uuid, text);
notify pgrst, 'reload schema';

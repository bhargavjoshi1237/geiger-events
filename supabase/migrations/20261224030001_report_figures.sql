-- Figures for the Analytics screens and Overview, counted and summed in the database so no list limit can shorten them.
-- One set of rules for every report:
--   * Money follows the Orders screen: gross is every order's total, cancelled ones included, because cancelling doesn't return money; net takes refunds off.
--   * Money is always per currency. Two currencies are never added together.
--   * A ticket counts as held until its order is cancelled or refunded in full.
--   * A day is a day at the event, in the event's own time zone.
--   * Orders paid with test cards are counted like the Orders screen counts them, and reported separately so a screen can say so.
-- @up

-- 20261224040003 and 20261224040001 create these two again for their own use. They are here because this file runs first, and @down leaves them alone.
create or replace function events.safe_zone(p_zone text)
returns text
language plpgsql stable set search_path = ''
as $$
begin
  perform now() at time zone p_zone;
  return coalesce(nullif(p_zone, ''), 'Europe/London');
exception when others then
  return 'Europe/London';
end;
$$;

-- Only when it is missing, so the fuller version with event teams is never replaced by this one.
do $do$
begin
  if to_regprocedure('events.event_allows(uuid, text)') is null then
    execute $fn$
      create function events.event_allows(p_event uuid, p_permission text)
      returns boolean
      language sql stable security definer set search_path = ''
      as $body$
        select exists (
          select 1 from events.events e
           where e.id = p_event and events.can_access_project(e.project_id) and events.rbac_allows(p_permission, e.project_id, 'event', e.id));
      $body$
    $fn$;
    revoke all on function events.event_allows(uuid, text) from public, anon;
    grant execute on function events.event_allows(uuid, text) to authenticated, service_role;
  end if;
end;
$do$;

create or replace function events.as_number(p_text text)
returns numeric
language sql immutable set search_path = ''
as $$ select case when btrim(coalesce(p_text, '')) ~ '^-?\d{1,15}(\.\d+)?$' then btrim(p_text)::numeric end; $$;

create or replace function events.order_currency(p_order jsonb, p_event jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select case when c ~ '^[a-z]{3}$' then c else 'usd' end
    from (select lower(coalesce(nullif(p_order ->> 'currency', ''), nullif(p_event #>> '{payments,currency}', ''), 'usd')) as c) x;
$$;

-- Paid on Geiger's sandbox or on a connected account in test mode: no real money moved.
create or replace function events.order_is_test(p_details jsonb)
returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(p_details ->> 'channel', '') = 'demo' or coalesce(p_details #>> '{checkoutSession,livemode}', '') = 'false'; $$;

-- Which events the caller may see in a report: null means every event of the project. Raises when they may see none.
create or replace function events.report_events(p_project uuid, p_event uuid default null, p_permission text default 'events.analytics.view')
returns uuid[]
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
  v_service boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if p_event is not null then
    if not exists (select 1 from events.events e where e.id = p_event and e.project_id = p_project)
       or not (v_service or events.event_allows(p_event, p_permission)) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    return array[p_event];
  end if;
  if v_service or (events.can_access_project(p_project) and events.rbac_allows(p_permission, p_project, 'event', null)) then return null; end if;
  select array_agg(e.id) into v_ids from events.events e
   where e.project_id = p_project and e.deleted_at is null and events.event_allows(e.id, p_permission);
  if v_ids is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  return v_ids;
end;
$$;

-- The dates a report covers. The last day is "today" where the event is; a whole project uses the zone most of its events are in.
create or replace function events.report_range(p_project uuid, p_events uuid[], p_days integer, p_to date default null)
returns table (zone text, today date, from_day date, to_day date, prev_from date, prev_to date)
language sql stable security definer set search_path = ''
as $$
  with z as (
    select events.safe_zone((
      select e.timezone from events.events e
       where e.project_id = p_project and e.deleted_at is null and (p_events is null or e.id = any (p_events)) and coalesce(e.timezone, '') <> ''
       group by e.timezone order by count(*) desc, e.timezone limit 1)) as zone
  ), d as (
    select z.zone, (now() at time zone z.zone)::date as today, case when p_days is null then null else greatest(1, least(p_days, 3660)) end as days from z
  )
  select d.zone, d.today, coalesce(p_to, d.today) - d.days + 1, p_to, coalesce(p_to, d.today) - 2 * d.days + 1, coalesce(p_to, d.today) - d.days from d;
$$;

-- Every order of the project (or of the events given), read the same way for each report.
create or replace function events.report_orders(p_project uuid, p_events uuid[], p_from date default null, p_to date default null)
returns table (
  id uuid, event_id uuid, zone text, at timestamptz, day date, currency text, total numeric, refunded numeric, tax numeric, qty integer,
  cancelled boolean, held boolean, is_test boolean, email text, ticket_name text, ticket_price numeric, metadata jsonb)
language sql stable security definer set search_path = ''
as $$
  with zones as materialized (
    select e.id, events.safe_zone(e.timezone) as zone, e.metadata from events.events e
     where e.project_id = p_project and (p_events is null or e.id = any (p_events))
  ), o as (
    select o.*, coalesce(z.zone, 'Europe/London') as event_zone, z.metadata as event_meta
      from events.event_orders o left join zones z on z.id = o.event_id
     where o.project_id = p_project and (p_events is null or o.event_id = any (p_events))
       and (p_from is null or o.created_at >= p_from::timestamp - interval '1 day') and (p_to is null or o.created_at < p_to::timestamp + interval '2 days')
  )
  select o.id, o.event_id, o.event_zone, o.created_at, x.day, events.order_currency(o.metadata, o.event_meta),
         coalesce(o.total, 0), coalesce(o.refunded_total, 0), coalesce(events.as_number(o.metadata #>> '{tax,amount}'), 0), greatest(1, coalesce(o.quantity, 1)),
         o.cancelled_at is not null, not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total), events.order_is_test(o.stripe_payment_details),
         lower(btrim(coalesce(o.buyer_email, ''))), o.ticket_name, coalesce(o.ticket_price, 0), coalesce(o.metadata, '{}'::jsonb)
    from o cross join lateral (select (o.created_at at time zone o.event_zone)::date as day) x
   where (p_from is null or x.day >= p_from) and (p_to is null or x.day <= p_to);
$$;

-- An order's tickets by type, each with its share of the order's money.
create or replace function events.report_lines(p_metadata jsonb, p_name text, p_price numeric, p_qty integer, p_total numeric)
returns table (name text, qty integer, money numeric)
language sql immutable set search_path = ''
as $$
  with l as (
    select coalesce(nullif(x ->> 'name', ''), 'Ticket') as name, greatest(1, coalesce(events.as_number(x ->> 'qty'), 1))::integer as qty,
           greatest(0, coalesce(events.as_number(x ->> 'unit'), events.as_number(x ->> 'price'), 0)) as unit
      from jsonb_array_elements(case when jsonb_typeof(p_metadata -> 'lines') = 'array' then p_metadata -> 'lines' else '[]'::jsonb end) x
    union all
    select coalesce(nullif(p_name, ''), 'General Admission'), greatest(1, coalesce(p_qty, 1)), greatest(0, coalesce(p_price, 0))
     where jsonb_typeof(p_metadata -> 'lines') is distinct from 'array' or jsonb_array_length(p_metadata -> 'lines') = 0
  ), s as (select sum(unit * qty) as worth, sum(qty) as people from l)
  select l.name, l.qty, coalesce(p_total, 0) * case when s.worth > 0 then l.unit * l.qty / s.worth else l.qty::numeric / s.people end from l cross join s;
$$;

-- Everyone expected at each event and whether they came: one row per order or confirmed registration, a buyer's own registration counted under the order.
-- kind: order | registration (expected) or extra (came without a place that still stands: walk-ins, crew badges, later refunds).
create or replace function events.report_people(p_project uuid, p_events uuid[])
returns table (event_id uuid, kind text, ref uuid, email text, party integer, arrived integer, first_in timestamptz, gate text, method text)
language sql stable security definer set search_path = ''
as $$
  with o as materialized (
    select o.id, o.event_id, o.email, o.qty, o.at from events.report_orders(p_project, p_events) o where o.held and o.event_id is not null
  ), r as materialized (
    select r.id, r.event_id, lower(btrim(coalesce(r.email, ''))) as email, greatest(1, coalesce(r.party_size, 1)) as party, r.status
      from events.registrations r where r.project_id = p_project and r.deleted_at is null and (p_events is null or r.event_id = any (p_events))
  ), owner as materialized (
    select distinct on (o.event_id, o.email) o.event_id, o.email, o.id from o where o.email <> '' order by o.event_id, o.email, o.at, o.id
  ), moves as (
    select a.event_id, coalesce(a.order_id, w.id) as order_id, case when coalesce(a.order_id, w.id) is null then a.registration_id end as registration_id,
           coalesce(a.metadata ->> 'holder', '') as holder, case when a.order_id is null and a.registration_id is null then coalesce(nullif(a.metadata ->> 'holder', ''), a.id::text) end as loose,
           greatest(1, coalesce(a.party_size, 1)) as party, a.checked_in_at, coalesce(nullif(btrim(a.gate), ''), '') as gate, a.method
      from events.checkin_attendance a
      left join r on r.id = a.registration_id
      left join owner w on w.event_id = a.event_id and w.email = r.email and a.order_id is null
     where a.project_id = p_project and a.deleted_at is null and a.status = 'in' and a.session_id is null and (p_events is null or a.event_id = any (p_events))
  ), per_holder as (
    select event_id, order_id, registration_id, loose, holder, max(party) as party, min(checked_in_at) as first_in,
           (array_agg(gate order by checked_in_at))[1] as gate, (array_agg(method order by checked_in_at))[1] as method
      from moves group by event_id, order_id, registration_id, loose, holder
  ), came as materialized (
    select event_id, order_id, registration_id, loose, sum(party)::integer as party, min(first_in) as first_in,
           (array_agg(gate order by first_in))[1] as gate, (array_agg(method order by first_in))[1] as method
      from per_holder group by event_id, order_id, registration_id, loose
  )
  select o.event_id, 'order', o.id, o.email, o.qty, least(o.qty, coalesce(c.party, 0)), c.first_in, c.gate, c.method
    from o left join came c on c.order_id = o.id and c.event_id = o.event_id
  union all
  select r.event_id, 'registration', r.id, r.email, r.party, least(r.party, coalesce(c.party, 0)), c.first_in, c.gate, c.method
    from r left join came c on c.registration_id = r.id and c.event_id = r.event_id
   where r.status in ('Confirmed', 'Checked-in') and not exists (select 1 from owner w where w.event_id = r.event_id and w.email = r.email)
  union all
  select c.event_id, 'extra', coalesce(c.order_id, c.registration_id), '', 0, c.party, c.first_in, c.gate, c.method from came c
   where not exists (select 1 from o where o.id = c.order_id)
     and not exists (select 1 from r where r.id = c.registration_id and r.status in ('Confirmed', 'Checked-in'));
$$;

-- People inside now: whoever's last scan was an entry. The door's own scans decide; a zone scan only counts for someone never scanned at the door.
create or replace function events.report_inside(p_event uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  with moves as (
    select coalesce(a.order_id::text, w.id::text, a.registration_id::text, a.metadata ->> 'holder', a.id::text) || '|' || coalesce(a.metadata ->> 'holder', '') as who,
           lower(coalesce(btrim(a.zone), '')) as zone, a.status, greatest(1, coalesce(a.party_size, 1)) as party, a.checked_in_at, a.created_at
      from events.checkin_attendance a
      left join events.registrations r on r.id = a.registration_id and a.order_id is null
      left join lateral (
        select o.id from events.event_orders o
         where o.event_id = p_event and coalesce(btrim(r.email), '') <> '' and lower(o.buyer_email) = lower(btrim(r.email)) and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)
         order by o.created_at, o.id limit 1) w on true
     where a.event_id = p_event and a.deleted_at is null and a.session_id is null and a.status in ('in', 'out')
  ), latest as (
    select distinct on (who, zone) who, zone, status, party from moves order by who, zone, checked_in_at desc, created_at desc
  ), one as (
    select distinct on (who) who, status, party from latest order by who, (zone = '') desc, (status = 'in') desc, party desc
  )
  select coalesce(sum(party) filter (where status = 'in'), 0)::integer from one;
$$;

-- Sales ------------------------------------------------------------------------
create or replace function events.report_sales(p_project uuid, p_event uuid default null, p_days integer default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_r record;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, p_days, p_to);
  with every as materialized (select * from events.report_orders(p_project, v_ids, v_r.prev_from, v_r.to_day)),
  cur as materialized (select * from every where v_r.from_day is null or day >= v_r.from_day),
  prev as materialized (select * from every where v_r.from_day is not null and day < v_r.from_day),
  money as (
    select currency, sum(total) as gross, sum(refunded) as refunded, sum(total - refunded) as net, sum(tax) as tax,
           sum(case when total > 0 then tax * (1 - least(refunded, total) / total) else 0 end) as tax_kept,
           count(*) as orders, count(*) filter (where total > 0) as paid
      from cur group by currency),
  lines as (
    select l.name, c.currency, sum(l.qty) filter (where c.held) as tickets, sum(l.money) as gross
      from cur c cross join lateral events.report_lines(c.metadata, c.ticket_name, c.ticket_price, c.qty, c.total) l group by l.name, c.currency),
  held as (
    select o.event_id, sum(greatest(1, coalesce(o.quantity, 1))) as tickets from events.event_orders o
     where o.project_id = p_project and (v_ids is null or o.event_id = any (v_ids)) and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)
     group by o.event_id),
  by_event as (
    select c.event_id, c.currency, sum(c.total) as gross, sum(c.refunded) as refunded, sum(c.total - c.refunded) as net,
           count(*) filter (where not c.cancelled) as orders, coalesce(sum(c.qty) filter (where c.held), 0) as tickets
      from cur c group by c.event_id, c.currency)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_r.zone, 'today', v_r.today, 'from', v_r.from_day, 'to', coalesce(v_r.to_day, v_r.today)),
    'money', (select coalesce(jsonb_agg(to_jsonb(m) order by m.orders desc, m.currency), '[]'::jsonb) from money m),
    'orders', (select count(*) from cur where not cancelled),
    'allOrders', (select count(*) from cur),
    'cancelled', (select count(*) from cur where cancelled),
    'refundedOrders', (select count(*) from cur where refunded > 0),
    'tickets', (select coalesce(sum(qty), 0) from cur where held),
    'previous', case when v_r.from_day is null then null else jsonb_build_object(
      'money', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from (select currency, sum(total) as gross, sum(total - refunded) as net from prev group by currency) m),
      'orders', (select count(*) from prev where not cancelled),
      'tickets', (select coalesce(sum(qty), 0) from prev where held)) end,
    'series', (select coalesce(jsonb_agg(to_jsonb(s) order by s.day, s.currency), '[]'::jsonb) from (
      select day, currency, sum(total) as gross, sum(total - refunded) as net, count(*) filter (where not cancelled) as orders, coalesce(sum(qty) filter (where held), 0) as tickets
        from cur group by day, currency) s),
    'ticketTypes', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tickets desc, t.name), '[]'::jsonb) from (
      select name, currency, coalesce(tickets, 0) as tickets, gross from lines order by coalesce(tickets, 0) desc, gross desc limit 100) t),
    'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.gross desc, x.name), '[]'::jsonb) from (
      select e.event_id as id, coalesce(nullif(ev.name, ''), 'Deleted event') as name, coalesce(ev.status, '') as status, ev.event_date as date, ev.deleted_at is not null as deleted,
             e.currency, e.gross, e.refunded, e.net, e.orders, e.tickets, coalesce(ev.capacity, 0) as capacity, coalesce(h.tickets, 0) as held
        from by_event e left join events.events ev on ev.id = e.event_id left join held h on h.event_id = e.event_id
       order by e.gross desc limit 500) x),
    'instalments', (select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from (
      select lower(i.currency) as currency, sum(i.amount) as minor, count(distinct i.order_id) as orders
        from events.order_installments i join cur c on c.id = i.order_id and c.held where i.status not in ('paid', 'cancelled') group by lower(i.currency)) i),
    'test', jsonb_build_object('orders', (select count(*) from cur where is_test and total > 0),
      'money', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from (select currency, sum(total) as gross from cur where is_test and total > 0 group by currency) m))
  ) into v_out;
  return v_out;
end;
$$;

-- Attendance -------------------------------------------------------------------
create or replace function events.report_attendance(p_project uuid, p_event uuid default null, p_days integer default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_r record;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, p_days, p_to);
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, e.status, e.event_date, events.safe_zone(e.timezone) as zone, coalesce(e.capacity, 0) as capacity
      from events.events e
     where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids))
       and (p_event is not null or v_r.from_day is null or (e.event_date >= v_r.from_day and e.event_date <= coalesce(v_r.to_day, v_r.today)))),
  people as materialized (select p.*, ev.zone, ev.name as event_name, ev.event_date from events.report_people(p_project, v_ids) p join ev on ev.id = p.event_id),
  per_event as materialized (
    select ev.id, ev.name, ev.status, ev.event_date as date, ev.capacity,
           coalesce(sum(p.party) filter (where p.kind <> 'extra'), 0) as expected, coalesce(sum(p.arrived) filter (where p.kind <> 'extra'), 0) as came, coalesce(sum(p.arrived) filter (where p.kind = 'extra'), 0) as extra,
           ev.event_date is not null and ev.event_date <= (now() at time zone ev.zone)::date as started,
           ev.event_date is not null and ev.event_date < (now() at time zone ev.zone)::date as over
      from ev left join people p on p.event_id = ev.id group by ev.id, ev.name, ev.status, ev.event_date, ev.capacity, ev.zone),
  curve as (
    select (extract(hour from t.local)::integer * 60 + (extract(minute from t.local)::integer / 15) * 15) as minute, sum(p.arrived) as people
      from people p cross join lateral (select p.first_in at time zone p.zone as local) t where p.first_in is not null and p.arrived > 0 group by 1)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_r.zone, 'today', v_r.today, 'from', v_r.from_day, 'to', coalesce(v_r.to_day, v_r.today)),
    'expected', (select coalesce(sum(expected), 0) from per_event),
    'arrived', (select coalesce(sum(came + extra), 0) from per_event),
    'extra', (select coalesce(sum(extra), 0) from per_event),
    'measured', (select jsonb_build_object('events', count(*), 'expected', coalesce(sum(expected), 0), 'came', coalesce(sum(came), 0)) from per_event where started and came + extra > 0),
    'noShows', (select jsonb_build_object('events', count(*), 'people', coalesce(sum(expected - came), 0)) from per_event where over and came + extra > 0),
    'curve', (select coalesce(jsonb_agg(to_jsonb(c) order by c.minute), '[]'::jsonb) from curve c),
    'gates', (select coalesce(jsonb_agg(to_jsonb(g) order by g.people desc, g.name), '[]'::jsonb) from (
      select coalesce(nullif(gate, ''), 'No gate chosen') as name, sum(arrived) as people from people where arrived > 0 and first_in is not null group by 1 order by 2 desc limit 30) g),
    'methods', (select coalesce(jsonb_agg(to_jsonb(g) order by g.people desc), '[]'::jsonb) from (select coalesce(nullif(method, ''), 'manual') as name, sum(arrived) as people from people where arrived > 0 group by 1) g),
    'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc nulls last, x.name), '[]'::jsonb) from (select * from per_event where expected > 0 or came + extra > 0 order by date desc nulls last limit 500) x)
  ) into v_out;
  return v_out;
end;
$$;

-- All events side by side ----------------------------------------------------------
create or replace function events.report_portfolio(p_project uuid, p_days integer default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project);
  v_r record;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, p_days, p_to);
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, coalesce(e.status, 'Draft') as status, e.event_date as date, coalesce(e.capacity, 0) as capacity, events.safe_zone(e.timezone) as zone, e.metadata
      from events.events e
     where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids))
       and (v_r.from_day is null or (e.event_date >= v_r.from_day and e.event_date <= coalesce(v_r.to_day, v_r.today)))),
  o as materialized (select o.* from events.report_orders(p_project, v_ids) o join ev on ev.id = o.event_id),
  money as (select event_id, currency, sum(total) as gross, sum(refunded) as refunded, sum(total - refunded) as net from o group by event_id, currency),
  sold as (select event_id, sum(qty) filter (where held) as tickets, count(*) filter (where not cancelled) as orders from o group by event_id),
  people as (
    select event_id, sum(party) filter (where kind <> 'extra') as expected, sum(arrived) filter (where kind <> 'extra') as came, sum(arrived) filter (where kind = 'extra') as extra
      from events.report_people(p_project, v_ids) group by event_id),
  buyers as (select distinct event_id, email from o where held and email <> ''),
  back as (
    select b.event_id, count(*) as people, count(*) filter (where exists (
             select 1 from events.event_orders x join events.events xe on xe.id = x.event_id
              where x.project_id = p_project and x.event_id <> b.event_id and lower(btrim(x.buyer_email)) = b.email and not events.order_closed(x.status, x.cancelled_at, x.total, x.refunded_total)
                and xe.event_date < ev.date)) as returning
      from buyers b join ev on ev.id = b.event_id group by b.event_id)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_r.zone, 'today', v_r.today, 'from', v_r.from_day, 'to', coalesce(v_r.to_day, v_r.today)),
    'count', (select count(*) from ev),
    'money', (select coalesce(jsonb_agg(to_jsonb(m) order by m.gross desc), '[]'::jsonb) from (select currency, sum(gross) as gross, sum(refunded) as refunded, sum(net) as net from money group by currency) m),
    'test', (select count(*) from o where is_test and total > 0),
    'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc nulls last, x.name), '[]'::jsonb) from (
      select ev.id, ev.name, ev.status, ev.date, ev.capacity, coalesce(s.tickets, 0) as tickets, coalesce(s.orders, 0) as orders,
             coalesce(p.expected, 0) as expected, coalesce(p.came, 0) as came, coalesce(p.extra, 0) as extra,
             ev.date is not null and ev.date <= (now() at time zone ev.zone)::date as started,
             coalesce(b.people, 0) as buyers, coalesce(b.returning, 0) as returning,
             (select coalesce(jsonb_agg(jsonb_build_object('currency', m.currency, 'gross', m.gross, 'refunded', m.refunded, 'net', m.net) order by m.gross desc), '[]'::jsonb) from money m where m.event_id = ev.id) as money
        from ev left join sold s on s.event_id = ev.id left join people p on p.event_id = ev.id left join back b on b.event_id = ev.id
       order by ev.date desc nulls last limit 500) x)
  ) into v_out;
  return v_out;
end;
$$;

-- The last half hour, minute by minute ----------------------------------------------
create or replace function events.report_live(p_project uuid, p_event uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_from timestamptz := date_trunc('minute', now()) - interval '29 minutes';
  v_out jsonb;
begin
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, coalesce(e.capacity, 0) as capacity,
           (e.event_date <= z.today and coalesce(case when e.metadata ->> 'endDate' ~ '^\d{4}-\d{2}-\d{2}$' then (e.metadata ->> 'endDate')::date end, e.event_date) >= z.today)
             or exists (select 1 from events.checkin_attendance a where a.event_id = e.id and a.deleted_at is null and a.checked_in_at > now() - interval '12 hours') as is_on
      from events.events e cross join lateral (select (now() at time zone events.safe_zone(e.timezone))::date as today) z
     where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids))),
  now_on as materialized (select ev.*, events.report_inside(ev.id) as inside from ev where is_on),
  today as materialized (
    select o.* from events.report_orders(p_project, v_ids, current_date - 2) o where o.day = (now() at time zone o.zone)::date),
  scans as (
    select date_trunc('minute', a.checked_in_at) as minute, sum(greatest(1, coalesce(a.party_size, 1))) as people from events.checkin_attendance a
     where a.project_id = p_project and a.deleted_at is null and a.status = 'in' and a.session_id is null and a.checked_in_at >= v_from and (v_ids is null or a.event_id = any (v_ids)) group by 1),
  buys as (select date_trunc('minute', o.at) as minute, count(*) as orders from today o where o.at >= v_from and not o.cancelled group by 1)
  select jsonb_build_object(
    'at', now(),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'capacity', capacity, 'inside', inside) order by inside desc, name), '[]'::jsonb) from now_on),
    'minutes', (select jsonb_agg(jsonb_build_object('at', m, 'arrivals', coalesce(s.people, 0), 'orders', coalesce(b.orders, 0)) order by m)
                  from generate_series(v_from, date_trunc('minute', now()), interval '1 minute') m left join scans s on s.minute = m left join buys b on b.minute = m),
    'money', (select coalesce(jsonb_agg(to_jsonb(x) order by x.gross desc), '[]'::jsonb) from (select currency, sum(total) as gross, sum(total - refunded) as net from today group by currency) x),
    'orders', (select count(*) from today where not cancelled),
    'tickets', (select coalesce(sum(qty), 0) from today where held),
    'test', (select count(*) from today where is_test and total > 0),
    'ticketTypes', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tickets desc), '[]'::jsonb) from (
      select l.name, sum(l.qty) as tickets from today c cross join lateral events.report_lines(c.metadata, c.ticket_name, c.ticket_price, c.qty, c.total) l where c.held group by l.name order by 2 desc limit 12) t)
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function events.as_number(text) from public, anon, authenticated;
revoke all on function events.order_currency(jsonb, jsonb) from public, anon, authenticated;
revoke all on function events.order_is_test(jsonb) from public, anon, authenticated;
revoke all on function events.report_events(uuid, uuid, text) from public, anon, authenticated;
revoke all on function events.report_range(uuid, uuid[], integer, date) from public, anon, authenticated;
revoke all on function events.report_orders(uuid, uuid[], date, date) from public, anon, authenticated;
revoke all on function events.report_lines(jsonb, text, numeric, integer, numeric) from public, anon, authenticated;
revoke all on function events.report_people(uuid, uuid[]) from public, anon, authenticated;
revoke all on function events.report_inside(uuid) from public, anon, authenticated;
revoke all on function events.report_sales(uuid, uuid, integer, date) from public, anon;
revoke all on function events.report_attendance(uuid, uuid, integer, date) from public, anon;
revoke all on function events.report_portfolio(uuid, integer, date) from public, anon;
revoke all on function events.report_live(uuid, uuid) from public, anon;
grant execute on function events.as_number(text), events.order_currency(jsonb, jsonb), events.order_is_test(jsonb), events.report_events(uuid, uuid, text),
  events.report_range(uuid, uuid[], integer, date), events.report_orders(uuid, uuid[], date, date), events.report_lines(jsonb, text, numeric, integer, numeric),
  events.report_people(uuid, uuid[]), events.report_inside(uuid) to service_role;
grant execute on function events.report_sales(uuid, uuid, integer, date), events.report_attendance(uuid, uuid, integer, date),
  events.report_portfolio(uuid, integer, date), events.report_live(uuid, uuid) to authenticated, service_role;

-- @down
drop function if exists events.report_live(uuid, uuid);
drop function if exists events.report_portfolio(uuid, integer, date);
drop function if exists events.report_attendance(uuid, uuid, integer, date);
drop function if exists events.report_sales(uuid, uuid, integer, date);
drop function if exists events.report_inside(uuid);
drop function if exists events.report_people(uuid, uuid[]);
drop function if exists events.report_lines(jsonb, text, numeric, integer, numeric);
drop function if exists events.report_orders(uuid, uuid[], date, date);
drop function if exists events.report_range(uuid, uuid[], integer, date);
drop function if exists events.report_events(uuid, uuid, text);
drop function if exists events.order_is_test(jsonb);
drop function if exists events.order_currency(jsonb, jsonb);
drop function if exists events.as_number(text);

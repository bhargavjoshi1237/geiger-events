-- First-party visit counting for public event pages: page views, where people came from, and how far they got towards an order.
-- No cookie is set and no IP address is stored. A visitor is a one-way code made with a secret that is replaced every day and then deleted,
-- so the same person can't be followed from one day to the next, and nobody can work back from the code.
-- A click on a tracked link (events.link_visits) and the page it opens are one visit: the visit points at the click, takes its source from the link,
-- and reads the order it brought from events.link_conversions, so nothing is counted twice.
-- @up

create table if not exists events.visit_salts (
  day date primary key,
  salt text not null
);
alter table events.visit_salts enable row level security;
revoke all on events.visit_salts from public, anon, authenticated;
grant all on events.visit_salts to service_role;

create table if not exists events.page_visits (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  visitor text not null,
  views integer not null default 1,
  channel text not null default 'Direct',
  source text not null default 'Direct',
  campaign text not null default '',
  device text not null default '',
  country text not null default '',
  link_visit_id uuid unique references events.link_visits(id) on delete set null,
  checkout_at timestamptz,
  payment_at timestamptz,
  buyer_key text,
  order_id uuid references events.event_orders(id) on update cascade on delete set null,
  registration_id uuid references events.registrations(id) on update cascade on delete set null,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists page_visits_event_idx on events.page_visits (event_id, created_at desc);
create index if not exists page_visits_project_idx on events.page_visits (project_id, created_at desc);
create index if not exists page_visits_visitor_idx on events.page_visits (event_id, visitor, last_seen_at desc);
create index if not exists page_visits_buyer_idx on events.page_visits (event_id, payment_at desc) where buyer_key is not null;
create index if not exists page_visits_order_idx on events.page_visits (order_id) where order_id is not null;
create index if not exists page_visits_registration_idx on events.page_visits (registration_id) where registration_id is not null;
alter table events.page_visits enable row level security;
revoke all on events.page_visits from public, anon, authenticated;
grant all on events.page_visits to service_role;

-- A page view. Opening the page again within half an hour is the same visit, unless a new campaign brought them. Returns the visit's id.
create or replace function events.note_page_visit(
  p_event uuid, p_ip text, p_agent text, p_channel text default 'Direct', p_source text default 'Direct', p_campaign text default '', p_device text default '', p_country text default '', p_via uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_today date := (now() at time zone 'UTC')::date;
  v_salt text;
  v_visitor text;
  v_id uuid;
  v_via uuid;
  v_channel text := left(coalesce(nullif(p_channel, ''), 'Direct'), 40);
  v_source text := left(coalesce(nullif(p_source, ''), 'Direct'), 80);
  v_campaign text := left(coalesce(p_campaign, ''), 120);
begin
  select e.project_id into v_project from events.events e
   where e.id = p_event and e.deleted_at is null and e.project_id is not null and coalesce(e.status, 'Draft') <> 'Draft';
  if v_project is null then return null; end if;
  -- A real click on one of this project's own links; its page may only be opened by that click for a day.
  if p_via is not null then
    select lv.id, coalesce(nullif(l.source, ''), v_source), coalesce(nullif(l.name, ''), v_campaign) into v_via, v_source, v_campaign
      from events.link_visits lv join events.tracked_links l on l.id = lv.link_id
     where lv.id = p_via and l.project_id = v_project and lv.created_at > now() - interval '1 day';
    if v_via is null then
      v_source := left(coalesce(nullif(p_source, ''), 'Direct'), 80);
      v_campaign := left(coalesce(p_campaign, ''), 120);
    else
      if v_channel = 'Direct' then v_channel := 'Tracked link'; end if;
      update events.page_visits v set views = v.views + 1, last_seen_at = now() where v.link_visit_id = v_via and v.event_id = p_event returning v.id into v_id;
      if v_id is not null then return v_id; end if;
      if exists (select 1 from events.page_visits v where v.link_visit_id = v_via) then v_via := null; end if;
    end if;
  end if;
  select s.salt into v_salt from events.visit_salts s where s.day = v_today;
  if v_salt is null then
    insert into events.visit_salts (day, salt) values (v_today, gen_random_uuid()::text || gen_random_uuid()::text) on conflict (day) do nothing;
    delete from events.visit_salts where day < v_today;
    select s.salt into v_salt from events.visit_salts s where s.day = v_today;
  end if;
  v_visitor := left(encode(sha256(convert_to(v_salt || '|' || coalesce(p_ip, '') || '|' || coalesce(p_agent, ''), 'UTF8')), 'hex'), 24);
  update events.page_visits v set views = v.views + 1, last_seen_at = now()
   where v_via is null and v.id = (select x.id from events.page_visits x
                  where x.event_id = p_event and x.visitor = v_visitor and x.last_seen_at > now() - interval '30 minutes'
                    and (v_channel = 'Direct' or (x.source = v_source and x.campaign = v_campaign))
                  order by x.last_seen_at desc limit 1)
  returning v.id into v_id;
  if v_id is not null then return v_id; end if;
  insert into events.page_visits (project_id, event_id, visitor, channel, source, campaign, link_visit_id, device, country)
  values (v_project, p_event, v_visitor, v_channel, v_source, v_campaign, v_via,
          case when p_device in ('phone', 'tablet', 'computer') then p_device else '' end, case when p_country ~ '^[A-Z]{2}$' then p_country else '' end)
  on conflict (link_visit_id) do update set views = events.page_visits.views + 1, last_seen_at = now()
  returning id into v_id;
  return v_id;
end;
$$;

-- How far the visit got: 'checkout' (opened it) or 'payment' (sent the order). The buyer's address is kept only as a one-way code, to tie the order that follows to the visit.
create or replace function events.note_visit_step(p_visit uuid, p_event uuid, p_step text, p_email text default '')
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_step not in ('checkout', 'payment') then return false; end if;
  update events.page_visits v
     set checkout_at = coalesce(v.checkout_at, now()),
         payment_at = case when p_step = 'payment' then coalesce(v.payment_at, now()) else v.payment_at end,
         buyer_key = case when p_step = 'payment' and btrim(coalesce(p_email, '')) <> '' then encode(sha256(convert_to(v.id::text || '|' || lower(btrim(p_email)), 'UTF8')), 'hex') else v.buyer_key end,
         last_seen_at = now()
   where v.id = p_visit and v.event_id = p_event and v.created_at > now() - interval '1 day';
  return found;
end;
$$;

-- The order or registration a visit ended in. A failure here must never block a sale.
create or replace function events.capture_visit_result()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(case when tg_argv[0] = 'order' then to_jsonb(new) ->> 'buyer_email' else to_jsonb(new) ->> 'email' end, '')));
  v_visit uuid;
begin
  begin
    if v_email <> '' and new.event_id is not null then
      select v.id into v_visit from events.page_visits v
       where v.event_id = new.event_id and v.buyer_key is not null and v.payment_at > now() - interval '2 days'
         and (case when tg_argv[0] = 'order' then v.order_id is null else v.registration_id is null end)
         and v.buyer_key = encode(sha256(convert_to(v.id::text || '|' || v_email, 'UTF8')), 'hex')
       order by v.payment_at desc limit 1;
      if v_visit is not null then
        update events.page_visits v
           set order_id = case when tg_argv[0] = 'order' then new.id else v.order_id end,
               registration_id = case when tg_argv[0] = 'order' then v.registration_id else new.id end,
               done_at = coalesce(v.done_at, now())
         where v.id = v_visit;
      end if;
    end if;
  exception when others then
    raise warning '[visits] result capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists visit_result_order on events.event_orders;
create trigger visit_result_order after insert on events.event_orders for each row execute function events.capture_visit_result('order');
drop trigger if exists visit_result_registration on events.registrations;
create trigger visit_result_registration after insert on events.registrations for each row execute function events.capture_visit_result('registration');

-- Visits are kept for two years; the code that ties a buyer to one is dropped after three days.
create or replace function events.trim_page_visits(p_limit integer default 5000)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_gone integer;
begin
  delete from events.visit_salts where day < (now() at time zone 'UTC')::date;
  update events.page_visits set buyer_key = null where buyer_key is not null and payment_at < now() - interval '3 days';
  delete from events.page_visits where id in (select id from events.page_visits where created_at < now() - interval '2 years' limit greatest(1, least(p_limit, 50000)));
  get diagnostics v_gone = row_count;
  return v_gone;
end;
$$;

-- Page views, visitors, sources and the way to an order, in one read for Traffic and Conversion Funnels.
create or replace function events.report_visits(p_project uuid, p_event uuid default null, p_days integer default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_r record;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, p_days, p_to);
  with zones as materialized (select e.id, events.safe_zone(e.timezone) as zone from events.events e where e.project_id = p_project and (v_ids is null or e.id = any (v_ids))),
  every as materialized (
    select v.id, v.event_id, v.visitor, v.views, v.channel, v.source, v.campaign, v.device, v.country, v.checkout_at,
           coalesce(v.payment_at, c.created_at) as payment_at, coalesce(v.done_at, c.created_at) as done_at,
           coalesce(v.order_id, case when c.kind = 'order' then c.ref_id end) as order_id, (v.created_at at time zone z.zone)::date as day
      from events.page_visits v join zones z on z.id = v.event_id
      left join lateral (select x.kind, x.ref_id, x.created_at from events.link_conversions x where v.link_visit_id is not null and x.visit_id = v.link_visit_id order by (x.kind = 'order') desc, x.created_at limit 1) c on true
     where v.project_id = p_project and (v_r.prev_from is null or v.created_at >= v_r.prev_from::timestamp - interval '1 day')),
  cur as materialized (select * from every where (v_r.from_day is null or day >= v_r.from_day) and (v_r.to_day is null or day <= v_r.to_day)),
  prev as (select * from every where v_r.from_day is not null and day < v_r.from_day and day >= v_r.prev_from),
  -- A group booking is one payment with an order for each guest, so the visit brought all of them.
  ord as materialized (select o.*, coalesce(o.metadata #>> '{group,id}', o.id::text) as payment from events.report_orders(p_project, v_ids) o),
  bought as materialized (
    select c.id, c.source, c.channel, o.currency, sum(o.total) as gross, sum(o.total - o.refunded) as net
      from cur c join ord first on first.id = c.order_id join ord o on o.payment = first.payment and o.event_id = first.event_id
     group by c.id, c.source, c.channel, o.currency),
  by_source as (
    select channel, source, count(*) as visits, count(distinct visitor || day::text) as visitors, sum(views) as views,
           count(coalesce(checkout_at, payment_at)) as checkout, count(payment_at) as payment, count(done_at) as done
      from cur group by channel, source order by count(*) desc limit 200)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_r.zone, 'today', v_r.today, 'from', v_r.from_day, 'to', coalesce(v_r.to_day, v_r.today)),
    'since', (select min(v.created_at) from events.page_visits v where v.project_id = p_project and (v_ids is null or v.event_id = any (v_ids))),
    'views', (select coalesce(sum(views), 0) from cur),
    'visits', (select count(*) from cur),
    'visitors', (select count(distinct visitor || day::text) from cur),
    'steps', (select jsonb_build_object('visit', count(*), 'checkout', count(coalesce(checkout_at, payment_at)), 'payment', count(payment_at), 'done', count(done_at)) from cur),
    'previous', case when v_r.from_day is null then null else (select jsonb_build_object('views', coalesce(sum(views), 0), 'visits', count(*), 'visitors', count(distinct visitor || day::text), 'done', count(done_at)) from prev) end,
    'money', (select coalesce(jsonb_agg(to_jsonb(m) order by m.gross desc), '[]'::jsonb) from (select currency, sum(gross) as gross, sum(net) as net, count(distinct id) as orders from bought group by currency) m),
    'sources', (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('money', (
        select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'net', b.net)), '[]'::jsonb) from (select currency, sum(net) as net from bought where source = s.source and channel = s.channel group by currency) b)) order by s.visits desc, s.source), '[]'::jsonb) from by_source s),
    'campaigns', (select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb) from (
      select campaign as name, source, count(*) as visits, count(done_at) as done from cur where campaign <> '' group by campaign, source order by count(*) desc limit 50) s),
    'channels', (select coalesce(jsonb_agg(to_jsonb(s) order by s.day, s.channel), '[]'::jsonb) from (select day, channel, count(*) as visits from cur group by day, channel) s),
    'devices', (select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb) from (select coalesce(nullif(device, ''), 'unknown') as name, count(*) as visits, count(done_at) as done from cur group by 1) s),
    'countries', (select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb) from (select country as code, count(*) as visits from cur where country <> '' group by 1 order by 2 desc limit 50) s),
    'events', (select coalesce(jsonb_agg(to_jsonb(s) order by s.visits desc), '[]'::jsonb) from (
      select c.event_id as id, coalesce(nullif(e.name, ''), 'Untitled event') as name, count(*) as visits, sum(c.views) as views, count(coalesce(c.checkout_at, c.payment_at)) as checkout, count(c.payment_at) as payment, count(c.done_at) as done
        from cur c join events.events e on e.id = c.event_id group by c.event_id, e.name order by count(*) desc limit 200) s)
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function events.note_page_visit(uuid, text, text, text, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function events.note_visit_step(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function events.capture_visit_result() from public, anon, authenticated;
revoke all on function events.trim_page_visits(integer) from public, anon, authenticated;
revoke all on function events.report_visits(uuid, uuid, integer, date) from public, anon;
grant execute on function events.note_page_visit(uuid, text, text, text, text, text, text, text, uuid), events.note_visit_step(uuid, uuid, text, text), events.trim_page_visits(integer) to service_role;
grant execute on function events.report_visits(uuid, uuid, integer, date) to authenticated, service_role;

-- @down
drop trigger if exists visit_result_registration on events.registrations;
drop trigger if exists visit_result_order on events.event_orders;
drop function if exists events.report_visits(uuid, uuid, integer, date);
drop function if exists events.trim_page_visits(integer);
drop function if exists events.capture_visit_result();
drop function if exists events.note_visit_step(uuid, uuid, text, text);
drop function if exists events.note_page_visit(uuid, text, text, text, text, text, text, text, uuid);
drop table if exists events.page_visits;
drop table if exists events.visit_salts;

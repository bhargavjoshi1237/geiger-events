-- Tracked links with the orders they brought in, and the figures of a project's own Meta Ads and Google Ads accounts.
-- @up

-- 1. Tracked links --------------------------------------------------------------
create table if not exists events.tracked_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  ad_campaign_id uuid references events.advertising_records(id) on delete set null,
  code text not null unique default replace(substr(gen_random_uuid()::text, 1, 13), '-', ''),
  name text not null default '' check (length(name) <= 120),
  source text not null default '' check (length(source) <= 60),
  medium text not null default '' check (length(medium) <= 60),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists tracked_links_project_idx on events.tracked_links (project_id, created_at desc) where deleted_at is null;
alter table events.tracked_links enable row level security;
drop policy if exists tracked_links_member_all on events.tracked_links;
create policy tracked_links_member_all on events.tracked_links for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id)
    and exists (select 1 from events.events e where e.id = event_id and e.project_id = tracked_links.project_id)
    and (ad_campaign_id is null or exists (select 1 from events.advertising_records a where a.id = ad_campaign_id and a.project_id = tracked_links.project_id)));
revoke all on events.tracked_links from public, anon, authenticated;
grant select on events.tracked_links to authenticated;
grant insert (id, project_id, event_id, ad_campaign_id, name, source, medium) on events.tracked_links to authenticated;
grant update (name, source, medium, ad_campaign_id, deleted_at) on events.tracked_links to authenticated;
grant all on events.tracked_links to service_role;

-- One row per click. The id travels in the page address (?via=), so no cookie is needed and nothing about the person is kept.
create table if not exists events.link_visits (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references events.tracked_links(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists link_visits_link_idx on events.link_visits (link_id, created_at);

-- Someone from that click began to order or register with this address. Matched to the order when it exists, then cleared away.
create table if not exists events.link_intents (
  visit_id uuid not null references events.link_visits(id) on delete cascade,
  event_id uuid not null,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (visit_id, event_id, email)
);
create index if not exists link_intents_match_idx on events.link_intents (event_id, email, created_at desc);

create table if not exists events.link_conversions (
  kind text not null check (kind in ('order', 'registration')),
  ref_id uuid not null,
  link_id uuid not null references events.tracked_links(id) on delete cascade,
  visit_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, ref_id)
);
create index if not exists link_conversions_link_idx on events.link_conversions (link_id, created_at);

alter table events.link_visits enable row level security;
alter table events.link_intents enable row level security;
alter table events.link_conversions enable row level security;
revoke all on events.link_visits, events.link_intents, events.link_conversions from public, anon, authenticated;
grant all on events.link_visits, events.link_intents, events.link_conversions to service_role;

create or replace function events.note_link_intent(p_visit uuid, p_event uuid, p_email text)
returns void
language sql security definer set search_path = ''
as $$
  insert into events.link_intents (visit_id, event_id, email)
  select v.id, p_event, lower(trim(p_email)) from events.link_visits v
    join events.tracked_links l on l.id = v.link_id
    join events.events mine on mine.id = l.event_id join events.events e on e.id = p_event and e.project_id = mine.project_id
   where v.id = p_visit and v.created_at > now() - interval '7 days' and trim(coalesce(p_email, '')) <> ''
  on conflict (visit_id, event_id, email) do update set created_at = now();
$$;

-- A failure here must never block a sale or a registration.
create or replace function events.capture_link_conversion()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(case when tg_argv[0] = 'order' then to_jsonb(new) ->> 'buyer_email' else to_jsonb(new) ->> 'email' end, '')));
begin
  begin
    if v_email <> '' then
      insert into events.link_conversions (kind, ref_id, link_id, visit_id)
      select tg_argv[0], new.id, v.link_id, v.id from events.link_intents i join events.link_visits v on v.id = i.visit_id
       where i.event_id = new.event_id and i.email = v_email and i.created_at > now() - interval '7 days'
       order by i.created_at desc limit 1
      on conflict do nothing;
    end if;
  exception when others then
    raise warning '[links] conversion capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists link_conversion_order on events.event_orders;
create trigger link_conversion_order after insert on events.event_orders for each row execute function events.capture_link_conversion('order');
drop trigger if exists link_conversion_registration on events.registrations;
create trigger link_conversion_registration after insert on events.registrations for each row execute function events.capture_link_conversion('registration');

-- Clicks, orders that still stand, their value after refunds, and sign-ups without an order. One row per link and currency.
create or replace function events.link_stats(p_project uuid, p_from timestamptz default null)
returns table (link_id uuid, clicks bigint, orders bigint, registrations bigint, revenue numeric, currency text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not events.can_access_project(p_project) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query
  select l.id,
         (select count(*) from events.link_visits v where v.link_id = l.id and (p_from is null or v.created_at >= p_from)),
         (select count(*) from events.link_conversions c join events.event_orders o on o.id = c.ref_id
           where c.link_id = l.id and c.kind = 'order' and (p_from is null or c.created_at >= p_from) and o.cancelled_at is null and coalesce(o.status, 'confirmed') in ('confirmed', 'paid')),
         (select count(*) from events.link_conversions c join events.registrations r on r.id = c.ref_id
           where c.link_id = l.id and c.kind = 'registration' and (p_from is null or c.created_at >= p_from) and r.deleted_at is null and coalesce(r.status, '') not in ('Cancelled', 'Declined')
             and not exists (select 1 from events.link_conversions x where x.visit_id = c.visit_id and x.kind = 'order')),
         coalesce((select sum(greatest(coalesce(o.total, 0) - coalesce(o.refunded_total, 0), 0)) from events.link_conversions c join events.event_orders o on o.id = c.ref_id
           where c.link_id = l.id and c.kind = 'order' and (p_from is null or c.created_at >= p_from) and o.cancelled_at is null and coalesce(o.status, 'confirmed') in ('confirmed', 'paid')), 0)::numeric,
         upper(coalesce(nullif(e.metadata -> 'payments' ->> 'currency', ''), 'USD'))
    from events.tracked_links l join events.events e on e.id = l.event_id
   where l.project_id = p_project and l.deleted_at is null;
end;
$$;

-- 2. The customer's own ad accounts ----------------------------------------------
create table if not exists events.ad_campaigns (
  project_id uuid not null references public.projects(id) on delete cascade,
  platform text not null check (platform in ('meta_ads', 'google_ads')),
  external_id text not null,
  name text not null default '',
  status text not null default 'other' check (status in ('active', 'paused', 'ended', 'other')),
  note text not null default '',
  objective text not null default '',
  synced_at timestamptz not null default now(),
  primary key (project_id, platform, external_id)
);
create table if not exists events.ad_daily (
  project_id uuid not null references public.projects(id) on delete cascade,
  platform text not null check (platform in ('meta_ads', 'google_ads')),
  external_id text not null,
  day date not null,
  spend numeric(14, 2) not null default 0,
  impressions bigint not null default 0,
  clicks bigint not null default 0,
  conversions numeric(14, 2) not null default 0,
  primary key (project_id, platform, external_id, day)
);
alter table events.ad_campaigns enable row level security;
alter table events.ad_daily enable row level security;
drop policy if exists ad_campaigns_member_read on events.ad_campaigns;
create policy ad_campaigns_member_read on events.ad_campaigns for select to authenticated using (events.can_access_project(project_id));
drop policy if exists ad_daily_member_read on events.ad_daily;
create policy ad_daily_member_read on events.ad_daily for select to authenticated using (events.can_access_project(project_id));
revoke all on events.ad_campaigns, events.ad_daily from public, anon, authenticated;
grant select on events.ad_campaigns, events.ad_daily to authenticated;
grant all on events.ad_campaigns, events.ad_daily to service_role;

create or replace function events.ad_totals(p_project uuid, p_from date default null)
returns table (platform text, external_id text, spend numeric, impressions bigint, clicks bigint, conversions numeric)
language sql stable security invoker set search_path = ''
as $$
  select d.platform, d.external_id, sum(d.spend), sum(d.impressions)::bigint, sum(d.clicks)::bigint, sum(d.conversions)
    from events.ad_daily d where d.project_id = p_project and (p_from is null or d.day >= p_from) group by d.platform, d.external_id;
$$;

create or replace function events.trim_links(p_days integer default 400)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from events.link_intents where created_at < now() - interval '8 days';
  -- A click that led to an order is kept with it.
  delete from events.link_visits v where v.created_at < now() - make_interval(days => greatest(30, p_days)) and not exists (select 1 from events.link_conversions c where c.visit_id = v.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function events.note_link_intent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function events.capture_link_conversion() from public, anon, authenticated;
revoke all on function events.trim_links(integer) from public, anon, authenticated;
revoke all on function events.link_stats(uuid, timestamptz) from public, anon;
revoke all on function events.ad_totals(uuid, date) from public, anon;
grant execute on function events.note_link_intent(uuid, uuid, text), events.trim_links(integer) to service_role;
grant execute on function events.link_stats(uuid, timestamptz), events.ad_totals(uuid, date) to authenticated, service_role;

-- @down
drop function if exists events.trim_links(integer);
drop function if exists events.ad_totals(uuid, date);
drop table if exists events.ad_daily;
drop table if exists events.ad_campaigns;
drop function if exists events.link_stats(uuid, timestamptz);
drop trigger if exists link_conversion_registration on events.registrations;
drop trigger if exists link_conversion_order on events.event_orders;
drop function if exists events.capture_link_conversion();
drop function if exists events.note_link_intent(uuid, uuid, text);
drop table if exists events.link_conversions;
drop table if exists events.link_intents;
drop table if exists events.link_visits;
drop table if exists events.tracked_links;

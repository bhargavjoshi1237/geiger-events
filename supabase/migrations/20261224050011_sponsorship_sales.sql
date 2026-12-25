-- @up
-- Buying a sponsorship online: a spot held while a company pays, the payment behind it, and a paid sponsor that saving the spots can't remove.
-- Needs events.sees_event and events.event_team_allows (20261224040001). Every function here locks the event's row first, as save_event_sponsorship does.
create table if not exists events.sponsorship_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  spot_id text not null,
  spot_name text not null default '',
  -- In the currency's smallest unit, read from the spot when the company pressed Buy.
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  company text not null default '' check (length(company) <= 300),
  contact_name text not null default '' check (length(contact_name) <= 300),
  email text not null default '' check (email = lower(btrim(email)) and length(email) <= 254),
  website text not null default '' check (length(website) <= 500),
  -- "returned" is a payment that found no room and went back; it never becomes a sponsor.
  status text not null default 'held' check (status in ('held', 'paid', 'refunded', 'returned')),
  held_until timestamptz not null default now() + interval '35 minutes',
  stripe_session_id text unique,
  stripe_payment_intent_id text unique,
  stripe_account text,
  channel text check (channel in ('connected', 'demo', 'platform')),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  sponsor_id uuid references events.conference_records(id) on delete set null,
  fill_id text,
  paid_at timestamptz,
  refunded_at timestamptz,
  -- When the company was emailed about the outcome.
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sponsorship_orders_event_idx on events.sponsorship_orders (event_id, spot_id, status);
create index if not exists sponsorship_orders_project_idx on events.sponsorship_orders (project_id, created_at desc);
create index if not exists sponsorship_orders_sponsor_idx on events.sponsorship_orders (sponsor_id) where sponsor_id is not null;
drop trigger if exists sponsorship_orders_touch on events.sponsorship_orders;
create trigger sponsorship_orders_touch before update on events.sponsorship_orders for each row execute function events.touch_updated_at();
alter table events.sponsorship_orders enable row level security;
drop policy if exists sponsorship_orders_member_read on events.sponsorship_orders;
create policy sponsorship_orders_member_read on events.sponsorship_orders for select to authenticated
  using (events.can_access_project(project_id) and events.sees_event(project_id, event_id));
drop policy if exists sponsorship_orders_event_team_read on events.sponsorship_orders;
create policy sponsorship_orders_event_team_read on events.sponsorship_orders for select to authenticated using (events.event_team_allows(event_id, 'events.orders.view'));
revoke all on events.sponsorship_orders from public, anon, authenticated;
grant select on events.sponsorship_orders to authenticated;
grant all on events.sponsorship_orders to service_role;

-- 1. Money -----------------------------------------------------------------------------------
-- The same currencies as @geiger/pay (core/money.js), so the held amount and the Stripe amount can't differ.
create or replace function events.currency_exponent(p_currency text)
returns integer
language sql immutable set search_path = ''
as $$
  select case when p_currency in ('bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf') then 0
    when p_currency in ('bhd', 'jod', 'kwd', 'omr', 'tnd') then 3 else 2 end;
$$;

create or replace function events.minor_units(p_amount numeric, p_currency text)
returns bigint
language sql immutable set search_path = ''
as $$
  select case events.currency_exponent(p_currency) when 0 then round(p_amount) when 3 then round(p_amount * 100) * 10 else round(p_amount * 100) end::bigint;
$$;

-- What an event sells in: its own currency, else the project's, else US dollars. The sponsor page shows the same one.
create or replace function events.sale_currency(p_event events.events)
returns text
language sql stable set search_path = ''
as $$
  select case when x.code ~ '^[a-z]{3}$' then x.code else 'usd' end from (
    select lower(btrim(coalesce(nullif(p_event.metadata #>> '{payments,currency}', ''),
      (select s.config->>'base' from events.ticketing_settings s where s.project_id = p_event.project_id and s.module = 'currency' limit 1), 'usd'))) as code) x;
$$;

-- 2. Spots and their sponsors -------------------------------------------------------------------
-- How many more sponsors fit in a spot; below zero when it holds too many.
create or replace function events.sponsor_spot_left(p_spot jsonb)
returns integer
language sql immutable set search_path = ''
as $$
  select case when coalesce(p_spot->>'quantity', '') ~ '^[0-9]{1,6}(\.[0-9]+)?$' then greatest(1, round((p_spot->>'quantity')::numeric))::integer else 1 end
    - case when jsonb_typeof(p_spot->'fills') = 'array' then jsonb_array_length(p_spot->'fills') else 0 end;
$$;

-- Puts every paid sponsor in its spot and leaves refunded ones out, whatever the given spots say. The orders decide who paid, for which spot and how much;
-- the team's own status, note and picture for a paid sponsor are kept.
create or replace function events.with_paid_sponsors(p_event uuid, p_spots jsonb, p_saved jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(s.value || jsonb_build_object('fills', coalesce((
      select jsonb_agg(u.fill order by u.place, u.paid_at) from (
        select f.value - 'orderId' as fill, f.ordinality as place, null::timestamptz as paid_at
          from jsonb_array_elements(case when jsonb_typeof(s.value->'fills') = 'array' then s.value->'fills' else '[]'::jsonb end) with ordinality f
         where not exists (select 1 from events.sponsorship_orders q where q.event_id = p_event and q.fill_id = f.value->>'id')
        union all
        select jsonb_build_object('status', 'confirmed', 'note', '', 'enquiryId', null, 'sponsor', jsonb_build_object('name', q.company, 'logoUrl', '', 'website', q.website, 'description', ''))
               || coalesce(k.value, '{}'::jsonb)
               || coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(i.value) e where e.key in ('status', 'note', 'sponsor')), '{}'::jsonb)
               || jsonb_build_object('id', q.fill_id, 'orderId', q.id, 'sponsorId', q.sponsor_id,
                    'amount', trim_scale((q.amount_minor - q.refunded_minor) / power(10::numeric, events.currency_exponent(q.currency)))),
               coalesce(i.ordinality, 1000000), q.paid_at
          from events.sponsorship_orders q
          left join lateral (select f.value, f.ordinality from jsonb_array_elements(case when jsonb_typeof(s.value->'fills') = 'array' then s.value->'fills' else '[]'::jsonb end) with ordinality f
                              where f.value->>'id' = q.fill_id order by f.ordinality limit 1) i on true
          left join lateral (select f.value from jsonb_array_elements(p_saved) x
                              cross join lateral jsonb_array_elements(case when jsonb_typeof(x.value->'fills') = 'array' then x.value->'fills' else '[]'::jsonb end) f
                              where f.value->>'id' = q.fill_id limit 1) k on true
         where q.event_id = p_event and q.status = 'paid' and q.spot_id = s.value->>'id') u), '[]'::jsonb)) order by s.ordinality), '[]'::jsonb)
    from jsonb_array_elements(p_spots) with ordinality s;
$$;

-- As in 20260930150932, plus: a tab opened before a sale can't remove the sponsor who paid since, and a spot with a paid sponsor can't be deleted.
create or replace function events.save_event_sponsorship(p_event_id uuid, p_spots jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_saved jsonb;
  v_spots jsonb;
begin
  select project_id into v_project from events.events
    where id = p_event_id and deleted_at is null for update;
  if v_project is null or auth.uid() is null or not events.can_access_project(v_project) then
    raise exception 'Sponsorship access denied' using errcode = '42501';
  end if;
  if p_spots is null or jsonb_typeof(p_spots) <> 'array' then
    raise exception 'Spots must be an array' using errcode = '22023';
  end if;
  if exists (select 1 from events.sponsorship_orders q where q.event_id = p_event_id and q.status = 'paid'
      and not exists (select 1 from jsonb_array_elements(p_spots) s where s.value->>'id' = q.spot_id)) then
    raise exception 'SPOT_PAID' using errcode = '23514';
  end if;
  select x.spots into v_saved from events.event_sponsorship x where x.event_id = p_event_id;
  v_spots := events.with_paid_sponsors(p_event_id, p_spots, coalesce(v_saved, '[]'::jsonb));
  -- Someone paid for the last place while the team was filling it by hand: the team has to see that before it saves.
  if exists (select 1 from events.sponsorship_orders q
      join lateral (select s.value from jsonb_array_elements(v_spots) s where s.value->>'id' = q.spot_id limit 1) n on true
      where q.event_id = p_event_id and q.status = 'paid' and events.sponsor_spot_left(n.value) < 0
        and not exists (select 1 from jsonb_array_elements(p_spots) s
          cross join lateral jsonb_array_elements(case when jsonb_typeof(s.value->'fills') = 'array' then s.value->'fills' else '[]'::jsonb end) f
          where f.value->>'id' = q.fill_id)) then
    raise exception 'SPOT_TAKEN' using errcode = '23514';
  end if;
  insert into events.event_sponsorship (event_id, spots) values (p_event_id, v_spots)
    on conflict (event_id) do update set spots = excluded.spots;
  update events.events set metadata = metadata where id = p_event_id;
  return true;
end;
$$;

-- 3. Hold, book, refund -----------------------------------------------------------------------------
-- Keeps a spot for a company while it pays. { id, name, amount, currency }, or { error }: closed, price, taken (sold) or busy (someone else is paying).
create or replace function events.hold_sponsorship(p_event uuid, p_spot text, p_buyer jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_event events.events;
  v_spot jsonb;
  v_currency text;
  v_amount bigint;
  v_left integer;
  v_held integer;
  v_id uuid;
begin
  if btrim(coalesce(p_buyer->>'company', '')) = '' or btrim(coalesce(p_buyer->>'email', '')) = '' then return jsonb_build_object('error', 'buyer'); end if;
  select * into v_event from events.events e where e.id = p_event and e.deleted_at is null for update;
  if not found or coalesce(v_event.status, 'Draft') in ('Draft', 'Ended', 'Cancelled')
     or v_event.metadata #>> '{sponsorshipPage,enabled}' is distinct from 'true' or v_event.metadata #>> '{sponsorshipPage,sellOnline}' is distinct from 'true' then
    return jsonb_build_object('error', 'closed');
  end if;
  select s.value into v_spot from events.event_sponsorship x cross join lateral jsonb_array_elements(x.spots) s where x.event_id = p_event and s.value->>'id' = p_spot limit 1;
  if v_spot is null or v_spot->>'open' = 'false' then return jsonb_build_object('error', 'closed'); end if;

  v_currency := events.sale_currency(v_event);
  if coalesce(v_spot->>'price', '') ~ '^[0-9]{1,12}(\.[0-9]+)?$' then v_amount := events.minor_units((v_spot->>'price')::numeric, v_currency); end if;
  -- "Show prices" off means the page says "on request", so there is no price to buy at.
  if coalesce(v_amount, 0) <= 0 or coalesce(v_event.metadata #>> '{sponsorshipPage,showPrices}', 'true') = 'false' then return jsonb_build_object('error', 'price'); end if;

  -- The same buyer starting again gives up the hold they had. Only their own browser knows its id.
  update events.sponsorship_orders q set held_until = now()
   where q.id::text = lower(p_buyer->>'replaces') and q.event_id = p_event and q.status = 'held' and q.held_until > now();

  v_left := events.sponsor_spot_left(v_spot);
  if v_left <= 0 then return jsonb_build_object('error', 'taken'); end if;
  select count(*) into v_held from events.sponsorship_orders q where q.event_id = p_event and q.spot_id = p_spot and q.status = 'held' and q.held_until > clock_timestamp();
  if v_left - v_held <= 0 then return jsonb_build_object('error', 'busy'); end if;

  insert into events.sponsorship_orders (project_id, event_id, spot_id, spot_name, amount_minor, currency, company, contact_name, email, website)
  values (v_event.project_id, p_event, p_spot, left(coalesce(v_spot->>'name', ''), 300), v_amount, v_currency, left(btrim(p_buyer->>'company'), 300),
    left(btrim(coalesce(p_buyer->>'contactName', '')), 300), lower(btrim(p_buyer->>'email')), left(btrim(coalesce(p_buyer->>'website', '')), 500))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'name', coalesce(v_spot->>'name', ''), 'amount', v_amount, 'currency', v_currency);
end;
$$;

-- Turns a payment into a sponsor, once. "booked"; "already" when this payment has been booked; "full" when it has to go back;
-- "other" when the order was settled with a different payment; "missing" when there is no such order.
create or replace function events.book_sponsorship(p_order uuid, p_session text, p_intent text, p_account text, p_channel text, p_amount_minor bigint, p_currency text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  o events.sponsorship_orders;
  v_event uuid;
  v_live boolean;
  v_spots jsonb;
  v_spot jsonb;
  v_held integer := 0;
  v_sponsor uuid;
begin
  if coalesce(p_intent, '') = '' then raise exception 'A sponsorship needs its payment' using errcode = '22023'; end if;
  select q.event_id into v_event from events.sponsorship_orders q where q.id = p_order;
  if not found then return 'missing'; end if;
  select e.deleted_at is null into v_live from events.events e where e.id = v_event for update;
  select * into o from events.sponsorship_orders q where q.id = p_order for update;
  if o.stripe_payment_intent_id is not null then
    return case when o.stripe_payment_intent_id <> p_intent then 'other' when o.status = 'returned' then 'full' else 'already' end;
  end if;

  select x.spots into v_spots from events.event_sponsorship x where x.event_id = v_event;
  select s.value into v_spot from jsonb_array_elements(coalesce(v_spots, '[]'::jsonb)) s where s.value->>'id' = o.spot_id limit 1;
  -- While its own hold lasts, a payment only competes with sponsors already in the spot. After that, whoever holds the place now goes first.
  if o.held_until <= clock_timestamp() then
    select count(*) into v_held from events.sponsorship_orders q
     where q.event_id = v_event and q.spot_id = o.spot_id and q.id <> o.id and q.status = 'held' and q.held_until > clock_timestamp();
  end if;
  if not coalesce(v_live, false) or v_spot is null or p_amount_minor is distinct from o.amount_minor or lower(p_currency) is distinct from o.currency
     or events.sponsor_spot_left(v_spot) - v_held <= 0 then
    update events.sponsorship_orders q set status = 'returned', stripe_session_id = p_session, stripe_payment_intent_id = p_intent, stripe_account = p_account, channel = p_channel where q.id = o.id;
    return 'full';
  end if;

  insert into events.conference_records (project_id, module, name, status, config)
  values (o.project_id, 'sponsor', o.company, 'Active', jsonb_build_object(
    'amount', trim_scale(o.amount_minor / power(10::numeric, events.currency_exponent(o.currency))),
    'contactName', o.contact_name, 'contactEmail', o.email, 'website', o.website, 'description', '', 'benefits', '[]'::jsonb))
  returning id into v_sponsor;
  -- The fill's id is public, so it never shows the order's own.
  update events.sponsorship_orders q set status = 'paid', paid_at = now(), sponsor_id = v_sponsor, fill_id = 'fill-' || gen_random_uuid(),
    stripe_session_id = p_session, stripe_payment_intent_id = p_intent, stripe_account = p_account, channel = p_channel where q.id = o.id;
  update events.event_sponsorship x set spots = events.with_paid_sponsors(v_event, x.spots, x.spots) where x.event_id = v_event;
  update events.events e set metadata = e.metadata where e.id = v_event;
  return 'booked';
end;
$$;

-- Records what Stripe has sent back so far. p_refunded_minor is the running total, so the same message twice changes nothing.
-- "freed" when all of it went back and the spot is open again, "part", "unchanged", or null when the payment isn't a sponsorship.
create or replace function events.refund_sponsorship(p_intent text, p_refunded_minor bigint)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  o events.sponsorship_orders;
  v_order uuid;
  v_event uuid;
  v_all boolean;
begin
  select q.id, q.event_id into v_order, v_event from events.sponsorship_orders q where q.stripe_payment_intent_id = p_intent;
  if not found then return null; end if;
  perform 1 from events.events e where e.id = v_event for update;
  select * into o from events.sponsorship_orders q where q.id = v_order for update;
  if o.status <> 'paid' or coalesce(p_refunded_minor, 0) <= o.refunded_minor then return 'unchanged'; end if;
  v_all := p_refunded_minor >= o.amount_minor;
  update events.sponsorship_orders q set refunded_minor = least(p_refunded_minor, o.amount_minor), refunded_at = now(), status = case when v_all then 'refunded' else 'paid' end where q.id = o.id;
  update events.event_sponsorship x set spots = events.with_paid_sponsors(v_event, x.spots, x.spots) where x.event_id = v_event;
  update events.events e set metadata = e.metadata where e.id = v_event;
  -- The sponsor's record stays in the team's list; its amount follows the money unless someone typed another one.
  update events.conference_records c set config = c.config || jsonb_build_object('amount', trim_scale((o.amount_minor - least(p_refunded_minor, o.amount_minor)) / power(10::numeric, events.currency_exponent(o.currency))))
   where c.id = o.sponsor_id and c.config->'amount' = to_jsonb((o.amount_minor - o.refunded_minor) / power(10::numeric, events.currency_exponent(o.currency)));
  return case when v_all then 'freed' else 'part' end;
end;
$$;

revoke all on function events.currency_exponent(text), events.minor_units(numeric, text), events.sale_currency(events.events), events.sponsor_spot_left(jsonb), events.with_paid_sponsors(uuid, jsonb, jsonb),
  events.save_event_sponsorship(uuid, jsonb), events.hold_sponsorship(uuid, text, jsonb), events.book_sponsorship(uuid, text, text, text, text, bigint, text), events.refund_sponsorship(text, bigint) from public, anon, authenticated;
grant execute on function events.save_event_sponsorship(uuid, jsonb) to authenticated;
grant execute on function events.hold_sponsorship(uuid, text, jsonb), events.book_sponsorship(uuid, text, text, text, text, bigint, text), events.refund_sponsorship(text, bigint) to service_role;

notify pgrst, 'reload schema';

-- @down
create or replace function events.save_event_sponsorship(p_event_id uuid, p_spots jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
begin
  select project_id into v_project from events.events
    where id = p_event_id and deleted_at is null for update;
  if v_project is null or auth.uid() is null or not events.can_access_project(v_project) then
    raise exception 'Sponsorship access denied' using errcode = '42501';
  end if;
  if p_spots is null or jsonb_typeof(p_spots) <> 'array' then
    raise exception 'Spots must be an array' using errcode = '22023';
  end if;
  insert into events.event_sponsorship (event_id, spots) values (p_event_id, p_spots)
    on conflict (event_id) do update set spots = excluded.spots;
  update events.events set metadata = metadata where id = p_event_id;
  return true;
end;
$$;
drop function if exists events.refund_sponsorship(text, bigint);
drop function if exists events.book_sponsorship(uuid, text, text, text, text, bigint, text);
drop function if exists events.hold_sponsorship(uuid, text, jsonb);
drop function if exists events.with_paid_sponsors(uuid, jsonb, jsonb);
drop function if exists events.sponsor_spot_left(jsonb);
drop function if exists events.sale_currency(events.events);
drop function if exists events.minor_units(numeric, text);
drop function if exists events.currency_exponent(text);
drop table if exists events.sponsorship_orders;
notify pgrst, 'reload schema';

-- @up
-- Selling or renting one live room, webinar, broadcast or recording on its own. One row per purchase; the server writes them, the project's team reads them.
-- Needs events.take_room_place (20270101213000), events.holds_place_at (20270101211800) and events.person_sources (20270101214800).
create table if not exists events.room_purchases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid references events.events(id) on delete set null,
  record_id uuid references events.conference_records(id) on delete set null,
  -- What was sold, kept for the accounts when the room is deleted later.
  item_name text not null default '' check (length(item_name) <= 300),
  item_kind text not null check (item_kind in ('room', 'webinar', 'simulive', 'recording')),
  buyer_email text not null check (buyer_email = lower(btrim(buyer_email)) and length(buyer_email) <= 254),
  buyer_name text not null default '' check (length(buyer_name) <= 200),
  kind text not null check (kind in ('buy', 'rent')),
  rent_days integer check (rent_days between 1 and 365),
  -- In the currency's smallest unit, worked out by the server when the buyer pressed Buy. Tax is part of the amount.
  amount_minor bigint not null check (amount_minor > 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  -- "open" hasn't been paid; "returned" is a payment that couldn't be used and went back.
  status text not null default 'open' check (status in ('open', 'paid', 'refunded', 'returned')),
  -- When a rental ends; empty for something bought for good.
  expires_at timestamptz,
  stripe_session_id text unique,
  stripe_payment_intent_id text unique,
  stripe_account text,
  channel text check (channel in ('connected', 'demo', 'platform')),
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  paid_at timestamptz,
  refunded_at timestamptz,
  -- When the buyer was emailed about the outcome.
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'rent') = (rent_days is not null))
);
create index if not exists room_purchases_buyer_idx on events.room_purchases (buyer_email, project_id) where status = 'paid';
create index if not exists room_purchases_record_idx on events.room_purchases (record_id, created_at desc);
create index if not exists room_purchases_project_idx on events.room_purchases (project_id, created_at desc);
create index if not exists room_purchases_event_idx on events.room_purchases (event_id);
drop trigger if exists room_purchases_touch on events.room_purchases;
create trigger room_purchases_touch before update on events.room_purchases for each row execute function events.touch_updated_at();

alter table events.room_purchases enable row level security;
drop policy if exists room_purchases_member_read on events.room_purchases;
create policy room_purchases_member_read on events.room_purchases for select to authenticated
  using (events.can_access_project(project_id) and events.sees_event(project_id, event_id));
drop policy if exists room_purchases_event_team_read on events.room_purchases;
create policy room_purchases_event_team_read on events.room_purchases for select to authenticated using (events.event_team_allows(event_id, 'events.orders.view'));
revoke all on events.room_purchases from public, anon, authenticated;
grant select on events.room_purchases to authenticated;
grant all on events.room_purchases to service_role;

-- Whether guests can still use a room or film, so nobody pays for something that is over, withdrawn or not published.
create or replace function events.room_on_offer(p_record events.conference_records)
returns boolean
language sql stable set search_path = ''
as $$
  select p_record.deleted_at is null and case p_record.module
    when 'recording' then coalesce(p_record.status, '') not in ('Draft', 'Processing') and coalesce(p_record.config->>'videoUrl', '') <> ''
    when 'simulive' then coalesce(p_record.status, '') not in ('Draft', 'Ended') and coalesce(p_record.config->>'videoUrl', '') <> ''
    when 'room' then coalesce(p_record.status, '') <> 'Ended' and not x.over
    when 'webinar' then coalesce(p_record.status, '') not in ('Draft', 'Cancelled') and (coalesce(p_record.config->>'replayUrl', '') <> '' or not (x.over or (p_record.status = 'Ended' and coalesce(p_record.config->>'manualState', '') <> 'Live')))
    else false end
  from (select case coalesce(p_record.config->>'manualState', '') when 'Ended' then true when 'Live' then false when 'Scheduled' then false
    else coalesce(p_record.ends_at <= now(), false) end as over) x;
$$;

-- Turns a payment into access, once. "booked"; "already" when this payment has been booked; "returned" when the money has to go back;
-- "other" when the purchase was settled with a different payment; "missing" when there is no such purchase.
create or replace function events.book_room_purchase(p_purchase uuid, p_session text, p_intent text, p_account text, p_channel text, p_amount_minor bigint, p_currency text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  q events.room_purchases;
  v_record events.conference_records;
  v_id uuid;
  v_ok boolean;
begin
  if coalesce(p_intent, '') = '' then raise exception 'A purchase needs its payment' using errcode = '22023'; end if;
  select x.record_id into v_id from events.room_purchases x where x.id = p_purchase;
  if not found then return 'missing'; end if;
  -- The room is locked first, as take_room_place does, so two payments by one person are looked at one after the other.
  select * into v_record from events.conference_records r where r.id = v_id for update;
  v_ok := found;
  select * into q from events.room_purchases x where x.id = p_purchase for update;
  if q.stripe_payment_intent_id is not null then
    return case when q.stripe_payment_intent_id <> p_intent then 'other' when q.status = 'returned' then 'returned' else 'already' end;
  end if;

  v_ok := v_ok and q.buyer_email <> '' and p_amount_minor is not distinct from q.amount_minor and lower(p_currency) is not distinct from q.currency
    and events.room_on_offer(v_record)
    -- Somebody who paid twice, from two tabs, gets the second payment back.
    and not exists (select 1 from events.room_purchases x where x.record_id = q.record_id and x.buyer_email = q.buyer_email and x.id <> q.id and x.status = 'paid'
      and (x.kind = 'buy' or (q.kind = 'rent' and x.expires_at > now())));
  -- A webinar buyer also gets a place, so they're counted and get its emails. A finished one only has a replay and needs none.
  if v_ok and v_record.module = 'webinar' then
    v_ok := coalesce(events.take_room_place(v_record.id, q.buyer_email, q.buyer_name)->>'error', '') <> 'full';
  end if;

  update events.room_purchases x set status = case when v_ok then 'paid' else 'returned' end, paid_at = now(),
    -- A rental runs from the payment, or from the start when that is still to come.
    expires_at = case when v_ok and q.kind = 'rent' then greatest(now(), v_record.starts_at) + make_interval(days => q.rent_days) end,
    stripe_session_id = p_session, stripe_payment_intent_id = p_intent, stripe_account = p_account, channel = p_channel
   where x.id = q.id;
  return case when v_ok then 'booked' else 'returned' end;
end;
$$;

-- Records what has been sent back so far. p_refunded_minor is the running total, so the same message twice changes nothing.
-- "ended" when all of it went back and the access with it, "part", "unchanged", or null when the payment isn't one of these.
create or replace function events.refund_room_purchase(p_intent text, p_refunded_minor bigint)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  q events.room_purchases;
  v_all boolean;
begin
  select * into q from events.room_purchases x where x.stripe_payment_intent_id = p_intent for update;
  if not found then return null; end if;
  if q.status <> 'paid' or coalesce(p_refunded_minor, 0) <= q.refunded_minor then return 'unchanged'; end if;
  v_all := p_refunded_minor >= q.amount_minor;
  update events.room_purchases x set refunded_minor = least(p_refunded_minor, q.amount_minor), refunded_at = now(), status = case when v_all then 'refunded' else 'paid' end where x.id = q.id;
  if v_all and q.item_kind = 'webinar' and not coalesce(events.holds_place_at(q.event_id, q.buyer_email), false) then
    delete from events.room_places p where p.room_id = q.record_id and p.email = q.buyer_email;
  end if;
  return case when v_all then 'ended' else 'part' end;
end;
$$;

-- A start that moves before it happened moves the rentals with it.
create or replace function events.move_room_rentals()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update events.room_purchases q set expires_at = greatest(q.paid_at, new.starts_at) + make_interval(days => q.rent_days)
   where q.record_id = new.id and q.status = 'paid' and q.kind = 'rent' and q.expires_at > now();
  return null;
end;
$$;
drop trigger if exists conference_records_move_rentals on events.conference_records;
create trigger conference_records_move_rentals after update of starts_at on events.conference_records
  for each row when (old.starts_at is distinct from new.starts_at and old.starts_at > now()) execute function events.move_room_rentals();

-- Privacy requests cover these purchases too. What was paid stays for the accounts; who paid goes.
do $do$
begin
  if to_regprocedure('events.person_sources_before_rooms()') is null then
    alter function events.person_sources() rename to person_sources_before_rooms;
  end if;
end;
$do$;
create or replace function events.person_sources()
returns table (section text, tbl text, cond text, erase text)
language sql immutable set search_path = ''
as $$
  select b.section, b.tbl, b.cond, b.erase from events.person_sources_before_rooms() b
  union all
  values ('Rooms and recordings they bought', 'room_purchases', $q$t.project_id = $1 and t.buyer_email = $2$q$, $q$buyer_name = '', buyer_email = ''$q$);
$$;

revoke all on function events.room_on_offer(events.conference_records), events.book_room_purchase(uuid, text, text, text, text, bigint, text), events.refund_room_purchase(text, bigint),
  events.move_room_rentals(), events.person_sources(), events.person_sources_before_rooms() from public, anon, authenticated;
grant execute on function events.room_on_offer(events.conference_records), events.book_room_purchase(uuid, text, text, text, text, bigint, text), events.refund_room_purchase(text, bigint) to service_role;

notify pgrst, 'reload schema';

-- @down
do $do$
begin
  if to_regprocedure('events.person_sources_before_rooms()') is not null then
    drop function if exists events.person_sources();
    alter function events.person_sources_before_rooms() rename to person_sources;
  end if;
end;
$do$;
drop trigger if exists conference_records_move_rentals on events.conference_records;
drop function if exists events.move_room_rentals();
drop function if exists events.refund_room_purchase(text, bigint);
drop function if exists events.book_room_purchase(uuid, text, text, text, text, bigint, text);
drop function if exists events.room_on_offer(events.conference_records);
drop table if exists events.room_purchases;
notify pgrst, 'reload schema';

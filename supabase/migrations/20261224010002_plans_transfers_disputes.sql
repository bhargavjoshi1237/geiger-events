-- @up
-- Payment plans, ticket transfers, and disputes that arrive from Stripe.
-- Needs 20261224010001. Push before the app version that uses it.

-- 1. Payment plans ---------------------------------------------------------------
-- One row per payment: seq 0 is the deposit taken at checkout, the rest are charged to the same card when due.
create table if not exists events.order_installments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references events.event_orders(id) on delete cascade,
  event_id uuid references events.events(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  seq integer not null,
  -- Smallest unit of the currency.
  amount bigint not null,
  late_fee bigint not null default 0,
  refunded bigint not null default 0,
  currency text not null,
  due_at timestamptz not null,
  -- scheduled | charging | paid | failed | cancelled
  status text not null default 'scheduled',
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  paid_at timestamptz,
  last_error text not null default '',
  channel text not null default 'connected',
  stripe_account text,
  customer_id text,
  payment_method_id text,
  payment_intent_id text,
  -- Opens the "pay this now" link in the buyer's email.
  pay_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, seq)
);
create index if not exists order_installments_due_idx on events.order_installments (next_attempt_at) where status in ('scheduled', 'charging');
create index if not exists order_installments_project_idx on events.order_installments (project_id, due_at);
create unique index if not exists order_installments_token_idx on events.order_installments (pay_token);
drop trigger if exists order_installments_touch_updated_at on events.order_installments;
create trigger order_installments_touch_updated_at before update on events.order_installments
  for each row execute function events.touch_updated_at();
alter table events.order_installments enable row level security;
drop policy if exists order_installments_member_read on events.order_installments;
create policy order_installments_member_read on events.order_installments
  for select to authenticated using (events.can_access_project(project_id));
revoke all on events.order_installments from public, anon, authenticated;
-- Staff read everything but the card and link details; only the server writes.
grant select (id, order_id, event_id, project_id, seq, amount, late_fee, refunded, currency, due_at, status, attempts, next_attempt_at, paid_at, last_error, created_at)
  on events.order_installments to authenticated;
grant all on events.order_installments to service_role;

-- Takes the payments that are due. One left "charging" for 15 minutes is taken again; its idempotency key stops a second charge.
create or replace function events.claim_installments(p_limit integer default 25)
returns setof events.order_installments
language sql security definer set search_path = '' as $$
  update events.order_installments i
    set status = 'charging', claimed_at = now()
    where i.id in (
      select d.id from events.order_installments d
        where (d.status = 'scheduled' and coalesce(d.next_attempt_at, d.due_at) <= now())
           or (d.status = 'charging' and d.claimed_at < now() - interval '15 minutes')
        order by d.due_at
        limit greatest(1, least(coalesce(p_limit, 25), 100))
        for update skip locked)
    returning i.*;
$$;
revoke all on function events.claim_installments(integer) from public, anon, authenticated;
grant execute on function events.claim_installments(integer) to service_role;

-- A closed order is never charged again.
create or replace function events.stop_installments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if events.order_closed(new.status, new.cancelled_at, new.total, new.refunded_total) then
    update events.order_installments set status = 'cancelled' where order_id = new.id and status in ('scheduled', 'failed');
  end if;
  return new;
end;
$$;
revoke all on function events.stop_installments() from public, anon, authenticated;
drop trigger if exists event_orders_stop_installments on events.event_orders;
create trigger event_orders_stop_installments after update of status, cancelled_at, refunded_total on events.event_orders
  for each row execute function events.stop_installments();

-- 2. Ticket transfers --------------------------------------------------------------
create table if not exists events.ticket_transfers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references events.event_orders(id) on delete set null,
  event_id uuid references events.events(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  from_name text not null default '',
  from_email text not null default '',
  to_name text not null default '',
  to_email text not null default '',
  fee numeric(14, 2) not null default 0,
  currency text not null default 'usd',
  -- Awaiting payment | Pending | Completed | Declined | Cancelled
  status text not null default 'Pending',
  decided_by text not null default '',
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ticket_transfers_project_idx on events.ticket_transfers (project_id, created_at desc);
create unique index if not exists ticket_transfers_open_idx on events.ticket_transfers (order_id) where status in ('Awaiting payment', 'Pending');
drop trigger if exists ticket_transfers_touch_updated_at on events.ticket_transfers;
create trigger ticket_transfers_touch_updated_at before update on events.ticket_transfers
  for each row execute function events.touch_updated_at();
alter table events.ticket_transfers enable row level security;
drop policy if exists ticket_transfers_member_read on events.ticket_transfers;
create policy ticket_transfers_member_read on events.ticket_transfers
  for select to authenticated using (events.can_access_project(project_id));
revoke all on events.ticket_transfers from public, anon, authenticated;
grant select on events.ticket_transfers to authenticated;
grant all on events.ticket_transfers to service_role;

-- Hands an order to its new holder under a new order id, so the ticket code the old holder has stops working.
create or replace function events.complete_transfer(p_id uuid, p_actor text default '')
returns table (ok boolean, reason text, new_order_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_transfer events.ticket_transfers;
  v_old events.event_orders;
  v_new uuid := gen_random_uuid();
  v_fk record;
begin
  select * into v_transfer from events.ticket_transfers t where t.id = p_id for update;
  if not found or v_transfer.status not in ('Awaiting payment', 'Pending') then
    return query select false, 'not_open', null::uuid; return;
  end if;
  select * into v_old from events.event_orders o where o.id = v_transfer.order_id for update;
  if not found or events.order_closed(v_old.status, v_old.cancelled_at, v_old.total, v_old.refunded_total) then
    return query select false, 'closed', null::uuid; return;
  end if;
  if exists (select 1 from events.checkin_attendance a where a.order_id = v_old.id and a.deleted_at is null) then
    return query select false, 'checked_in', null::uuid; return;
  end if;

  -- The payment moves with the order, so a refund still reaches the card that paid.
  update events.event_orders set stripe_session_id = null where id = v_old.id;
  insert into events.event_orders
    select r.* from jsonb_populate_record(null::events.event_orders, to_jsonb(v_old) || jsonb_build_object(
      'id', v_new,
      'buyer_name', v_transfer.to_name,
      'buyer_email', v_transfer.to_email,
      'metadata', (coalesce(v_old.metadata, '{}'::jsonb) - 'ticketEmail') || jsonb_build_object('transferredFrom', jsonb_build_object(
        'orderId', v_old.id, 'name', v_old.buyer_name, 'email', v_old.buyer_email, 'at', now())))) r;

  -- Seats, booths, add-ons, refunds, the timeline and everything else that points at the order follow it.
  for v_fk in
    select c.conrelid::regclass as tbl, a.attname as col
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.confrelid = 'events.event_orders'::regclass and array_length(c.conkey, 1) = 1
  loop
    execute format('update %s set %I = $1 where %I = $2', v_fk.tbl, v_fk.col, v_fk.col) using v_new, v_old.id;
  end loop;
  delete from events.event_orders where id = v_old.id;

  -- The guest list follows when the old holder has nothing else at this event.
  if coalesce(v_old.buyer_email, '') <> '' and not exists (
    select 1 from events.event_orders o where o.event_id = v_old.event_id and lower(o.buyer_email) = lower(v_old.buyer_email)
      and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)) then
    if exists (select 1 from events.registrations r where r.event_id = v_old.event_id and lower(r.email) = lower(v_transfer.to_email) and r.deleted_at is null) then
      update events.registrations set status = 'Cancelled'
        where event_id = v_old.event_id and lower(email) = lower(v_old.buyer_email) and deleted_at is null;
    else
      update events.registrations set name = v_transfer.to_name, email = v_transfer.to_email
        where event_id = v_old.event_id and lower(email) = lower(v_old.buyer_email) and deleted_at is null;
    end if;
  end if;

  insert into events.portal_members (email, name) values (lower(v_transfer.to_email), v_transfer.to_name)
    on conflict (lower(email)) do update
      set name = case when events.portal_members.name = '' then excluded.name else events.portal_members.name end;
  update events.ticket_transfers set status = 'Completed', decided_by = coalesce(p_actor, ''), decided_at = now(), order_id = v_new where id = p_id;
  insert into events.order_events (order_id, project_id, type, summary, actor)
    values (v_new, v_old.project_id, 'transferred', 'Transferred from ' || coalesce(nullif(v_old.buyer_email, ''), v_old.buyer_name) || ' to ' || v_transfer.to_email, coalesce(p_actor, ''));
  return query select true, null::text, v_new;
end;
$$;
revoke all on function events.complete_transfer(uuid, text) from public, anon, authenticated;
grant execute on function events.complete_transfer(uuid, text) to service_role;

-- 3. Disputes --------------------------------------------------------------------------
alter table events.order_disputes add column if not exists stripe_dispute_id text;
alter table events.order_disputes add column if not exists currency text;
create unique index if not exists order_disputes_stripe_idx on events.order_disputes (stripe_dispute_id) where stripe_dispute_id is not null;

-- 4. Lookups ------------------------------------------------------------------------------
do $$
begin
  create unique index if not exists group_purchases_order_idx on events.group_purchases ((metadata->>'orderId')) where metadata->>'orderId' is not null;
exception when unique_violation then
  raise warning 'group_purchases has duplicate orderId values; index not created';
end;
$$;
create index if not exists membership_members_subscription_idx on events.membership_members ((metadata->>'subscriptionId')) where metadata->>'subscriptionId' is not null;
create index if not exists membership_members_expiry_idx on events.membership_members (expires_at) where status = 'Active' and deleted_at is null;

notify pgrst, 'reload schema';

-- @down
drop index if exists events.membership_members_expiry_idx;
drop index if exists events.membership_members_subscription_idx;
drop index if exists events.group_purchases_order_idx;
drop index if exists events.order_disputes_stripe_idx;
alter table events.order_disputes drop column if exists stripe_dispute_id;
alter table events.order_disputes drop column if exists currency;
drop function if exists events.complete_transfer(uuid, text);
drop table if exists events.ticket_transfers;
drop trigger if exists event_orders_stop_installments on events.event_orders;
drop function if exists events.stop_installments();
drop function if exists events.claim_installments(integer);
drop table if exists events.order_installments;

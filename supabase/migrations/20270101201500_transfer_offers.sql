-- @up
-- A transfer is now an offer the new holder accepts, and it moves the order itself instead of making a second one.

-- 1. The offer ---------------------------------------------------------------------------
-- status: Awaiting payment | Offered | Pending (accepted, the organiser decides) | Completed | Declined | Cancelled | Expired
alter table events.ticket_transfers add column if not exists token_hash text;
alter table events.ticket_transfers add column if not exists expires_at timestamptz;
alter table events.ticket_transfers add column if not exists accepted_at timestamptz;
alter table events.ticket_transfers add column if not exists old_order_id uuid;
alter table events.ticket_transfers add column if not exists fee_intent_id text;
alter table events.ticket_transfers add column if not exists fee_channel text;
alter table events.ticket_transfers add column if not exists fee_account text;
alter table events.ticket_transfers add column if not exists fee_refunded_at timestamptz;
create unique index if not exists ticket_transfers_token_idx on events.ticket_transfers (token_hash) where token_hash is not null;
create index if not exists ticket_transfers_to_idx on events.ticket_transfers (lower(to_email)) where status in ('Offered', 'Pending');
create index if not exists ticket_transfers_old_order_idx on events.ticket_transfers (old_order_id) where old_order_id is not null;
drop index if exists events.ticket_transfers_open_idx;
create unique index ticket_transfers_open_idx on events.ticket_transfers (order_id) where status in ('Awaiting payment', 'Offered', 'Pending');

-- 2. Order and registration ids can change ------------------------------------------------
-- Everything that points at an order or a registration follows when its id changes. A new table that points at either needs "on update cascade" too.
do $$
declare
  v_fk record;
begin
  for v_fk in
    select c.conrelid::regclass as tbl, c.conname, pg_catalog.pg_get_constraintdef(c.oid) as def
      from pg_catalog.pg_constraint c
      where c.contype = 'f' and c.confupdtype <> 'c' and array_length(c.conkey, 1) = 1
        and c.confrelid in ('events.event_orders'::regclass, 'events.registrations'::regclass)
  loop
    execute format('alter table %s drop constraint %I, add constraint %I %s', v_fk.tbl, v_fk.conname, v_fk.conname,
      regexp_replace(v_fk.def, '(REFERENCES [^(]+\([^)]+\))', '\1 ON UPDATE CASCADE'));
  end loop;
end;
$$;

-- 3. The hand-over -------------------------------------------------------------------------
-- The order keeps its row and gets a new id, so the old ticket code stops working and nothing sees a new sale.
create or replace function events.complete_transfer(p_id uuid, p_actor text default '')
returns table (ok boolean, reason text, new_order_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_transfer events.ticket_transfers;
  v_old events.event_orders;
  v_order uuid;
  v_new uuid := gen_random_uuid();
  v_from text;
  v_to text;
  v_regs uuid[] := '{}';
begin
  select t.order_id into v_order from events.ticket_transfers t where t.id = p_id;
  -- The door takes the same lock, so a scan and a hand-over can't both go through.
  perform pg_advisory_xact_lock(hashtext('checkin:' || coalesce(v_order, p_id)::text));
  select * into v_transfer from events.ticket_transfers t where t.id = p_id for update;
  if not found or v_transfer.status not in ('Offered', 'Pending') then
    return query select false, 'not_open', null::uuid; return;
  end if;
  if v_transfer.status = 'Offered' and v_transfer.expires_at <= now() then
    return query select false, 'expired', null::uuid; return;
  end if;
  select * into v_old from events.event_orders o where o.id = v_transfer.order_id for update;
  if not found or events.order_closed(v_old.status, v_old.cancelled_at, v_old.total, v_old.refunded_total) then
    return query select false, 'closed', null::uuid; return;
  end if;
  v_from := lower(btrim(coalesce(v_old.buyer_email, '')));
  v_to := lower(btrim(v_transfer.to_email));

  -- The old holder's place on the guest list goes along, unless another order of theirs still needs it.
  if v_from <> '' then
    select coalesce(array_agg(r.id), '{}') into v_regs from events.registrations r
      where r.event_id = v_old.event_id and lower(btrim(r.email)) = v_from and r.deleted_at is null;
  end if;
  if exists (select 1 from events.checkin_attendance a
      where a.event_id = v_old.event_id and a.deleted_at is null and (a.order_id = v_old.id or a.registration_id = any (v_regs))) then
    return query select false, 'checked_in', null::uuid; return;
  end if;
  if exists (select 1 from events.event_orders o where o.event_id = v_old.event_id and o.id <> v_old.id and lower(btrim(o.buyer_email)) = v_from
      and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)) then
    v_regs := '{}';
  end if;

  -- Wristbands and cards handed out for this ticket open nothing any more.
  perform set_config('events.badge_reason', 'Ticket transferred', true);
  update events.nfc_credentials c set status = 'revoked'
    where c.event_id = v_old.event_id and c.deleted_at is null and c.status = 'active' and (c.order_id = v_old.id or c.registration_id = any (v_regs));
  perform set_config('events.badge_reason', '', true);

  -- The payment stays on the order, so a refund still reaches the card that paid.
  update events.event_orders set
      id = v_new,
      buyer_name = v_transfer.to_name,
      buyer_email = v_transfer.to_email,
      metadata = (coalesce(v_old.metadata, '{}'::jsonb) - 'ticketEmail') || jsonb_build_object(
        'paidBy', coalesce(v_old.metadata->'paidBy', jsonb_build_object('name', v_old.buyer_name, 'email', v_old.buyer_email)),
        'transferredFrom', jsonb_build_object('orderId', v_old.id, 'name', v_old.buyer_name, 'email', v_old.buyer_email, 'at', now()))
    where id = v_old.id;
  if to_regclass('events.link_conversions') is not null then
    execute 'update events.link_conversions set ref_id = $1 where kind = ''order'' and ref_id = $2' using v_new, v_old.id;
  end if;

  if cardinality(v_regs) > 0 then
    if exists (select 1 from events.registrations r where r.event_id = v_old.event_id and lower(btrim(r.email)) = v_to and r.deleted_at is null and r.status in ('Confirmed', 'Checked-in')) then
      update events.registrations set deleted_at = now() where id = any (v_regs);
    else
      update events.registrations set deleted_at = now() where event_id = v_old.event_id and lower(btrim(email)) = v_to and deleted_at is null;
      -- Nothing the old holder said about themselves, their guests or being named on the guest list is true of the new one.
      update events.dietary_requests set registration_id = null where registration_id = any (v_regs);
      -- These carry no name or address, so once unlinked nobody could find them to erase.
      delete from events.ticket_question_answers where registration_id = any (v_regs);
      -- The new id retires the old check-in code.
      update events.registrations set id = gen_random_uuid(), name = v_transfer.to_name, email = v_transfer.to_email, phone = null, dietary = null, accessibility = null,
          answers = '{}'::jsonb, plus_ones = '[]'::jsonb, metadata = coalesce(metadata, '{}'::jsonb) - 'listed'
        where id = any (v_regs);
    end if;
  end if;

  insert into events.portal_members (email, name) values (v_to, v_transfer.to_name)
    on conflict (lower(email)) do update
      set name = case when events.portal_members.name = '' then excluded.name else events.portal_members.name end;
  begin
    perform events.add_ticket_buyer_to_chat(v_old.event_id, v_to, v_transfer.to_name);
  exception when others then
    raise warning '[transfers] chat enrolment skipped: %', sqlerrm;
  end;
  update events.ticket_transfers set status = 'Completed', decided_by = coalesce(p_actor, ''), decided_at = now(), accepted_at = coalesce(accepted_at, now()), order_id = v_new, old_order_id = v_old.id
    where id = p_id;
  insert into events.order_events (order_id, project_id, type, summary, actor)
    values (v_new, v_old.project_id, 'transferred', 'Transferred from ' || coalesce(nullif(v_old.buyer_email, ''), v_old.buyer_name) || ' to ' || v_transfer.to_email, coalesce(p_actor, ''));
  return query select true, null::text, v_new;
end;
$$;
revoke all on function events.complete_transfer(uuid, text) from public, anon, authenticated;
grant execute on function events.complete_transfer(uuid, text) to service_role;

notify pgrst, 'reload schema';

-- @down
-- The foreign keys keep "on update cascade"; nothing else changes an id, so it makes no difference.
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
drop index if exists events.ticket_transfers_token_idx;
drop index if exists events.ticket_transfers_to_idx;
drop index if exists events.ticket_transfers_old_order_idx;
drop index if exists events.ticket_transfers_open_idx;
update events.ticket_transfers set status = 'Cancelled' where status in ('Offered', 'Expired');
create unique index ticket_transfers_open_idx on events.ticket_transfers (order_id) where status in ('Awaiting payment', 'Pending');
alter table events.ticket_transfers drop column if exists token_hash;
alter table events.ticket_transfers drop column if exists expires_at;
alter table events.ticket_transfers drop column if exists accepted_at;
alter table events.ticket_transfers drop column if exists old_order_id;
alter table events.ticket_transfers drop column if exists fee_intent_id;
alter table events.ticket_transfers drop column if exists fee_channel;
alter table events.ticket_transfers drop column if exists fee_account;
alter table events.ticket_transfers drop column if exists fee_refunded_at;
notify pgrst, 'reload schema';

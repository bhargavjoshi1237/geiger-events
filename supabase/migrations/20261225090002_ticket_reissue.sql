-- Staff can replace a ticket's code, so a lost or leaked one stops working. Push this before deploying the app.
-- @up
-- The door already looks up old codes in ticket_transfers, so a reissue is kept there as a hand-over from the buyer to themselves.
alter table events.ticket_transfers add column if not exists kind text not null default 'transfer';
alter table events.ticket_transfers drop constraint if exists ticket_transfers_kind_check;
alter table events.ticket_transfers add constraint ticket_transfers_kind_check check (kind in ('transfer', 'reissue'));

-- Gives an order, and the buyer's place on the guest list, a new id; the id is what the code says. Reasons: closed or transferring.
create or replace function events.reissue_ticket(p_order uuid, p_actor text default '')
returns table (ok boolean, reason text, new_order_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_old events.event_orders%rowtype;
  v_new uuid := gen_random_uuid();
  v_email text;
begin
  -- The door and a transfer take the same lock.
  perform pg_advisory_xact_lock(hashtext('checkin:' || p_order::text));
  select * into v_old from events.event_orders o where o.id = p_order for update;
  if not found or events.order_closed(v_old.status, v_old.cancelled_at, v_old.total, v_old.refunded_total) then
    return query select false, 'closed', null::uuid; return;
  end if;
  if exists (select 1 from events.ticket_transfers t where t.order_id = p_order and t.status in ('Offered', 'Pending')) then
    return query select false, 'transferring', null::uuid; return;
  end if;

  update events.event_orders set id = v_new where id = p_order;
  if to_regclass('events.link_conversions') is not null then
    execute 'update events.link_conversions set ref_id = $1 where kind = ''order'' and ref_id = $2' using v_new, p_order;
  end if;
  -- The guest list has a code of its own that opens the same door, unless another live order of theirs shares it.
  v_email := lower(btrim(coalesce(v_old.buyer_email, '')));
  if v_email <> '' and not exists (select 1 from events.event_orders o
       where o.event_id = v_old.event_id and o.id <> v_new and lower(btrim(o.buyer_email)) = v_email
         and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)) then
    update events.registrations set id = gen_random_uuid() where event_id = v_old.event_id and lower(btrim(email)) = v_email and deleted_at is null;
  end if;

  insert into events.ticket_transfers (kind, order_id, old_order_id, event_id, project_id, from_name, from_email, to_name, to_email, status, decided_by, decided_at)
    values ('reissue', v_new, p_order, v_old.event_id, v_old.project_id, coalesce(v_old.buyer_name, ''), coalesce(v_old.buyer_email, ''), coalesce(v_old.buyer_name, ''), coalesce(v_old.buyer_email, ''), 'Completed', coalesce(p_actor, ''), now());
  insert into events.order_events (order_id, project_id, type, summary, actor)
    values (v_new, v_old.project_id, 'code_replaced', 'New ticket code. The old one no longer works.', coalesce(p_actor, ''));
  return query select true, null::text, v_new;
end;
$$;
revoke all on function events.reissue_ticket(uuid, text) from public, anon, authenticated;
grant execute on function events.reissue_ticket(uuid, text) to service_role;
notify pgrst, 'reload schema';

-- @down
drop function if exists events.reissue_ticket(uuid, text);
-- Old codes stay refused: these rows then read as ordinary completed transfers.
alter table events.ticket_transfers drop constraint if exists ticket_transfers_kind_check;
alter table events.ticket_transfers drop column if exists kind;
notify pgrst, 'reload schema';

-- @up
-- Invoices for orders: one per order, numbered in sequence for each project, frozen when issued.
-- Needs 20261224010001. Push before the app version that uses it.

create table if not exists events.order_invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references events.event_orders(id) on delete cascade,
  event_id uuid references events.events(id) on delete set null,
  project_id uuid not null references public.projects(id) on delete cascade,
  number integer not null,
  prefix text not null default 'INV',
  -- Seller, buyer, lines, tax and total as they were when it was issued.
  document jsonb not null default '{}'::jsonb,
  -- Opens the invoice for whoever has the link.
  token uuid not null default gen_random_uuid() unique,
  issued_at timestamptz not null default now(),
  unique (project_id, number)
);
alter table events.order_invoices enable row level security;
drop policy if exists order_invoices_member_read on events.order_invoices;
create policy order_invoices_member_read on events.order_invoices
  for select to authenticated using (events.can_access_project(project_id));
revoke all on events.order_invoices from public, anon, authenticated;
grant select on events.order_invoices to authenticated;
grant all on events.order_invoices to service_role;

-- Returns the order's invoice, issuing the next number the first time. Called again it changes nothing.
create or replace function events.issue_invoice(p_order_id uuid, p_prefix text, p_document jsonb)
returns setof events.order_invoices
language plpgsql security definer set search_path = '' as $$
declare
  v_order events.event_orders;
  v_project uuid;
begin
  select * into v_order from events.event_orders o where o.id = p_order_id;
  if not found then
    return;
  end if;
  v_project := coalesce(v_order.project_id, (select e.project_id from events.events e where e.id = v_order.event_id));
  if v_project is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('events.order_invoices:' || v_project::text, 0));
  if not exists (select 1 from events.order_invoices i where i.order_id = p_order_id) then
    insert into events.order_invoices (order_id, event_id, project_id, number, prefix, document)
      values (p_order_id, v_order.event_id, v_project,
        coalesce((select max(i.number) from events.order_invoices i where i.project_id = v_project), 0) + 1,
        left(coalesce(nullif(btrim(p_prefix), ''), 'INV'), 20), coalesce(p_document, '{}'::jsonb));
  end if;
  return query select i.* from events.order_invoices i where i.order_id = p_order_id;
end;
$$;
revoke all on function events.issue_invoice(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function events.issue_invoice(uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.issue_invoice(uuid, text, jsonb);
drop table if exists events.order_invoices;

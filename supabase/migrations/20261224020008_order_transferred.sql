-- A completed ticket transfer moves an order to a new id and holder. Webhooks get "order.transferred", so an integration can follow the order.
-- @up
create or replace function events.webhook_capture_transfer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
begin
  begin
    v_project := coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id));
    if v_project is not null and events.webhook_wants(v_project, 'order.transferred') then
      perform events.webhook_emit(v_project, 'order.transferred', to_jsonb(events.api_order_json(new)) || jsonb_build_object('previous_order_id', old.id));
    end if;
  exception when others then
    raise warning '[webhooks] transfer capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function events.webhook_capture_transfer() from public, anon, authenticated;
drop trigger if exists event_orders_webhook_transfer on events.event_orders;
create trigger event_orders_webhook_transfer after update on events.event_orders
  for each row when (old.id is distinct from new.id) execute function events.webhook_capture_transfer();

-- @down
drop trigger if exists event_orders_webhook_transfer on events.event_orders;
drop function if exists events.webhook_capture_transfer();

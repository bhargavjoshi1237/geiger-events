-- @up
-- The server records an affiliate's commission when it completes an order. Apply before the new app version goes live.
create or replace function events.record_affiliate_sale(p_order_id uuid, p_ref text default null, p_code text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_order events.event_orders;
  v_affiliate text;
  v_per_order boolean;
  v_row uuid;
  v_count integer := 0;
begin
  select * into v_order from events.event_orders o where o.id = p_order_id;
  if not found or coalesce(v_order.metadata, '{}'::jsonb) ? 'transferredFrom' then return 0; end if;

  select lower(btrim(coalesce(a.email, ''))), coalesce(en.rate_model, t.rate_model, '') = 'flat_per_order' into v_affiliate, v_per_order
    from events.public_affiliate_ref(v_order.event_id, p_ref, p_code) r
    join events.affiliate_enrolments en on en.id = r.enrolment_id
    join events.affiliates a on a.id = en.affiliate_id
    left join events.affiliate_tiers t on t.id = en.tier_id and t.deleted_at is null
    where r.ok;
  if not found then return 0; end if;
  -- A group's tickets carry its guests' addresses, so an affiliate who booked for others shows only as the organiser.
  if v_affiliate <> '' and v_affiliate = lower(btrim(coalesce(v_order.metadata#>>'{group,organizer}', ''))) then return 0; end if;

  -- A group booking is one order per guest but one sale, so a flat amount per order is paid once.
  for v_row in
    select o.id from events.event_orders o
      where (o.id = v_order.id
          or (not v_per_order and o.event_id = v_order.event_id and o.metadata#>>'{group,id}' = v_order.metadata#>>'{group,id}'))
        and not coalesce(o.metadata, '{}'::jsonb) ? 'transferredFrom'
        and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total)
      order by coalesce((o.metadata#>>'{group,index}')::integer, 0)
  loop
    if exists (select 1 from events.attribute_affiliate_order(v_row, p_ref, p_code) s where s.ok) then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end;
$$;
revoke all on function events.record_affiliate_sale(uuid, text, text) from public, anon, authenticated;
grant execute on function events.record_affiliate_sale(uuid, text, text) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.record_affiliate_sale(uuid, text, text);
notify pgrst, 'reload schema';

-- Refunds also go back through Square and PayPal, so the order's timeline no longer says every one went through Stripe.
-- Otherwise the same function as in 20261222120000.
-- @up
create or replace function events.issue_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default '',
  p_reason_code text default 'other',
  p_method text default 'original',
  p_actor text default '',
  p_stripe_refund_id text default null
)
returns table (ok boolean, refund_id uuid, refunded_total numeric, order_total numeric)
language plpgsql
security definer
set search_path = events
as $$
#variable_conflict use_column
declare
  v_total numeric;
  v_refunded numeric;
  v_event uuid;
  v_project uuid;
  v_amount numeric;
  v_refund uuid;
begin
  select o.total, o.refunded_total, o.event_id, o.project_id
    into v_total, v_refunded, v_event, v_project
    from events.event_orders o
    where o.id = p_order_id
    for update;

  if not found then
    return query select false, null::uuid, 0::numeric, 0::numeric;
    return;
  end if;

  perform events.require_project_access(v_project);

  -- The same refund at Stripe, Square or PayPal is recorded once, however many times it is reported.
  if p_stripe_refund_id is not null then
    select r.id into v_refund from events.order_refunds r where r.stripe_refund_id = p_stripe_refund_id;
    if found then
      return query select true, v_refund, v_refunded, v_total;
      return;
    end if;
  end if;

  -- Clamp so the running refunded total never exceeds the order total.
  v_amount := least(greatest(coalesce(p_amount, 0), 0), greatest(v_total - v_refunded, 0));
  if v_amount <= 0 then
    return query select false, null::uuid, v_refunded, v_total;
    return;
  end if;

  insert into events.order_refunds
    (order_id, event_id, project_id, amount, reason, reason_code, method, status, stripe_refund_id)
  values
    (p_order_id, v_event, v_project, v_amount, coalesce(p_reason, ''),
     coalesce(p_reason_code, 'other'), coalesce(p_method, 'original'), 'Issued', p_stripe_refund_id)
  returning id into v_refund;

  update events.event_orders
    set refunded_total = refunded_total + v_amount,
        status = case when refunded_total + v_amount >= total then 'refunded' else status end
    where id = p_order_id
    returning refunded_total, total into v_refunded, v_total;

  -- Give the money back on the event's revenue tally.
  if v_event is not null then
    update events.events set revenue = greatest(0, revenue - v_amount) where id = v_event;
  end if;

  insert into events.order_events (order_id, project_id, type, summary, amount, actor)
  values (
    p_order_id, v_project, 'refund_issued',
    case when p_stripe_refund_id is null then 'Refund recorded' else 'Refund sent to the buyer' end || case when coalesce(p_reason, '') <> '' then ': ' || p_reason else '' end,
    v_amount, coalesce(p_actor, '')
  );

  return query select true, v_refund, v_refunded, v_total;
end;
$$;

revoke all on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) from public, anon, authenticated;
grant execute on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) to service_role;

-- @down
create or replace function events.issue_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default '',
  p_reason_code text default 'other',
  p_method text default 'original',
  p_actor text default '',
  p_stripe_refund_id text default null
)
returns table (ok boolean, refund_id uuid, refunded_total numeric, order_total numeric)
language plpgsql
security definer
set search_path = events
as $$
#variable_conflict use_column
declare
  v_total numeric;
  v_refunded numeric;
  v_event uuid;
  v_project uuid;
  v_amount numeric;
  v_refund uuid;
begin
  select o.total, o.refunded_total, o.event_id, o.project_id
    into v_total, v_refunded, v_event, v_project
    from events.event_orders o
    where o.id = p_order_id
    for update;

  if not found then
    return query select false, null::uuid, 0::numeric, 0::numeric;
    return;
  end if;

  perform events.require_project_access(v_project);

  -- The same Stripe refund is recorded once, however many times it is reported.
  if p_stripe_refund_id is not null then
    select r.id into v_refund from events.order_refunds r where r.stripe_refund_id = p_stripe_refund_id;
    if found then
      return query select true, v_refund, v_refunded, v_total;
      return;
    end if;
  end if;

  -- Clamp so the running refunded total never exceeds the order total.
  v_amount := least(greatest(coalesce(p_amount, 0), 0), greatest(v_total - v_refunded, 0));
  if v_amount <= 0 then
    return query select false, null::uuid, v_refunded, v_total;
    return;
  end if;

  insert into events.order_refunds
    (order_id, event_id, project_id, amount, reason, reason_code, method, status, stripe_refund_id)
  values
    (p_order_id, v_event, v_project, v_amount, coalesce(p_reason, ''),
     coalesce(p_reason_code, 'other'), coalesce(p_method, 'original'), 'Issued', p_stripe_refund_id)
  returning id into v_refund;

  update events.event_orders
    set refunded_total = refunded_total + v_amount,
        status = case when refunded_total + v_amount >= total then 'refunded' else status end
    where id = p_order_id
    returning refunded_total, total into v_refunded, v_total;

  -- Give the money back on the event's revenue tally.
  if v_event is not null then
    update events.events set revenue = greatest(0, revenue - v_amount) where id = v_event;
  end if;

  insert into events.order_events (order_id, project_id, type, summary, amount, actor)
  values (
    p_order_id, v_project, 'refund_issued',
    case when p_stripe_refund_id is null then 'Refund recorded' else 'Refund sent through Stripe' end || case when coalesce(p_reason, '') <> '' then ' — ' || p_reason else '' end,
    v_amount, coalesce(p_actor, '')
  );

  return query select true, v_refund, v_refunded, v_total;
end;
$$;

revoke all on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) from public, anon, authenticated;
grant execute on function events.issue_order_refund(uuid, numeric, text, text, text, text, text) to service_role;

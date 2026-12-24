-- @up
-- Orders that mix ticket types, for the two functions that read an order's ticket: affiliate commissions and the developer API.

-- 1. Affiliate commissions ----------------------------------------------------
-- As in 20261222110000, but a mixed order's rules, base and rates go by its own lines instead of its joined name and average price.
create or replace function events.attribute_affiliate_order(
  p_order_id uuid,
  p_ref text default null,
  p_code text default null
)
returns table (ok boolean, commission_id uuid, amount numeric, reason text)
language plpgsql
security definer
set search_path = events, public
as $$
#variable_conflict use_column
declare
  v_order events.event_orders%rowtype;
  v_program events.affiliate_programs%rowtype;
  v_enrol events.affiliate_enrolments%rowtype;
  v_tier events.affiliate_tiers%rowtype;
  v_affiliate events.affiliates%rowtype;
  v_ok boolean;
  v_enrolment_id uuid;
  v_program_id uuid;
  v_source text;
  v_reason text;
  v_base numeric(14, 2);
  v_rate_model text;
  v_rate_value numeric(14, 2);
  v_amount numeric(14, 2);
  v_type_rate numeric(14, 2);
  v_accrued numeric(14, 2);
  v_cap numeric(14, 2);
  v_commission_id uuid;
  v_discount numeric(14, 2);
  v_addons numeric(14, 2);
  -- Set on an order that mixes ticket types: [{ name, qty, unit }], less the ones this program doesn't pay for.
  v_lines jsonb;
  v_whole numeric;
  v_seats integer;
  v_low_rate numeric;
  v_top_rate numeric;
begin
  if p_order_id is null then
    return query select false, null::uuid, 0::numeric, 'no_order'::text;
    return;
  end if;

  -- Idempotency first: a retry must never create a second commission.
  select id, amount into v_commission_id, v_amount
  from events.affiliate_commissions where order_id = p_order_id;
  if v_commission_id is not null then
    return query select true, v_commission_id, v_amount, 'already_attributed'::text;
    return;
  end if;

  select * into v_order from events.event_orders where id = p_order_id;
  if v_order.id is null then
    return query select false, null::uuid, 0::numeric, 'no_order'::text;
    return;
  end if;

  select r.ok, r.enrolment_id, r.program_id, r.source, r.reason
  into v_ok, v_enrolment_id, v_program_id, v_source, v_reason
  from events.public_affiliate_ref(v_order.event_id, p_ref, p_code) r;

  if not coalesce(v_ok, false) then
    return query select false, null::uuid, 0::numeric, coalesce(v_reason, 'invalid');
    return;
  end if;

  select * into v_enrol from events.affiliate_enrolments where id = v_enrolment_id;
  select * into v_program from events.affiliate_programs where id = v_program_id;
  select * into v_affiliate from events.affiliates where id = v_enrol.affiliate_id;

  -- Self-referral: an affiliate must not earn on their own purchase.
  if coalesce(v_affiliate.email, '') <> ''
     and lower(v_affiliate.email) = lower(coalesce(v_order.buyer_email, '')) then
    return query select false, null::uuid, 0::numeric, 'self_referral'::text;
    return;
  end if;

  -- Eligibility gates from the program's rules bag.
  -- buy_ticket() records discounts under metadata.discount and metadata.group; a group's is shared across its orders.
  v_discount := coalesce((v_order.metadata #>> '{discount,amount}')::numeric, 0)
    + coalesce((v_order.metadata #>> '{group,amount}')::numeric, 0);
  v_discount := v_discount / greatest(coalesce((v_order.metadata #>> '{group,size}')::numeric, 1), 1);
  v_addons := coalesce((v_order.metadata ->> 'addonsTotal')::numeric, 0);

  if jsonb_typeof(v_order.metadata->'lines') = 'array' and jsonb_array_length(v_order.metadata->'lines') > 0 then
    v_lines := v_order.metadata->'lines';
    select sum(l.unit * l.qty), sum(l.qty) into v_whole, v_seats from jsonb_to_recordset(v_lines) l(qty integer, unit numeric);
  end if;

  -- Free or excluded tickets drop out of a mixed order, which is refused only when nothing is left to pay for.
  if coalesce((v_program.rules ->> 'excludeFreeTickets')::boolean, false) and v_lines is not null then
    select jsonb_agg(l.val) into v_lines from jsonb_array_elements(v_lines) l(val) where (l.val->>'unit')::numeric > 0;
    if v_lines is null then
      return query select false, null::uuid, 0::numeric, 'free_ticket'::text;
      return;
    end if;
  elsif coalesce((v_program.rules ->> 'excludeFreeTickets')::boolean, false)
     and coalesce(v_order.ticket_price, 0) <= 0 then
    return query select false, null::uuid, 0::numeric, 'free_ticket'::text;
    return;
  end if;

  if coalesce((v_program.rules ->> 'excludeDiscountedOrders')::boolean, false)
     and v_discount > 0 then
    return query select false, null::uuid, 0::numeric, 'discounted'::text;
    return;
  end if;

  if v_program.rules ? 'excludedTicketTypes' and v_lines is not null then
    select jsonb_agg(l.val) into v_lines from jsonb_array_elements(v_lines) l(val)
      where not coalesce(v_program.rules -> 'excludedTicketTypes' ? (l.val->>'name'), false);
    if v_lines is null then
      return query select false, null::uuid, 0::numeric, 'excluded_ticket_type'::text;
      return;
    end if;
  elsif v_program.rules ? 'excludedTicketTypes'
     and exists (
       select 1
       from jsonb_array_elements_text(v_program.rules -> 'excludedTicketTypes') x
       where x = v_order.ticket_name
     ) then
    return query select false, null::uuid, 0::numeric, 'excluded_ticket_type'::text;
    return;
  end if;

  if coalesce(v_order.total, 0)
     < coalesce((v_program.rules ->> 'minOrderValue')::numeric, 0) then
    return query select false, null::uuid, 0::numeric, 'below_minimum'::text;
    return;
  end if;

  -- Commission base. Default: post-discount, tickets only — never pay a
  -- percentage of money that was discounted away, and never on add-ons.
  v_base := coalesce(v_order.ticket_price, 0) * greatest(coalesce(v_order.quantity, 1), 1);
  if v_program.commission_base = 'tickets_addons' then
    v_base := v_base + v_addons;
  end if;
  if v_program.discount_handling = 'post' then
    v_base := greatest(v_base - v_discount, 0);
  end if;

  -- Rate: the enrolment override, else the tier, else there is nothing to pay.
  select * into v_tier from events.affiliate_tiers
  where id = v_enrol.tier_id and deleted_at is null;

  v_rate_model := coalesce(v_enrol.rate_model, v_tier.rate_model);
  v_rate_value := coalesce(v_enrol.rate_value, v_tier.rate_value);

  if v_rate_model is null then
    return query select false, null::uuid, 0::numeric, 'no_rate'::text;
    return;
  end if;

  -- A per-ticket-type override replaces the rate VALUE, keeping the model as
  -- the unit (a percent stays a percent, a flat stays a flat).
  if v_tier.id is not null and v_tier.ticket_type_rates ? v_order.ticket_name then
    v_type_rate := (v_tier.ticket_type_rates ->> v_order.ticket_name)::numeric;
    if v_type_rate is not null then v_rate_value := v_type_rate; end if;
  end if;

  -- A mixed order earns line by line, each at its ticket's rate: add-ons are shared by seat, the discount by price.
  if v_lines is not null then
    select sum(e.base), min(e.rate), max(e.rate),
           case v_rate_model
             when 'percent' then round(sum(e.base * e.rate) / 100.0, 2)
             when 'flat_per_ticket' then round(sum(e.rate * e.qty), 2)
             when 'flat_per_order' then round(max(e.rate), 2)
             else 0 end,
           sum(e.qty)
      into v_base, v_low_rate, v_top_rate, v_amount, v_seats
      from (
        select l.qty, coalesce((v_tier.ticket_type_rates ->> l.name)::numeric, v_rate_value, 0) as rate,
               greatest(0, l.unit * l.qty
                 + case when v_program.commission_base = 'tickets_addons' then v_addons * l.qty / v_seats else 0 end
                 - case when v_program.discount_handling = 'post' then coalesce(v_discount * l.unit * l.qty / nullif(v_whole, 0), 0) else 0 end) as base
          from jsonb_to_recordset(v_lines) l(name text, qty integer, unit numeric)
      ) e;
    -- The ledger keeps one rate, so tickets paid at different rates show their average.
    v_rate_value := case
      when v_low_rate = v_top_rate or v_rate_model = 'flat_per_order' then v_top_rate
      when v_rate_model = 'flat_per_ticket' then v_amount / v_seats
      else coalesce(v_amount * 100 / nullif(v_base, 0), 0) end;
  else
    v_amount := case v_rate_model
      when 'percent' then round(v_base * coalesce(v_rate_value, 0) / 100.0, 2)
      when 'flat_per_ticket' then
        round(coalesce(v_rate_value, 0) * greatest(coalesce(v_order.quantity, 1), 1), 2)
      when 'flat_per_order' then round(coalesce(v_rate_value, 0), 2)
      else 0
    end;
  end if;

  -- A percent commission can never exceed the base it came from.
  if v_rate_model = 'percent' then
    v_amount := least(v_amount, v_base);
  end if;

  if v_amount <= 0 then
    return query select false, null::uuid, 0::numeric, 'zero_amount'::text;
    return;
  end if;

  -- Per-affiliate ceiling inside this program: trim to what's left, refuse when
  -- nothing is.
  v_cap := coalesce(v_enrol.cap, v_program.affiliate_cap);
  if v_cap is not null then
    select coalesce(sum(amount), 0) into v_accrued
    from events.affiliate_commissions
    where enrolment_id = v_enrol.id and state <> 'reversed';
    if v_accrued + v_amount > v_cap then
      v_amount := greatest(v_cap - v_accrued, 0);
      if v_amount <= 0 then
        return query select false, null::uuid, 0::numeric, 'affiliate_cap'::text;
        return;
      end if;
    end if;
  end if;

  -- Program budget. Exhausting it pauses the program, so later orders stop
  -- accruing instead of quietly overspending.
  if v_program.budget_cap is not null then
    select coalesce(sum(amount), 0) into v_accrued
    from events.affiliate_commissions
    where program_id = v_program.id and state <> 'reversed';
    if v_accrued + v_amount > v_program.budget_cap then
      v_amount := greatest(v_program.budget_cap - v_accrued, 0);
      update events.affiliate_programs set status = 'paused' where id = v_program.id;
      if v_amount <= 0 then
        return query select false, null::uuid, 0::numeric, 'budget_exhausted'::text;
        return;
      end if;
    end if;
  end if;

  insert into events.affiliate_commissions (
    project_id, program_id, enrolment_id, affiliate_id, order_id,
    source, base_amount, rate_model, rate_value, amount, state
  ) values (
    v_program.project_id, v_program.id, v_enrol.id, v_enrol.affiliate_id, p_order_id,
    coalesce(v_source, 'link'), v_base, v_rate_model, coalesce(v_rate_value, 0),
    v_amount, 'pending'
  )
  on conflict (order_id) do nothing
  returning id into v_commission_id;

  -- Lost a concurrent race: the other transaction's row is the answer.
  if v_commission_id is null then
    select id, amount into v_commission_id, v_amount
    from events.affiliate_commissions where order_id = p_order_id;
    return query select true, v_commission_id, v_amount, 'already_attributed'::text;
    return;
  end if;

  return query select true, v_commission_id, v_amount, null::text;
end;
$$;
grant execute on function events.attribute_affiliate_order(uuid, text, text) to anon, authenticated;

-- 2. Developer API and webhooks -----------------------------------------------
-- As in 20261108170000, plus `lines`: every order's tickets, one entry unless it mixes them. unit_price is then an average.
create or replace function events.api_order_json(o events.event_orders)
returns jsonb
language sql
stable
security definer
set search_path = events, public
as $$
  select jsonb_build_object(
    'object', 'order',
    'id', o.id,
    'event_id', o.event_id,
    'ticket_code', events.api_ticket_code(o.id),
    'status', events.api_order_status(o.status, o.total, o.refunded_total, o.cancelled_at),
    'buyer', jsonb_build_object('name', o.buyer_name, 'email', o.buyer_email),
    'ticket_name', o.ticket_name,
    'quantity', o.quantity,
    'unit_price', o.ticket_price,
    'lines', coalesce(
      (select jsonb_agg(jsonb_build_object('ticket_id', l.val->>'ticketId', 'ticket_name', l.val->>'name',
                'quantity', (l.val->>'qty')::integer, 'unit_price', (l.val->>'unit')::numeric) order by l.n)
         from jsonb_array_elements(case when jsonb_typeof(o.metadata->'lines') = 'array' then o.metadata->'lines' end) with ordinality l(val, n)),
      jsonb_build_array(jsonb_build_object('ticket_id', nullif(o.metadata->>'tierId', ''), 'ticket_name', o.ticket_name,
        'quantity', o.quantity, 'unit_price', o.ticket_price))),
    'total', o.total,
    'refunded_total', o.refunded_total,
    'currency', coalesce(
      (select lower(nullif(e.metadata #>> '{payments,currency}', '')) from events.events e where e.id = o.event_id),
      'usd'
    ),
    'payment_intent', o.stripe_payment_intent_id,
    'cancelled_at', o.cancelled_at,
    'created_at', o.created_at,
    'updated_at', coalesce(o.updated_at, o.created_at)
  );
$$;
revoke all on function events.api_order_json(events.event_orders) from public, anon, authenticated;

-- @down
create or replace function events.attribute_affiliate_order(
  p_order_id uuid,
  p_ref text default null,
  p_code text default null
)
returns table (ok boolean, commission_id uuid, amount numeric, reason text)
language plpgsql
security definer
set search_path = events, public
as $$
#variable_conflict use_column
declare
  v_order events.event_orders%rowtype;
  v_program events.affiliate_programs%rowtype;
  v_enrol events.affiliate_enrolments%rowtype;
  v_tier events.affiliate_tiers%rowtype;
  v_affiliate events.affiliates%rowtype;
  v_ok boolean;
  v_enrolment_id uuid;
  v_program_id uuid;
  v_source text;
  v_reason text;
  v_base numeric(14, 2);
  v_rate_model text;
  v_rate_value numeric(14, 2);
  v_amount numeric(14, 2);
  v_type_rate numeric(14, 2);
  v_accrued numeric(14, 2);
  v_cap numeric(14, 2);
  v_commission_id uuid;
  v_discount numeric(14, 2);
  v_addons numeric(14, 2);
begin
  if p_order_id is null then
    return query select false, null::uuid, 0::numeric, 'no_order'::text;
    return;
  end if;

  -- Idempotency first: a retry must never create a second commission.
  select id, amount into v_commission_id, v_amount
  from events.affiliate_commissions where order_id = p_order_id;
  if v_commission_id is not null then
    return query select true, v_commission_id, v_amount, 'already_attributed'::text;
    return;
  end if;

  select * into v_order from events.event_orders where id = p_order_id;
  if v_order.id is null then
    return query select false, null::uuid, 0::numeric, 'no_order'::text;
    return;
  end if;

  select r.ok, r.enrolment_id, r.program_id, r.source, r.reason
  into v_ok, v_enrolment_id, v_program_id, v_source, v_reason
  from events.public_affiliate_ref(v_order.event_id, p_ref, p_code) r;

  if not coalesce(v_ok, false) then
    return query select false, null::uuid, 0::numeric, coalesce(v_reason, 'invalid');
    return;
  end if;

  select * into v_enrol from events.affiliate_enrolments where id = v_enrolment_id;
  select * into v_program from events.affiliate_programs where id = v_program_id;
  select * into v_affiliate from events.affiliates where id = v_enrol.affiliate_id;

  -- Self-referral: an affiliate must not earn on their own purchase.
  if coalesce(v_affiliate.email, '') <> ''
     and lower(v_affiliate.email) = lower(coalesce(v_order.buyer_email, '')) then
    return query select false, null::uuid, 0::numeric, 'self_referral'::text;
    return;
  end if;

  -- Eligibility gates from the program's rules bag.
  -- buy_ticket() records discounts under metadata.discount and metadata.group; a group's is shared across its orders.
  v_discount := coalesce((v_order.metadata #>> '{discount,amount}')::numeric, 0)
    + coalesce((v_order.metadata #>> '{group,amount}')::numeric, 0);
  v_discount := v_discount / greatest(coalesce((v_order.metadata #>> '{group,size}')::numeric, 1), 1);
  v_addons := coalesce((v_order.metadata ->> 'addonsTotal')::numeric, 0);

  if coalesce((v_program.rules ->> 'excludeFreeTickets')::boolean, false)
     and coalesce(v_order.ticket_price, 0) <= 0 then
    return query select false, null::uuid, 0::numeric, 'free_ticket'::text;
    return;
  end if;

  if coalesce((v_program.rules ->> 'excludeDiscountedOrders')::boolean, false)
     and v_discount > 0 then
    return query select false, null::uuid, 0::numeric, 'discounted'::text;
    return;
  end if;

  if v_program.rules ? 'excludedTicketTypes'
     and exists (
       select 1
       from jsonb_array_elements_text(v_program.rules -> 'excludedTicketTypes') x
       where x = v_order.ticket_name
     ) then
    return query select false, null::uuid, 0::numeric, 'excluded_ticket_type'::text;
    return;
  end if;

  if coalesce(v_order.total, 0)
     < coalesce((v_program.rules ->> 'minOrderValue')::numeric, 0) then
    return query select false, null::uuid, 0::numeric, 'below_minimum'::text;
    return;
  end if;

  -- Commission base. Default: post-discount, tickets only — never pay a
  -- percentage of money that was discounted away, and never on add-ons.
  v_base := coalesce(v_order.ticket_price, 0) * greatest(coalesce(v_order.quantity, 1), 1);
  if v_program.commission_base = 'tickets_addons' then
    v_base := v_base + v_addons;
  end if;
  if v_program.discount_handling = 'post' then
    v_base := greatest(v_base - v_discount, 0);
  end if;

  -- Rate: the enrolment override, else the tier, else there is nothing to pay.
  select * into v_tier from events.affiliate_tiers
  where id = v_enrol.tier_id and deleted_at is null;

  v_rate_model := coalesce(v_enrol.rate_model, v_tier.rate_model);
  v_rate_value := coalesce(v_enrol.rate_value, v_tier.rate_value);

  if v_rate_model is null then
    return query select false, null::uuid, 0::numeric, 'no_rate'::text;
    return;
  end if;

  -- A per-ticket-type override replaces the rate VALUE, keeping the model as
  -- the unit (a percent stays a percent, a flat stays a flat).
  if v_tier.id is not null and v_tier.ticket_type_rates ? v_order.ticket_name then
    v_type_rate := (v_tier.ticket_type_rates ->> v_order.ticket_name)::numeric;
    if v_type_rate is not null then v_rate_value := v_type_rate; end if;
  end if;

  v_amount := case v_rate_model
    when 'percent' then round(v_base * coalesce(v_rate_value, 0) / 100.0, 2)
    when 'flat_per_ticket' then
      round(coalesce(v_rate_value, 0) * greatest(coalesce(v_order.quantity, 1), 1), 2)
    when 'flat_per_order' then round(coalesce(v_rate_value, 0), 2)
    else 0
  end;

  -- A percent commission can never exceed the base it came from.
  if v_rate_model = 'percent' then
    v_amount := least(v_amount, v_base);
  end if;

  if v_amount <= 0 then
    return query select false, null::uuid, 0::numeric, 'zero_amount'::text;
    return;
  end if;

  -- Per-affiliate ceiling inside this program: trim to what's left, refuse when
  -- nothing is.
  v_cap := coalesce(v_enrol.cap, v_program.affiliate_cap);
  if v_cap is not null then
    select coalesce(sum(amount), 0) into v_accrued
    from events.affiliate_commissions
    where enrolment_id = v_enrol.id and state <> 'reversed';
    if v_accrued + v_amount > v_cap then
      v_amount := greatest(v_cap - v_accrued, 0);
      if v_amount <= 0 then
        return query select false, null::uuid, 0::numeric, 'affiliate_cap'::text;
        return;
      end if;
    end if;
  end if;

  -- Program budget. Exhausting it pauses the program, so later orders stop
  -- accruing instead of quietly overspending.
  if v_program.budget_cap is not null then
    select coalesce(sum(amount), 0) into v_accrued
    from events.affiliate_commissions
    where program_id = v_program.id and state <> 'reversed';
    if v_accrued + v_amount > v_program.budget_cap then
      v_amount := greatest(v_program.budget_cap - v_accrued, 0);
      update events.affiliate_programs set status = 'paused' where id = v_program.id;
      if v_amount <= 0 then
        return query select false, null::uuid, 0::numeric, 'budget_exhausted'::text;
        return;
      end if;
    end if;
  end if;

  insert into events.affiliate_commissions (
    project_id, program_id, enrolment_id, affiliate_id, order_id,
    source, base_amount, rate_model, rate_value, amount, state
  ) values (
    v_program.project_id, v_program.id, v_enrol.id, v_enrol.affiliate_id, p_order_id,
    coalesce(v_source, 'link'), v_base, v_rate_model, coalesce(v_rate_value, 0),
    v_amount, 'pending'
  )
  on conflict (order_id) do nothing
  returning id into v_commission_id;

  -- Lost a concurrent race: the other transaction's row is the answer.
  if v_commission_id is null then
    select id, amount into v_commission_id, v_amount
    from events.affiliate_commissions where order_id = p_order_id;
    return query select true, v_commission_id, v_amount, 'already_attributed'::text;
    return;
  end if;

  return query select true, v_commission_id, v_amount, null::text;
end;
$$;
grant execute on function events.attribute_affiliate_order(uuid, text, text) to anon, authenticated;

create or replace function events.api_order_json(o events.event_orders)
returns jsonb
language sql
stable
security definer
set search_path = events, public
as $$
  select jsonb_build_object(
    'object', 'order',
    'id', o.id,
    'event_id', o.event_id,
    'ticket_code', events.api_ticket_code(o.id),
    'status', events.api_order_status(o.status, o.total, o.refunded_total, o.cancelled_at),
    'buyer', jsonb_build_object('name', o.buyer_name, 'email', o.buyer_email),
    'ticket_name', o.ticket_name,
    'quantity', o.quantity,
    'unit_price', o.ticket_price,
    'total', o.total,
    'refunded_total', o.refunded_total,
    'currency', coalesce(
      (select lower(nullif(e.metadata #>> '{payments,currency}', '')) from events.events e where e.id = o.event_id),
      'usd'
    ),
    'payment_intent', o.stripe_payment_intent_id,
    'cancelled_at', o.cancelled_at,
    'created_at', o.created_at,
    'updated_at', coalesce(o.updated_at, o.created_at)
  );
$$;
revoke all on function events.api_order_json(events.event_orders) from public, anon, authenticated;

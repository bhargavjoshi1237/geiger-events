-- @up
-- Moves tables and functions onto the standard project access rules.

-- A project without an organisation belongs to its creator, as the suite's own is_project_member() has it.
create or replace function events.can_access_project(target uuid)
returns boolean language sql stable security definer set search_path = public, events, auth as $$
  select exists (
    select 1
    from public.projects p
    where p.id = target
      and auth.uid() is not null
      and (p.created_by = auth.uid() or (p.organization_id is not null and public.is_org_member(p.organization_id)))
  );
$$;

create or replace function events.require_project_access(p_project uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not coalesce(events.can_access_project(p_project), false) then
    raise exception 'Project access denied' using errcode = '42501';
  end if;
end;
$$;
revoke all on function events.require_project_access(uuid) from public, anon, authenticated;

-- 1. Table policies -------------------------------------------------------------
-- Rows saved without a project take it from their parent, or their owners would lose sight of them.
update events.order_refunds c set project_id = p.project_id from events.event_orders p where c.project_id is null and p.id = c.order_id and p.project_id is not null;
update events.order_events c set project_id = p.project_id from events.event_orders p where c.project_id is null and p.id = c.order_id and p.project_id is not null;
update events.order_disputes c set project_id = p.project_id from events.event_orders p where c.project_id is null and p.id = c.order_id and p.project_id is not null;
update events.ticket_question_answers c set project_id = p.project_id from events.events p where c.project_id is null and p.id = c.event_id and p.project_id is not null;
update events.inventory_allocations c set project_id = p.project_id from events.inventory_items p where c.project_id is null and p.id = c.item_id and p.project_id is not null;
update events.inventory_movements c set project_id = p.project_id from events.inventory_items p where c.project_id is null and p.id = c.item_id and p.project_id is not null;
update events.inventory_redemptions c set project_id = p.project_id from events.inventory_items p where c.project_id is null and p.id = c.item_id and p.project_id is not null;
update events.workflow_runs c set project_id = p.project_id from events.workflows p where c.project_id is null and p.id = c.workflow_id and p.project_id is not null;

drop policy if exists events_order_refunds_demo_all on events.order_refunds;
drop policy if exists order_refunds_member_all on events.order_refunds;
create policy order_refunds_member_all on events.order_refunds
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_order_events_demo_all on events.order_events;
drop policy if exists order_events_member_all on events.order_events;
create policy order_events_member_all on events.order_events
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_order_disputes_demo_all on events.order_disputes;
drop policy if exists order_disputes_member_all on events.order_disputes;
create policy order_disputes_member_all on events.order_disputes
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_ticket_questions_demo_all on events.ticket_questions;
drop policy if exists ticket_questions_member_all on events.ticket_questions;
create policy ticket_questions_member_all on events.ticket_questions
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_ticket_answers_demo_all on events.ticket_question_answers;
drop policy if exists ticket_question_answers_member_all on events.ticket_question_answers;
create policy ticket_question_answers_member_all on events.ticket_question_answers
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_items_demo_all on events.inventory_items;
drop policy if exists inventory_items_member_all on events.inventory_items;
create policy inventory_items_member_all on events.inventory_items
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_allocations_demo_all on events.inventory_allocations;
drop policy if exists inventory_allocations_member_all on events.inventory_allocations;
create policy inventory_allocations_member_all on events.inventory_allocations
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_movements_demo_all on events.inventory_movements;
drop policy if exists inventory_movements_member_all on events.inventory_movements;
create policy inventory_movements_member_all on events.inventory_movements
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_suppliers_demo_all on events.inventory_suppliers;
drop policy if exists inventory_suppliers_member_all on events.inventory_suppliers;
create policy inventory_suppliers_member_all on events.inventory_suppliers
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_pos_demo_all on events.inventory_purchase_orders;
drop policy if exists inventory_purchase_orders_member_all on events.inventory_purchase_orders;
create policy inventory_purchase_orders_member_all on events.inventory_purchase_orders
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_inventory_redemptions_demo_all on events.inventory_redemptions;
drop policy if exists inventory_redemptions_member_all on events.inventory_redemptions;
create policy inventory_redemptions_member_all on events.inventory_redemptions
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_campaigns_demo_all on events.campaigns;
drop policy if exists campaigns_member_all on events.campaigns;
create policy campaigns_member_all on events.campaigns
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_campaign_assets_demo_all on events.campaign_assets;
drop policy if exists campaign_assets_member_all on events.campaign_assets;
create policy campaign_assets_member_all on events.campaign_assets
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists events_campaign_settings_demo_all on events.campaign_settings;
drop policy if exists campaign_settings_member_all on events.campaign_settings;
create policy campaign_settings_member_all on events.campaign_settings
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

drop policy if exists workflow_runs_demo_all on events.workflow_runs;
drop policy if exists workflow_runs_member_all on events.workflow_runs;
create policy workflow_runs_member_all on events.workflow_runs
  for all to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

-- Room presence is only touched by the server.
drop policy if exists room_presence_demo_all on events.room_presence;

drop policy if exists role_grants_read on events.role_grants;
create policy role_grants_read on events.role_grants
  for select to authenticated using (deleted_at is null and events.can_access_project(project_id));

-- 2. Settings functions ---------------------------------------------------------
create or replace function events.venue_merge_meta(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_out jsonb;
begin
  select project_id into v_project from events.venues where id = p_id and deleted_at is null for update;
  if not found then
    return null;
  end if;
  perform events.require_project_access(v_project);
  update events.venues set metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
    where id = p_id returning metadata into v_out;
  return v_out;
end;
$$;
revoke all on function events.venue_merge_meta(uuid, jsonb) from public, anon;
grant execute on function events.venue_merge_meta(uuid, jsonb) to authenticated, service_role;

create or replace function events.event_wall_merge_meta(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_out jsonb;
begin
  select project_id into v_project from events.event_wall where id = p_id for update;
  if not found then
    return null;
  end if;
  perform events.require_project_access(v_project);
  update events.event_wall set metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
    where id = p_id returning metadata into v_out;
  return v_out;
end;
$$;
revoke all on function events.event_wall_merge_meta(uuid, jsonb) from public, anon;
grant execute on function events.event_wall_merge_meta(uuid, jsonb) to authenticated, service_role;

create or replace function events.series_merge_settings(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_out jsonb;
begin
  select project_id into v_project from events.event_series where id = p_id and deleted_at is null for update;
  if not found then
    return null;
  end if;
  perform events.require_project_access(v_project);
  update events.event_series set settings = coalesce(settings, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
    where id = p_id returning settings into v_out;
  return v_out;
end;
$$;
revoke all on function events.series_merge_settings(uuid, jsonb) from public, anon;
grant execute on function events.series_merge_settings(uuid, jsonb) to authenticated, service_role;

create or replace function events.checkin_settings_merge(p_project uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_config jsonb;
begin
  perform events.require_project_access(p_project);
  insert into events.checkin_settings as s (project_id, config)
    values (p_project, coalesce(p_patch, '{}'::jsonb))
  on conflict (project_id) do update
    set config = coalesce(s.config, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
  returning s.config into v_config;
  return v_config;
end;
$$;
revoke all on function events.checkin_settings_merge(uuid, jsonb) from public, anon;
grant execute on function events.checkin_settings_merge(uuid, jsonb) to authenticated, service_role;

create or replace function events.campaign_settings_merge(p_project uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_config jsonb;
begin
  perform events.require_project_access(p_project);
  insert into events.campaign_settings as s (project_id, config)
    values (p_project, coalesce(p_patch, '{}'::jsonb))
  on conflict (project_id) do update
    set config = coalesce(s.config, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
  returning s.config into v_config;
  return v_config;
end;
$$;
revoke all on function events.campaign_settings_merge(uuid, jsonb) from public, anon;
grant execute on function events.campaign_settings_merge(uuid, jsonb) to authenticated, service_role;

-- 3. Refunds and affiliate commissions ------------------------------------------
-- All three failed on every call: an output column shared its name with a table column.
create or replace function events.issue_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text default '',
  p_reason_code text default 'other',
  p_method text default 'original',
  p_actor text default ''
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

  -- Clamp so the running refunded total never exceeds the order total.
  v_amount := least(greatest(coalesce(p_amount, 0), 0), greatest(v_total - v_refunded, 0));
  if v_amount <= 0 then
    return query select false, null::uuid, v_refunded, v_total;
    return;
  end if;

  insert into events.order_refunds
    (order_id, event_id, project_id, amount, reason, reason_code, method, status)
  values
    (p_order_id, v_event, v_project, v_amount, coalesce(p_reason, ''),
     coalesce(p_reason_code, 'other'), coalesce(p_method, 'original'), 'Issued')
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
    'Refund issued' || case when coalesce(p_reason, '') <> '' then ' — ' || p_reason else '' end,
    v_amount, coalesce(p_actor, '')
  );

  return query select true, v_refund, v_refunded, v_total;
end;
$$;
revoke all on function events.issue_order_refund(uuid, numeric, text, text, text, text) from public, anon;
grant execute on function events.issue_order_refund(uuid, numeric, text, text, text, text) to authenticated, service_role;

create or replace function events.public_affiliate_ref(
  p_event_id uuid,
  p_ref text default null,
  p_code text default null
)
returns table (ok boolean, enrolment_id uuid, program_id uuid, source text, reason text)
language plpgsql
stable
security definer
set search_path = events, public
as $$
#variable_conflict use_column
declare
  v_program events.affiliate_programs%rowtype;
  v_enrol events.affiliate_enrolments%rowtype;
  v_source text;
  v_event_date date;
begin
  if p_event_id is null or (coalesce(p_ref, '') = '' and coalesce(p_code, '') = '') then
    return query select false, null::uuid, null::uuid, null::text, 'empty'::text;
    return;
  end if;

  select * into v_program
  from events.affiliate_programs
  where event_id = p_event_id and deleted_at is null;

  if v_program.id is null then
    return query select false, null::uuid, null::uuid, null::text, 'no_program'::text;
    return;
  end if;

  if v_program.status <> 'active' then
    return query select false, null::uuid, null::uuid, null::text, 'inactive'::text;
    return;
  end if;

  if v_program.starts_at is not null and now() < v_program.starts_at then
    return query select false, null::uuid, null::uuid, null::text, 'not_started'::text;
    return;
  end if;

  if v_program.ends_at is not null and now() > v_program.ends_at then
    return query select false, null::uuid, null::uuid, null::text, 'ended'::text;
    return;
  end if;

  if v_program.stop_at_event_start then
    select e.event_date into v_event_date from events.events e where e.id = p_event_id;
    if v_event_date is not null and current_date >= v_event_date then
      return query select false, null::uuid, null::uuid, null::text, 'ended'::text;
      return;
    end if;
  end if;

  -- A typed code beats the cookie: it is the more deliberate signal.
  if coalesce(p_code, '') <> '' then
    select * into v_enrol
    from events.affiliate_enrolments
    where program_id = v_program.id
      and deleted_at is null
      and lower(code) = lower(trim(p_code));
    v_source := 'code';
  end if;

  if v_enrol.id is null and coalesce(p_ref, '') <> '' then
    select * into v_enrol
    from events.affiliate_enrolments
    where program_id = v_program.id
      and deleted_at is null
      and lower(ref_slug) = lower(trim(p_ref));
    v_source := 'link';
  end if;

  if v_enrol.id is null then
    return query select false, null::uuid, null::uuid, null::text, 'invalid'::text;
    return;
  end if;

  if v_enrol.status <> 'active' then
    return query select false, null::uuid, null::uuid, null::text, 'suspended'::text;
    return;
  end if;

  return query select true, v_enrol.id, v_program.id, v_source, null::text;
end;
$$;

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

create or replace function events.reverse_affiliate_commission(
  p_order_id uuid,
  p_reason text default 'refunded'
)
returns boolean
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_updated integer;
begin
  perform events.require_project_access((select o.project_id from events.event_orders o where o.id = p_order_id));
  update events.affiliate_commissions
  set state = 'reversed',
      reversed_at = now(),
      reversal_reason = coalesce(p_reason, 'refunded')
  where order_id = p_order_id
    and state in ('pending', 'approved');
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;
revoke all on function events.reverse_affiliate_commission(uuid, text) from public, anon;
grant execute on function events.reverse_affiliate_commission(uuid, text) to authenticated, service_role;

create or replace function events.release_order_seats(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_count integer;
begin
  perform events.require_project_access((select o.project_id from events.event_orders o where o.id = p_order_id));
  update events.seat_assignments
    set released_at = now()
    where order_id = p_order_id and released_at is null;
  get diagnostics v_count = row_count;
  return coalesce(v_count, 0);
end;
$$;
revoke all on function events.release_order_seats(uuid) from public, anon;
grant execute on function events.release_order_seats(uuid) to authenticated, service_role;

create or replace function events.release_order_booths(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = events, public
as $$
declare
  v_count integer;
begin
  perform events.require_project_access((select o.project_id from events.event_orders o where o.id = p_order_id));
  update events.booth_assignments
    set released_at = now()
    where order_id = p_order_id and released_at is null;
  get diagnostics v_count = row_count;
  return coalesce(v_count, 0);
end;
$$;
revoke all on function events.release_order_booths(uuid) from public, anon;
grant execute on function events.release_order_booths(uuid) to authenticated, service_role;

-- 4. Helpers other functions call; nobody needs them directly --------------------
revoke all on function events.issue_subject(uuid, text, uuid) from public, anon, authenticated;
revoke all on function events.issue_entitled_units(events.inventory_allocations, jsonb) from public, anon, authenticated;
revoke all on function events.issue_period(events.inventory_allocations) from public, anon, authenticated;
revoke all on function events.issue_state(events.inventory_allocations, jsonb) from public, anon, authenticated;
revoke all on function events.add_ticket_buyer_to_chat(uuid, text, text) from public, anon, authenticated;
revoke all on function events.ensure_event_chat(uuid, text) from public, anon;
grant execute on function events.ensure_event_chat(uuid, text) to authenticated, service_role;

-- 5. Chat: members read their channels, only organisers change them directly ------
drop policy if exists chat_channels_access on events.chat_channels;
drop policy if exists chat_channels_organiser on events.chat_channels;
create policy chat_channels_organiser on events.chat_channels
  for all to authenticated
  using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
drop policy if exists chat_channels_member_read on events.chat_channels;
create policy chat_channels_member_read on events.chat_channels
  for select to authenticated using (events.chat_channel_member(id));

drop policy if exists chat_participants_access on events.chat_participants;
drop policy if exists chat_participants_organiser on events.chat_participants;
create policy chat_participants_organiser on events.chat_participants
  for all to authenticated
  using (exists (
    select 1 from events.chat_channels c
    where c.id = chat_participants.channel_id and events.can_access_project(c.project_id)
  ))
  with check (exists (
    select 1 from events.chat_channels c
    where c.id = chat_participants.channel_id and events.can_access_project(c.project_id)
  ));
drop policy if exists chat_participants_member_read on events.chat_participants;
create policy chat_participants_member_read on events.chat_participants
  for select to authenticated using (events.chat_channel_member(channel_id));

drop policy if exists chat_messages_access on events.chat_messages;
drop policy if exists chat_messages_organiser on events.chat_messages;
create policy chat_messages_organiser on events.chat_messages
  for all to authenticated
  using (exists (
    select 1 from events.chat_channels c
    where c.id = chat_messages.channel_id and events.can_access_project(c.project_id)
  ))
  with check (exists (
    select 1 from events.chat_channels c
    where c.id = chat_messages.channel_id and events.can_access_project(c.project_id)
  ));
drop policy if exists chat_messages_member_read on events.chat_messages;
create policy chat_messages_member_read on events.chat_messages
  for select to authenticated using (events.chat_channel_member(channel_id));

-- 6. Uploaded badge, wall and poster images: only the project's own people ----------
drop policy if exists "Products badge asset insert" on storage.objects;
create policy "Products badge asset insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'badges'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products badge asset update" on storage.objects;
create policy "Products badge asset update" on storage.objects for update to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'badges'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  )
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'badges'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products badge asset delete" on storage.objects;
create policy "Products badge asset delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'badges'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );

drop policy if exists "Products wall asset insert" on storage.objects;
create policy "Products wall asset insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'walls'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products wall asset update" on storage.objects;
create policy "Products wall asset update" on storage.objects for update to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'walls'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  )
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'walls'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products wall asset delete" on storage.objects;
create policy "Products wall asset delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'walls'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );

drop policy if exists "Products membership poster insert" on storage.objects;
create policy "Products membership poster insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'memberships'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products membership poster update" on storage.objects;
create policy "Products membership poster update" on storage.objects for update to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'memberships'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  )
  with check (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'memberships'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );
drop policy if exists "Products membership poster delete" on storage.objects;
create policy "Products membership poster delete" on storage.objects for delete to authenticated
  using (
    bucket_id = 'products'
    and (storage.foldername(name))[1] = 'memberships'
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2] and events.can_access_project(p.id)
    )
  );

-- @down
-- Earlier policies and functions are not restored on purpose; roll forward instead.
select 1;

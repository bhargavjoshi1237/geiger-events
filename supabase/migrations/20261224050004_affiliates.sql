-- @up
-- What affiliates are owed, per currency. Refunds take commission back by themselves, payouts settle only once they're marked as sent.
alter table events.affiliate_commissions add column if not exists currency text;
alter table events.affiliate_commissions add column if not exists gross_amount numeric(14, 2);
alter table events.affiliate_commissions add column if not exists owed_back numeric(14, 2) not null default 0;
alter table events.affiliate_commissions add column if not exists recovered numeric(14, 2) not null default 0;
alter table events.affiliate_commissions add column if not exists recover_payout_id uuid;
alter table events.affiliate_payouts add column if not exists currency text;
create index if not exists affiliate_commissions_payout_idx on events.affiliate_commissions (payout_id) where payout_id is not null;
create index if not exists affiliate_commissions_recover_idx on events.affiliate_commissions (recover_payout_id) where recover_payout_id is not null;
create index if not exists affiliate_commissions_enrolment_idx on events.affiliate_commissions (enrolment_id, created_at desc);

-- Currencies without cents keep whole amounts.
create or replace function events.affiliate_round(p_amount numeric, p_currency text)
returns numeric language sql immutable set search_path = ''
as $$
  select round(p_amount, case when lower(p_currency) = any (array['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','vuv','xaf','xof','xpf']) then 0 else 2 end);
$$;

update events.affiliate_commissions c set gross_amount = c.amount where c.gross_amount is null;
update events.affiliate_commissions c
   set currency = coalesce((select lower(coalesce(nullif(o.metadata ->> 'currency', ''), nullif(e.metadata #>> '{payments,currency}', ''), 'usd'))
                              from events.event_orders o left join events.events e on e.id = o.event_id where o.id = c.order_id), 'usd')
 where c.currency is null;
update events.affiliate_payouts p
   set currency = coalesce((select c.currency from events.affiliate_commissions c where c.payout_id = p.id group by c.currency order by count(*) desc limit 1), 'usd')
 where p.currency is null;
alter table events.affiliate_commissions alter column currency set default 'usd', alter column currency set not null;
alter table events.affiliate_payouts alter column currency set default 'usd', alter column currency set not null;

-- 1. A new commission takes its order's currency and remembers what it was before any refund ------------------------
create or replace function events.affiliate_commission_facts()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select lower(coalesce(nullif(o.metadata ->> 'currency', ''), nullif(e.metadata #>> '{payments,currency}', ''), 'usd')) into new.currency
    from events.event_orders o left join events.events e on e.id = o.event_id where o.id = new.order_id;
  new.currency := coalesce(new.currency, 'usd');
  new.amount := events.affiliate_round(new.amount, new.currency);
  new.gross_amount := new.amount;
  return new;
end;
$$;
drop trigger if exists affiliate_commission_facts on events.affiliate_commissions;
create trigger affiliate_commission_facts before insert on events.affiliate_commissions for each row execute function events.affiliate_commission_facts();

-- 2. Refunds -------------------------------------------------------------------------------------------------------
-- A draft payout adds up what is in it, less what earlier refunds took back.
create or replace function events.affiliate_payout_refresh(p_payout uuid)
returns void language sql security definer set search_path = ''
as $$
  update events.affiliate_payouts p
     set amount = greatest(0, coalesce((select sum(c.amount) from events.affiliate_commissions c where c.payout_id = p.id and c.state in ('approved', 'paid')), 0)
                            - coalesce((select sum(c.owed_back - c.recovered) from events.affiliate_commissions c where c.recover_payout_id = p.id), 0))
   where p.id = p_payout and p.state = 'draft';
$$;

-- Brings one order's commission in line with what is left of the order. Paid commission can't change, so the difference is owed back.
create or replace function events.affiliate_settle(p_order uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  c events.affiliate_commissions;
  o events.event_orders;
  v_due numeric;
begin
  select * into c from events.affiliate_commissions x where x.order_id = p_order for update;
  if not found then return; end if;
  select * into o from events.event_orders x where x.id = p_order;
  v_due := case
    when events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total) then 0
    when coalesce(o.total, 0) > 0 then events.affiliate_round(c.gross_amount * (1 - least(coalesce(o.refunded_total, 0), o.total) / o.total), c.currency)
    else c.gross_amount end;
  if c.state = 'paid' then
    update events.affiliate_commissions set owed_back = greatest(c.amount - v_due, 0) where id = c.id;
  elsif c.state = 'reversed' then
    if c.reversal_reason in ('refunded', 'cancelled') and v_due > 0 then
      update events.affiliate_commissions set state = 'pending', amount = v_due, approved_at = null, approved_by = null, reversed_at = null, reversal_reason = null where id = c.id;
    end if;
  elsif v_due <= 0 then
    update events.affiliate_commissions
       set state = 'reversed', reversed_at = now(), payout_id = null, reversal_reason = case when coalesce(o.refunded_total, 0) > 0 or o.status = 'refunded' then 'refunded' else 'cancelled' end
     where id = c.id;
  else
    update events.affiliate_commissions set amount = v_due where id = c.id;
  end if;
  if c.payout_id is not null then perform events.affiliate_payout_refresh(c.payout_id); end if;
  if c.recover_payout_id is not null then perform events.affiliate_payout_refresh(c.recover_payout_id); end if;
end;
$$;

create or replace function events.affiliate_order_changed()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform events.affiliate_settle(new.id);
  return null;
exception when others then
  -- A refund must never fail over a commission.
  raise warning 'affiliate commission for order % was not updated: %', new.id, sqlerrm;
  return null;
end;
$$;
drop trigger if exists affiliate_order_changed on events.event_orders;
create trigger affiliate_order_changed after update of status, cancelled_at, refunded_total, total on events.event_orders for each row
  when (old.status is distinct from new.status or old.cancelled_at is distinct from new.cancelled_at or old.refunded_total is distinct from new.refunded_total or old.total is distinct from new.total)
  execute function events.affiliate_order_changed();

-- Orders refunded before this existed.
do $$
declare v_order uuid;
begin
  for v_order in
    select c.order_id from events.affiliate_commissions c join events.event_orders o on o.id = c.order_id
     where c.state <> 'reversed' and (coalesce(o.refunded_total, 0) > 0 or events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total))
  loop
    perform events.affiliate_settle(v_order);
  end loop;
end;
$$;

-- 3. Approving, turning down and paying. The server calls these after checking the person's permission ----------------
create or replace function events.review_affiliate_commissions(p_project uuid, p_ids uuid[], p_action text, p_actor uuid default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  c record;
  v_count integer := 0;
begin
  for c in select x.id, x.order_id, x.state, x.payout_id, x.reversal_reason from events.affiliate_commissions x where x.project_id = p_project and x.id = any (p_ids) order by x.id for update loop
    if p_action = 'approve' and c.state = 'pending' then
      update events.affiliate_commissions set state = 'approved', approved_at = now(), approved_by = p_actor where id = c.id;
    elsif p_action = 'reverse' and c.state in ('pending', 'approved') then
      update events.affiliate_commissions set state = 'reversed', reversed_at = now(), reversal_reason = 'manual', payout_id = null where id = c.id;
      if c.payout_id is not null then perform events.affiliate_payout_refresh(c.payout_id); end if;
    elsif p_action = 'restore' and c.state = 'reversed' and c.reversal_reason not in ('refunded', 'cancelled') then
      update events.affiliate_commissions set state = 'pending', reversed_at = null, reversal_reason = null, approved_at = null, approved_by = null where id = c.id;
      perform events.affiliate_settle(c.order_id);
    else
      continue;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Collects one affiliate's approved commission in one currency into a draft. Nothing counts as paid until the draft is marked as sent.
create or replace function events.create_affiliate_payout(p_project uuid, p_affiliate uuid, p_currency text, p_method text default '', p_reference text default '', p_notes text default '', p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_currency text := lower(btrim(coalesce(p_currency, '')));
  v_ids uuid[];
  v_back uuid[];
  v_sum numeric;
  v_owed numeric;
  v_from timestamptz;
  v_to timestamptz;
  v_id uuid;
begin
  -- Two clicks at once wait for each other here, so nothing is collected twice.
  perform 1 from events.affiliates a where a.id = p_affiliate and a.project_id = p_project for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  select array_agg(c.id), coalesce(sum(c.amount), 0), min(c.created_at), max(c.created_at) into v_ids, v_sum, v_from, v_to
    from events.affiliate_commissions c where c.project_id = p_project and c.affiliate_id = p_affiliate and c.currency = v_currency and c.state = 'approved' and c.payout_id is null;
  if v_ids is null then return jsonb_build_object('error', 'nothing_approved'); end if;
  select array_agg(c.id), coalesce(sum(c.owed_back - c.recovered), 0) into v_back, v_owed
    from events.affiliate_commissions c left join events.affiliate_payouts r on r.id = c.recover_payout_id
   where c.project_id = p_project and c.affiliate_id = p_affiliate and c.currency = v_currency and c.owed_back > c.recovered and (r.id is null or r.state <> 'draft' or r.deleted_at is not null);
  if v_sum - v_owed <= 0 then return jsonb_build_object('error', 'nothing_due', 'owed_back', v_owed, 'approved', v_sum); end if;
  insert into events.affiliate_payouts (project_id, affiliate_id, currency, amount, method, reference, notes, state, period_start, period_end, created_by)
    values (p_project, p_affiliate, v_currency, v_sum - v_owed, coalesce(nullif(btrim(p_method), ''), 'manual'), btrim(coalesce(p_reference, '')), btrim(coalesce(p_notes, '')), 'draft', v_from, v_to, p_actor)
    returning id into v_id;
  update events.affiliate_commissions set payout_id = v_id where id = any (v_ids);
  if v_back is not null then update events.affiliate_commissions set recover_payout_id = v_id where id = any (v_back); end if;
  return jsonb_build_object('id', v_id, 'amount', v_sum - v_owed, 'currency', v_currency);
end;
$$;

-- p_state: 'sent' settles the draft, 'failed' says the money never arrived, 'removed' throws a draft or a failed payout away.
create or replace function events.set_affiliate_payout(p_project uuid, p_payout uuid, p_state text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v events.affiliate_payouts;
  v_taken jsonb;
  v_order uuid;
  v_orders uuid[];
begin
  select * into v from events.affiliate_payouts p where p.id = p_payout and p.project_id = p_project and p.deleted_at is null for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;

  if p_state = 'sent' and v.state = 'draft' then
    perform events.affiliate_payout_refresh(v.id);
    select p.amount into v.amount from events.affiliate_payouts p where p.id = v.id;
    if v.amount <= 0 then return jsonb_build_object('error', 'nothing_due'); end if;
    select coalesce(jsonb_object_agg(c.id::text, c.owed_back - c.recovered), '{}'::jsonb) into v_taken from events.affiliate_commissions c where c.recover_payout_id = v.id and c.owed_back > c.recovered;
    update events.affiliate_commissions set recovered = owed_back where recover_payout_id = v.id;
    update events.affiliate_commissions set state = 'paid' where payout_id = v.id and state = 'approved';
    update events.affiliate_payouts set state = 'sent', sent_at = now(), metadata = metadata || jsonb_build_object('recovered', v_taken) where id = v.id;
    return jsonb_build_object('id', v.id, 'state', 'sent', 'amount', v.amount, 'currency', v.currency, 'affiliate_id', v.affiliate_id);
  end if;

  if (p_state = 'failed' and v.state in ('draft', 'sent')) or (p_state = 'removed' and v.state in ('draft', 'failed')) then
    if v.state = 'sent' and exists (select 1 from events.affiliate_commissions c where c.payout_id = v.id and c.recovered > 0) then
      return jsonb_build_object('error', 'already_recovered');
    end if;
    update events.affiliate_commissions c set recovered = greatest(0, c.recovered - (v.metadata -> 'recovered' ->> c.id::text)::numeric)
      where v.state = 'sent' and v.metadata -> 'recovered' ? c.id::text;
    update events.affiliate_commissions set recover_payout_id = null where recover_payout_id = v.id;
    select array_agg(c.order_id) into v_orders from events.affiliate_commissions c where c.payout_id = v.id;
    update events.affiliate_commissions set state = 'approved', payout_id = null, owed_back = 0 where payout_id = v.id and state in ('approved', 'paid');
    update events.affiliate_payouts set state = case when p_state = 'failed' then 'failed' else state end, deleted_at = case when p_state = 'removed' then now() end, metadata = metadata - 'recovered' where id = v.id;
    foreach v_order in array coalesce(v_orders, '{}'::uuid[]) loop perform events.affiliate_settle(v_order); end loop;
    return jsonb_build_object('id', v.id, 'state', p_state);
  end if;
  return jsonb_build_object('error', 'wrong_state', 'state', v.state);
end;
$$;

-- 4. Figures -------------------------------------------------------------------------------------------------------
-- Per affiliate and currency. `payable` is approved money that isn't in a draft, less what refunds took back.
create or replace function events.affiliate_balances(p_project uuid, p_affiliate uuid default null)
returns table (affiliate_id uuid, currency text, orders bigint, pending numeric, approved numeric, paid numeric, taken_back numeric, owed_back numeric, payable numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(p_project)) then return; end if;
  return query
    select c.affiliate_id, c.currency, count(*) filter (where c.state <> 'reversed'),
           coalesce(sum(c.amount) filter (where c.state = 'pending'), 0), coalesce(sum(c.amount) filter (where c.state = 'approved'), 0),
           coalesce(sum(c.amount) filter (where c.state = 'paid'), 0),
           coalesce(sum(c.gross_amount) filter (where c.state = 'reversed'), 0) + coalesce(sum(c.gross_amount - c.amount) filter (where c.state <> 'reversed'), 0) + sum(c.owed_back),
           sum(c.owed_back - c.recovered),
           coalesce(sum(c.amount) filter (where c.state = 'approved' and c.payout_id is null), 0) - coalesce(sum(c.owed_back - c.recovered) filter (where r.id is null), 0)
      from events.affiliate_commissions c
      left join events.affiliate_payouts r on r.id = c.recover_payout_id and r.state = 'draft' and r.deleted_at is null
     where c.project_id = p_project and (p_affiliate is null or c.affiliate_id = p_affiliate)
     group by c.affiliate_id, c.currency;
end;
$$;

-- Per tracked link: visits, and the orders and commission it brought. A link with no sale has no currency.
create or replace function events.affiliate_link_figures(p_project uuid, p_program uuid default null, p_affiliate uuid default null)
returns table (enrolment_id uuid, clicks bigint, currency text, orders bigint, earned numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(p_project)) then return; end if;
  return query
    select en.id, (select count(*) from events.affiliate_clicks k where k.enrolment_id = en.id), c.currency, count(c.id), coalesce(sum(c.amount - c.owed_back), 0)
      from events.affiliate_enrolments en
      join events.affiliate_programs pr on pr.id = en.program_id and pr.project_id = p_project and pr.deleted_at is null
      left join events.affiliate_commissions c on c.enrolment_id = en.id and c.state <> 'reversed'
     where en.deleted_at is null and (p_program is null or pr.id = p_program) and (p_affiliate is null or en.affiliate_id = p_affiliate)
     group by en.id, c.currency;
end;
$$;

-- 5. Tiers -----------------------------------------------------------------------------------------------------------
-- Moves affiliates to the highest tier their recent sales reach, where the program does that by itself.
create or replace function events.refresh_affiliate_tiers(p_program uuid default null, p_enrolment uuid default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  v_count integer := 0;
begin
  for v in
    select en.id, en.tier_id, t.id as next_id
      from events.affiliate_enrolments en
      join events.affiliate_programs pr on pr.id = en.program_id and pr.auto_tiers and pr.deleted_at is null
      cross join lateral (
        select count(*) as sales, coalesce(sum(c.base_amount), 0) as revenue from events.affiliate_commissions c
         where c.enrolment_id = en.id and c.state <> 'reversed' and c.created_at > now() - make_interval(days => greatest(1, coalesce(pr.auto_tier_window_days, 90)))) s
      join lateral (
        select x.id from events.affiliate_tiers x
         where x.program_id = pr.id and x.deleted_at is null and x.threshold_sales <= s.sales and x.threshold_revenue <= s.revenue
         order by x.threshold_sales desc, x.threshold_revenue desc, x.rank desc limit 1) t on true
     where en.deleted_at is null and not coalesce(en.tier_locked, false) and (p_program is null or pr.id = p_program) and (p_enrolment is null or en.id = p_enrolment)
       and t.id is distinct from en.tier_id
  loop
    update events.affiliate_enrolments set tier_id = v.next_id where id = v.id;
    insert into events.affiliate_tier_changes (enrolment_id, from_tier_id, to_tier_id, reason) values (v.id, v.tier_id, v.next_id, 'auto');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function events.affiliate_commission_added()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform events.refresh_affiliate_tiers(null, new.enrolment_id);
  return null;
end;
$$;
drop trigger if exists affiliate_commission_added on events.affiliate_commissions;
create trigger affiliate_commission_added after insert on events.affiliate_commissions for each row execute function events.affiliate_commission_added();

-- 6. Links -----------------------------------------------------------------------------------------------------------
-- A visit on a tracked link, sent by the server. The same visitor counts once in half an hour.
create or replace function events.record_affiliate_click(p_event uuid, p_ref text, p_visitor text, p_agent text default '', p_landing text default '', p_referrer text default '')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_enrolment uuid;
  v_days integer;
begin
  select r.enrolment_id, pr.attribution_window_days into v_enrolment, v_days
    from events.public_affiliate_ref(p_event, p_ref, null) r join events.affiliate_programs pr on pr.id = r.program_id where r.ok;
  if v_enrolment is null then return jsonb_build_object('ok', false); end if;
  if not exists (select 1 from events.affiliate_clicks k where k.enrolment_id = v_enrolment and k.ip_hash = p_visitor and k.created_at > now() - interval '30 minutes') then
    insert into events.affiliate_clicks (enrolment_id, ip_hash, ua_hash, landing_url, referrer)
      values (v_enrolment, p_visitor, nullif(p_agent, ''), left(coalesce(p_landing, ''), 2048), left(coalesce(p_referrer, ''), 2048));
  end if;
  return jsonb_build_object('ok', true, 'window_days', least(365, greatest(1, coalesce(v_days, 30))));
end;
$$;

-- A paused or removed affiliate stops earning everywhere. Added to the function as it stands, so its other checks stay.
do $$
declare
  v_def text := pg_get_functiondef('events.public_affiliate_ref(uuid, text, text)'::regprocedure);
  v_new text;
begin
  if v_def like '%from events.affiliates a%' then return; end if;
  v_new := replace(v_def, 'if v_enrol.status <> ''active'' then',
    'if v_enrol.status <> ''active'' or not exists (select 1 from events.affiliates a where a.id = v_enrol.affiliate_id and a.deleted_at is null and a.status <> ''suspended'') then');
  if v_new = v_def then raise exception 'Could not add the paused check to events.public_affiliate_ref'; end if;
  execute v_new;
end;
$$;

revoke all on function events.affiliate_round(numeric, text), events.affiliate_commission_facts(), events.affiliate_payout_refresh(uuid), events.affiliate_settle(uuid), events.affiliate_order_changed(),
  events.review_affiliate_commissions(uuid, uuid[], text, uuid), events.create_affiliate_payout(uuid, uuid, text, text, text, text, uuid), events.set_affiliate_payout(uuid, uuid, text),
  events.affiliate_balances(uuid, uuid), events.affiliate_link_figures(uuid, uuid, uuid), events.refresh_affiliate_tiers(uuid, uuid), events.affiliate_commission_added(),
  events.record_affiliate_click(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function events.affiliate_balances(uuid, uuid), events.affiliate_link_figures(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function events.review_affiliate_commissions(uuid, uuid[], text, uuid), events.create_affiliate_payout(uuid, uuid, text, text, text, text, uuid), events.set_affiliate_payout(uuid, uuid, text),
  events.refresh_affiliate_tiers(uuid, uuid), events.record_affiliate_click(uuid, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_def text := pg_get_functiondef('events.public_affiliate_ref(uuid, text, text)'::regprocedure);
begin
  execute replace(v_def, ' or not exists (select 1 from events.affiliates a where a.id = v_enrol.affiliate_id and a.deleted_at is null and a.status <> ''suspended'')', '');
end;
$$;
drop trigger if exists affiliate_order_changed on events.event_orders;
drop trigger if exists affiliate_commission_added on events.affiliate_commissions;
drop trigger if exists affiliate_commission_facts on events.affiliate_commissions;
drop function if exists events.record_affiliate_click(uuid, text, text, text, text, text), events.affiliate_commission_added(), events.refresh_affiliate_tiers(uuid, uuid), events.affiliate_link_figures(uuid, uuid, uuid),
  events.affiliate_balances(uuid, uuid), events.set_affiliate_payout(uuid, uuid, text), events.create_affiliate_payout(uuid, uuid, text, text, text, text, uuid), events.review_affiliate_commissions(uuid, uuid[], text, uuid),
  events.affiliate_order_changed(), events.affiliate_settle(uuid), events.affiliate_payout_refresh(uuid), events.affiliate_commission_facts(), events.affiliate_round(numeric, text);
drop index if exists events.affiliate_commissions_enrolment_idx, events.affiliate_commissions_recover_idx, events.affiliate_commissions_payout_idx;
alter table events.affiliate_payouts drop column if exists currency;
alter table events.affiliate_commissions drop column if exists recover_payout_id, drop column if exists recovered, drop column if exists owed_back, drop column if exists gross_amount, drop column if exists currency;
notify pgrst, 'reload schema';

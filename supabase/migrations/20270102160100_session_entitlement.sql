-- Stock for "Entitled sessions" goes to the guests who took a place in one of those sessions on the event's agenda. Until now nothing told the desk who had.
-- Same function as in 20270101201200, with only the session part changed.
-- @up
create or replace function events.issue_entitled_units(p_alloc events.inventory_allocations, p_subject jsonb)
returns numeric
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_units numeric := greatest(1, coalesce((p_subject->>'units')::numeric, 1));
  v_per numeric := greatest(0, coalesce(p_alloc.qty_per_attendee, 1));
  v_tier text := coalesce(p_subject->>'tierId', '');
  v_ticket text := coalesce(p_subject->>'ticketName', '');
  v_email text := lower(coalesce(p_subject->>'email', ''));
  v_meta jsonb;
  v_entry jsonb;
  v_qty numeric;
  v_spec jsonb;
  v_filters jsonb;
  v_matched boolean;
  -- Set on an order that mixes ticket types: [{ ticketId, qty }].
  v_lines jsonb := case when jsonb_typeof(p_subject->'lines') = 'array' and jsonb_array_length(p_subject->'lines') > 0 then p_subject->'lines' end;
begin
  if p_subject is null or v_per <= 0 then
    return 0;
  end if;

  -- internal: no buyer link at all; only a walk-up issue can draw on it.
  if p_alloc.issuance = 'internal' then
    return 0;
  end if;

  if p_alloc.issuance = 'all' then
    return v_units * v_per;
  end if;

  if p_alloc.issuance = 'ticket' then
    -- Only the seats bought under one of these tickets count.
    if v_lines is not null then
      return v_per * (select coalesce(sum((l.val->>'qty')::numeric), 0) from jsonb_array_elements(v_lines) l(val)
                       where p_alloc.ticket_ids ? (l.val->>'ticketId'));
    end if;
    -- Prefer the stable tier id; fall back to the ticket NAME for orders placed
    -- before buy_ticket recorded tierId (a rename breaks only that fallback).
    if v_tier <> '' and p_alloc.ticket_ids ? v_tier then
      return v_units * v_per;
    end if;
    if v_ticket <> '' then
      select e.metadata into v_meta from events.events e where e.id = p_alloc.event_id;
      if exists (
        select 1
        from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
        where p_alloc.ticket_ids ? (t.val->>'id')
          and lower(btrim(coalesce(t.val->>'name', ''))) = lower(btrim(v_ticket))
      ) then
        return v_units * v_per;
      end if;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'addon' then
    if coalesce(p_alloc.purchasable_id, '') = '' then
      return 0;
    end if;
    select pa.val into v_entry
      from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
      where pa.val->>'id' = p_alloc.purchasable_id
      limit 1;
    if v_entry is null then
      return 0;
    end if;
    v_qty := greatest(0, coalesce((v_entry->>'quantity')::numeric, 0));
    -- Checkout charges an add-on once for each ticket in the order, so that many are handed out.
    return v_qty * v_units * v_per;
  end if;

  -- One for each person who has a place in any of these sessions, on the first order or registration under their email.
  if p_alloc.issuance = 'session' then
    v_email := btrim(v_email);
    if v_email <> '' and exists (
      select 1 from events.session_places p
      where p.event_id = p_alloc.event_id and p.email = v_email and p.status = 'going' and p_alloc.session_ids ? p.session_id::text
    ) and p_subject->>'id' = coalesce(
      (select o.id::text from events.event_orders o
        where o.event_id = p_alloc.event_id and lower(btrim(o.buyer_email)) = v_email and o.cancelled_at is null and coalesce(o.status, 'confirmed') <> 'cancelled'
        order by o.created_at, o.id limit 1),
      (select r.id::text from events.registrations r
        where r.event_id = p_alloc.event_id and lower(btrim(r.email)) = v_email and r.deleted_at is null and r.status not in ('Cancelled', 'Declined')
        order by r.created_at, r.id limit 1)
    ) then
      return v_per;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'audience' then
    v_spec := coalesce(p_alloc.audience, '{}'::jsonb);
    v_filters := coalesce(v_spec->'filters', '{}'::jsonb);

    -- Explicit exclusions always win.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'exclude', '[]'::jsonb)) x(val)
      where lower(x.val) = v_email
    ) then
      return 0;
    end if;
    -- Explicit inclusions always qualify.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'include', '[]'::jsonb)) i(val)
      where lower(i.val) = v_email
    ) then
      return v_units * v_per;
    end if;

    if coalesce(v_spec->>'mode', 'all') = 'all' then
      return v_units * v_per;
    end if;

    -- Fail closed on facets this function cannot evaluate.
    if jsonb_array_length(coalesce(v_filters->'tags', '[]'::jsonb)) > 0
       or coalesce(v_filters->>'segmentId', '') <> '' then
      return 0;
    end if;

    v_matched := true;
    if jsonb_array_length(coalesce(v_filters->'tickets', '[]'::jsonb)) > 0 then
      if v_lines is null then
        v_matched := v_matched and (v_tier <> '' and v_filters->'tickets' ? v_tier);
      else
        select coalesce(sum((l.val->>'qty')::numeric), 0) into v_units from jsonb_array_elements(v_lines) l(val)
          where v_filters->'tickets' ? (l.val->>'ticketId');
        v_matched := v_matched and v_units > 0;
      end if;
    end if;
    if jsonb_array_length(coalesce(v_filters->'purchasables', '[]'::jsonb)) > 0 then
      v_matched := v_matched and exists (
        select 1
        from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
        where v_filters->'purchasables' ? (pa.val->>'id')
      );
    end if;
    if v_matched then
      return v_units * v_per;
    end if;
    return 0;
  end if;

  return 0;
end;
$$;

notify pgrst, 'reload schema';

-- @down
create or replace function events.issue_entitled_units(p_alloc events.inventory_allocations, p_subject jsonb)
returns numeric
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_units numeric := greatest(1, coalesce((p_subject->>'units')::numeric, 1));
  v_per numeric := greatest(0, coalesce(p_alloc.qty_per_attendee, 1));
  v_tier text := coalesce(p_subject->>'tierId', '');
  v_ticket text := coalesce(p_subject->>'ticketName', '');
  v_email text := lower(coalesce(p_subject->>'email', ''));
  v_meta jsonb;
  v_entry jsonb;
  v_qty numeric;
  v_spec jsonb;
  v_filters jsonb;
  v_matched boolean;
  -- Set on an order that mixes ticket types: [{ ticketId, qty }].
  v_lines jsonb := case when jsonb_typeof(p_subject->'lines') = 'array' and jsonb_array_length(p_subject->'lines') > 0 then p_subject->'lines' end;
begin
  if p_subject is null or v_per <= 0 then
    return 0;
  end if;

  -- internal: no buyer link at all; only a walk-up issue can draw on it.
  if p_alloc.issuance = 'internal' then
    return 0;
  end if;

  if p_alloc.issuance = 'all' then
    return v_units * v_per;
  end if;

  if p_alloc.issuance = 'ticket' then
    -- Only the seats bought under one of these tickets count.
    if v_lines is not null then
      return v_per * (select coalesce(sum((l.val->>'qty')::numeric), 0) from jsonb_array_elements(v_lines) l(val)
                       where p_alloc.ticket_ids ? (l.val->>'ticketId'));
    end if;
    -- Prefer the stable tier id; fall back to the ticket NAME for orders placed
    -- before buy_ticket recorded tierId (a rename breaks only that fallback).
    if v_tier <> '' and p_alloc.ticket_ids ? v_tier then
      return v_units * v_per;
    end if;
    if v_ticket <> '' then
      select e.metadata into v_meta from events.events e where e.id = p_alloc.event_id;
      if exists (
        select 1
        from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
        where p_alloc.ticket_ids ? (t.val->>'id')
          and lower(btrim(coalesce(t.val->>'name', ''))) = lower(btrim(v_ticket))
      ) then
        return v_units * v_per;
      end if;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'addon' then
    if coalesce(p_alloc.purchasable_id, '') = '' then
      return 0;
    end if;
    select pa.val into v_entry
      from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
      where pa.val->>'id' = p_alloc.purchasable_id
      limit 1;
    if v_entry is null then
      return 0;
    end if;
    v_qty := greatest(0, coalesce((v_entry->>'quantity')::numeric, 0));
    -- Checkout charges an add-on once for each ticket in the order, so that many are handed out.
    return v_qty * v_units * v_per;
  end if;

  if p_alloc.issuance = 'session' then
    if exists (
      select 1
      from jsonb_array_elements_text(coalesce(p_subject->'sessions', '[]'::jsonb)) s(val)
      where p_alloc.session_ids ? s.val
    ) then
      return v_units * v_per;
    end if;
    return 0;
  end if;

  if p_alloc.issuance = 'audience' then
    v_spec := coalesce(p_alloc.audience, '{}'::jsonb);
    v_filters := coalesce(v_spec->'filters', '{}'::jsonb);

    -- Explicit exclusions always win.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'exclude', '[]'::jsonb)) x(val)
      where lower(x.val) = v_email
    ) then
      return 0;
    end if;
    -- Explicit inclusions always qualify.
    if v_email <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(v_spec->'include', '[]'::jsonb)) i(val)
      where lower(i.val) = v_email
    ) then
      return v_units * v_per;
    end if;

    if coalesce(v_spec->>'mode', 'all') = 'all' then
      return v_units * v_per;
    end if;

    -- Fail closed on facets this function cannot evaluate.
    if jsonb_array_length(coalesce(v_filters->'tags', '[]'::jsonb)) > 0
       or coalesce(v_filters->>'segmentId', '') <> '' then
      return 0;
    end if;

    v_matched := true;
    if jsonb_array_length(coalesce(v_filters->'tickets', '[]'::jsonb)) > 0 then
      if v_lines is null then
        v_matched := v_matched and (v_tier <> '' and v_filters->'tickets' ? v_tier);
      else
        select coalesce(sum((l.val->>'qty')::numeric), 0) into v_units from jsonb_array_elements(v_lines) l(val)
          where v_filters->'tickets' ? (l.val->>'ticketId');
        v_matched := v_matched and v_units > 0;
      end if;
    end if;
    if jsonb_array_length(coalesce(v_filters->'purchasables', '[]'::jsonb)) > 0 then
      v_matched := v_matched and exists (
        select 1
        from jsonb_array_elements(coalesce(p_subject->'purchasables', '[]'::jsonb)) pa(val)
        where v_filters->'purchasables' ? (pa.val->>'id')
      );
    end if;
    if v_matched then
      return v_units * v_per;
    end if;
    return 0;
  end if;

  return 0;
end;
$$;

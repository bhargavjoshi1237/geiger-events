-- @up
-- Events are read by their project's members. Everyone else goes through events.public_event and its neighbours.
-- Apply this after the app version that calls those functions is live.

-- 1. Direct reads are for members (events_member_all) ------------------------
drop policy if exists events_public_read on events.events;

-- 2. Sponsor enquiries --------------------------------------------------------
-- The insert rule looked at the events table as the visitor; it now asks this function instead.
create or replace function events.sponsor_form_open(p_event_id uuid, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = events, public
as $$
  select exists (
    select 1 from events.events e
    where e.id = p_event_id and e.project_id = p_project_id
      and e.deleted_at is null and e.visibility <> 'Private'
      and e.metadata#>'{sponsorshipPage,enabled}' = 'true'::jsonb
      and coalesce(e.metadata#>'{sponsorshipPage,formEnabled}' <> 'false'::jsonb, true)
  );
$$;
revoke all on function events.sponsor_form_open(uuid, uuid) from public;
grant execute on function events.sponsor_form_open(uuid, uuid) to anon, authenticated, service_role;

drop policy if exists sponsor_enquiries_public_insert on events.sponsor_enquiries;
create policy sponsor_enquiries_public_insert on events.sponsor_enquiries
  for insert to anon, authenticated
  with check (status = 'new' and sponsor_id is null and deleted_at is null and events.sponsor_form_open(event_id, project_id));

-- 3. The tickets of a page ----------------------------------------------------
-- Only for a page the caller can open: published and unlocked, or their own project's. A ticket type's code stays out.
create or replace function events.public_event_tickets(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select coalesce(jsonb_agg(
    ord.t || jsonb_build_object(
      'rules', case when ty.id is not null then jsonb_build_object(
        'refund', ty.config -> 'refund',
        'sales', ty.config -> 'sales',
        'visibility', coalesce(ty.config ->> 'visibility', 'public'),
        'onSaleAt', ty.config ->> 'onSaleAt',
        'accessCode', case when jsonb_typeof(ty.config -> 'accessCode') = 'object' then (ty.config -> 'accessCode') - 'code' end,
        'reservedSeating', ty.config -> 'reservedSeating',
        'minPerOrder', ty.config -> 'minPerOrder',
        'maxPerOrder', ty.config -> 'maxPerOrder'
      ) else '{}'::jsonb end,
      'questionIds', coalesce(ty.config -> 'questionIds', '[]'::jsonb)
    )
    order by ord.ordinality
  ), '[]'::jsonb)
  from events.events e
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(e.metadata -> 'tickets') = 'array' then e.metadata -> 'tickets' else '[]'::jsonb end
  ) with ordinality as ord(t, ordinality)
  left join events.ticketing_records ty
    on ty.id = nullif(ord.t ->> 'ticketTypeId', '')::uuid
   and ty.module = 'ticket_type' and ty.deleted_at is null
  where e.id = p_event_id and e.deleted_at is null
    and (
      (coalesce(e.status, 'Draft') <> 'Draft' and events.event_page_lock(e.visibility, e.metadata) = '')
      or coalesce(auth.role(), '') = 'service_role'
      or (auth.uid() is not null and events.can_access_project(e.project_id))
    );
$$;
revoke all on function events.public_event_tickets(uuid) from public;
grant execute on function events.public_event_tickets(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

-- @down
drop policy if exists events_public_read on events.events;
create policy events_public_read on events.events
  for select to anon, authenticated
  using (deleted_at is null and visibility <> 'Private');

drop policy if exists sponsor_enquiries_public_insert on events.sponsor_enquiries;
create policy sponsor_enquiries_public_insert on events.sponsor_enquiries
  for insert to anon, authenticated
  with check (status = 'new' and sponsor_id is null and deleted_at is null and exists (
    select 1 from events.events e
    where e.id = event_id and e.project_id = sponsor_enquiries.project_id
      and e.deleted_at is null and e.visibility <> 'Private'
      and e.metadata#>'{sponsorshipPage,enabled}' = 'true'::jsonb
      and coalesce(e.metadata#>'{sponsorshipPage,formEnabled}' <> 'false'::jsonb, true)
  ));
drop function if exists events.sponsor_form_open(uuid, uuid);

create or replace function events.public_event_tickets(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select coalesce(jsonb_agg(
    ord.t || jsonb_build_object(
      'rules', case when ty.id is not null then jsonb_build_object(
        'refund', ty.config -> 'refund',
        'sales', ty.config -> 'sales',
        'visibility', coalesce(ty.config ->> 'visibility', 'public'),
        'onSaleAt', ty.config ->> 'onSaleAt',
        'accessCode', ty.config -> 'accessCode',
        'reservedSeating', ty.config -> 'reservedSeating',
        'minPerOrder', ty.config -> 'minPerOrder',
        'maxPerOrder', ty.config -> 'maxPerOrder'
      ) else '{}'::jsonb end,
      'questionIds', coalesce(ty.config -> 'questionIds', '[]'::jsonb)
    )
    order by ord.ordinality
  ), '[]'::jsonb)
  from events.events e
  cross join lateral jsonb_array_elements(
    coalesce(e.metadata -> 'tickets', '[]'::jsonb)
  ) with ordinality as ord(t, ordinality)
  left join events.ticketing_records ty
    on ty.id = nullif(ord.t ->> 'ticketTypeId', '')::uuid
   and ty.module = 'ticket_type' and ty.deleted_at is null
  where e.id = p_event_id and e.deleted_at is null and e.visibility <> 'Private';
$$;
grant execute on function events.public_event_tickets(uuid) to public;

notify pgrst, 'reload schema';

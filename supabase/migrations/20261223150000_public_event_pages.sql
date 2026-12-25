-- @up
-- Public event pages: one function that returns an event's public details, and one for the events on a public wall.
-- Apply this before deploying the matching app version; 20261223160000 then closes direct reads of the events table.

-- 1. The public shape of an event --------------------------------------------
-- Same column names as events.events so the app maps both the same way. Only the settings listed here are included.
create or replace function events.public_event_json(p_event events.events)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  with m as (select case when jsonb_typeof(p_event.metadata) = 'object' then p_event.metadata else '{}'::jsonb end as meta)
  select jsonb_build_object(
    'id', p_event.id,
    'project_id', p_event.project_id,
    'series_id', p_event.series_id,
    'venue_id', p_event.venue_id,
    'name', p_event.name,
    'status', p_event.status,
    'type', p_event.type,
    'event_date', p_event.event_date,
    'event_time', p_event.event_time,
    'timezone', p_event.timezone,
    'venue', p_event.venue,
    'address', p_event.address,
    'city', p_event.city,
    'capacity', p_event.capacity,
    'sold', p_event.sold,
    'visibility', p_event.visibility,
    'organizer', p_event.organizer,
    'summary', p_event.summary,
    'cover_url', p_event.cover_url,
    'gallery', p_event.gallery,
    'is_listable', p_event.is_listable,
    'created_at', p_event.created_at,
    'metadata',
      (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb)
         from m, jsonb_each(m.meta) k
        where k.key = any (array[
          -- Page content
          'description', 'tags', 'highlights', 'faq', 'videos', 'schedule', 'guidelines', 'infographics', 'organizerAvatar',
          'languages', 'map', 'location', 'doorsOpen', 'endDate', 'endTime', 'timezoneSettings', 'calendar', 'seo', 'ctas',
          'pageDesign', 'sectionTitles', 'sectionNotes', 'disclaimer', 'galleryDisplay', 'guestsDisplay', 'highlightsDisplay',
          'faqDisplay', 'locationDisplay', 'sponsorsDisplay', 'packagesDesign', 'packagesPage', 'packages',
          'sponsorshipPage', 'sponsorship', 'sponsorIds', 'speakerIds',
          -- Registration and tickets
          'tickets', 'ticketGroups', 'ticketRules', 'ticketSelection', 'ticketSold', 'releaseSoldOutAt', 'capacityBuffer',
          'questions', 'regSettings', 'rsvp', 'formId', 'dietaryInquiry', 'dietaryRequests', 'slots', 'slotsSold', 'slotBooking',
          'offerings', 'purchasables', 'purchaseDisclaimer', 'bundles', 'groupPurchase', 'donation', 'discountSettings',
          'payments', 'express', 'expo', 'seating']))
      -- Tickets carry their ticket type's rules, as public_event_tickets returns them.
      || case when jsonb_typeof(m.meta->'tickets') = 'array' then jsonb_build_object('tickets',
        (select coalesce(jsonb_agg(
            case when jsonb_typeof(t.value) = 'object' then t.value || jsonb_build_object(
              'rules', case when ty.id is null then '{}'::jsonb else jsonb_build_object(
                'refund', ty.config->'refund', 'sales', ty.config->'sales', 'visibility', coalesce(ty.config->>'visibility', 'public'),
                'onSaleAt', ty.config->>'onSaleAt', 'accessCode', case when jsonb_typeof(ty.config->'accessCode') = 'object' then (ty.config->'accessCode') - 'code' end, 'reservedSeating', ty.config->'reservedSeating',
                'minPerOrder', ty.config->'minPerOrder', 'maxPerOrder', ty.config->'maxPerOrder') end,
              'questionIds', coalesce(ty.config->'questionIds', '[]'::jsonb)) else t.value end order by t.ordinality), '[]'::jsonb)
           from jsonb_array_elements(m.meta->'tickets') with ordinality t
           left join events.ticketing_records ty
             on ty.id::text = t.value->>'ticketTypeId' and ty.module = 'ticket_type' and ty.deleted_at is null)) else '{}'::jsonb end
      || jsonb_strip_nulls(jsonb_build_object(
        'hasSales', coalesce(p_event.revenue, 0) > 0,
        'earlybird', case when jsonb_typeof(m.meta->'earlybird') = 'object' then (m.meta->'earlybird') - 'note' end,
        'reserved', case when jsonb_typeof(m.meta->'reserved') = 'object' then
          (select jsonb_object_agg(r.key, jsonb_build_object('qty', r.value->'qty')) from jsonb_each(m.meta->'reserved') r) end,
        'guests', case when jsonb_typeof(m.meta->'guests') = 'array' then
          (select jsonb_agg(g.value - 'email' - 'phone' - 'notes' order by g.ordinality)
             from jsonb_array_elements(m.meta->'guests') with ordinality g where jsonb_typeof(g.value) = 'object') end,
        'team', case when jsonb_typeof(m.meta->'team') = 'array' then
          (select jsonb_agg(jsonb_build_object('id', t.value->'id', 'name', t.value->'name', 'role', t.value->'role', 'avatarUrl', t.value->'avatarUrl') order by t.ordinality)
             from jsonb_array_elements(m.meta->'team') with ordinality t where jsonb_typeof(t.value) = 'object') end,
        'access', jsonb_build_object(
          'indexing', coalesce(m.meta#>>'{access,indexing}', 'true') <> 'false',
          'requireSignin', coalesce(m.meta#>>'{access,requireSignin}', 'false') = 'true'),
        -- Which tickets need an access code, without the codes.
        'gatedTicketIds', case when coalesce(m.meta#>>'{ticketRules,accessCode}', 'false') = 'true' and jsonb_typeof(m.meta->'accessCodes') = 'array' then
          (select jsonb_agg(distinct i.value)
             from jsonb_array_elements(m.meta->'accessCodes') c
             cross join lateral jsonb_array_elements(case when jsonb_typeof(c.value->'ticketIds') = 'array' then c.value->'ticketIds' else '[]'::jsonb end) i
            where btrim(coalesce(c.value->>'code', '')) <> '') end
      ))
  )
  from m;
$$;
revoke all on function events.public_event_json(events.events) from public, anon, authenticated;
grant execute on function events.public_event_json(events.events) to service_role;

-- 2. What stands between a visitor and the page -------------------------------
-- 'private' and 'password' pages open through the app's unlock route; '' means the page is open.
create or replace function events.event_page_lock(p_visibility text, p_metadata jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_visibility = 'Private' then 'private'
    when coalesce(p_metadata#>>'{access,password}', 'false') = 'true' and coalesce(p_metadata#>>'{access,passwordValue}', '') <> '' then 'password'
    else ''
  end;
$$;
revoke all on function events.event_page_lock(text, jsonb) from public, anon;
grant execute on function events.event_page_lock(text, jsonb) to authenticated, service_role;

-- 3. The event page -----------------------------------------------------------
-- Null for a draft, a deleted or an unknown event. A locked page comes back as {id, locked}.
create or replace function events.public_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select case events.event_page_lock(e.visibility, e.metadata)
    when '' then events.public_event_json(e)
    else jsonb_build_object('id', e.id, 'locked', events.event_page_lock(e.visibility, e.metadata))
  end
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
revoke all on function events.public_event(uuid) from public;
grant execute on function events.public_event(uuid) to anon, authenticated, service_role;

-- The same page once the app has checked the password or the guest. Service role only.
create or replace function events.unlocked_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select events.public_event_json(e)
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
revoke all on function events.unlocked_event(uuid) from public, anon, authenticated;
grant execute on function events.unlocked_event(uuid) to service_role;

-- 4. The event for door staff -------------------------------------------------
-- Drafts and locked events included, once the staff code for its project is right.
create or replace function events.staff_event(p_event_id uuid, p_code text)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select events.public_event_json(e) || jsonb_build_object('metadata',
    (events.public_event_json(e)->'metadata') || jsonb_strip_nulls(jsonb_build_object(
      'checkin', e.metadata->'checkin', 'checkinGates', e.metadata->'checkinGates',
      'checkinSessions', e.metadata->'checkinSessions', 'checkinDoorKiosk', e.metadata->'checkinDoorKiosk')))
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and events.checkin_validate_code(p_event_id, p_code) is not null;
$$;
revoke all on function events.staff_event(uuid, text) from public;
grant execute on function events.staff_event(uuid, text) to anon, authenticated, service_role;

-- 5. The events on a project's public wall ------------------------------------
create or replace function events.public_wall_events(p_project_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select coalesce(jsonb_agg(events.public_event_json(e) order by e.event_date), '[]'::jsonb)
  from events.events e
  where e.project_id = p_project_id
    and e.is_listable
    and e.deleted_at is null
    and coalesce(e.status, 'Draft') <> 'Draft'
    and events.event_page_lock(e.visibility, e.metadata) = '';
$$;
revoke all on function events.public_wall_events(uuid) from public;
grant execute on function events.public_wall_events(uuid) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.public_wall_events(uuid);
drop function if exists events.staff_event(uuid, text);
drop function if exists events.unlocked_event(uuid);
drop function if exists events.public_event(uuid);
drop function if exists events.event_page_lock(text, jsonb);
drop function if exists events.public_event_json(events.events);
notify pgrst, 'reload schema';

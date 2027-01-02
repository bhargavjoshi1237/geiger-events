-- @up
-- RSVP options, registration forms, blocked contacts and the waitlist, enforced where the place is given out.
-- Guests reach these only through the app's server, which checks the page lock and the sign-in first.
-- The waiting list of 20261231160000 looks after everyone who picked a ticket, in events.waitlist_entries. The functions here look after the
-- guests without such a row: people who answered an invitation, and those the organiser added. Each counts the places the other keeps.
-- Changes: events.places_left and events.waitlist_kick (20261231160000).

alter table events.registrations add column if not exists claim_expires_at timestamptz;
alter table events.registrations add column if not exists promoted_at timestamptz;
create index if not exists events_registrations_claim_idx on events.registrations (claim_expires_at) where claim_expires_at is not null;

-- 1. Dates typed as a day mean that day where the event is ----------------------------
create or replace function events.safe_zone(p_zone text)
returns text
language plpgsql stable set search_path = ''
as $$
begin
  perform now() at time zone p_zone;
  return coalesce(nullif(p_zone, ''), 'Europe/London');
exception when others then
  return 'Europe/London';
end;
$$;

-- The moment a day starts (or the next one does) on the event's own clock. Null for anything that isn't a date.
create or replace function events.day_edge(p_day text, p_zone text, p_end boolean default false)
returns timestamptz
language sql stable set search_path = ''
as $$
  select case when p_day ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])'
    then ((to_date(left(p_day, 10), 'YYYY-MM-DD') + case when p_end then 1 else 0 end)::timestamp at time zone events.safe_zone(p_zone)) end;
$$;

-- 2. The form attached to an event -----------------------------------------------------
create or replace function events.event_form(p_event events.events)
returns events.registration_forms
language sql stable security definer set search_path = ''
as $$
  select f.* from events.registration_forms f
   where f.id::text = p_event.metadata->>'formId' and f.project_id = p_event.project_id and f.deleted_at is null and f.status = 'Published';
$$;
revoke all on function events.event_form(events.events) from public, anon, authenticated;
grant execute on function events.event_form(events.events) to service_role;

-- The event's own questions, then the form's, in the shape checkout already draws. Name and email are asked anyway.
-- A question that only shows after another answer can't be required here; the server checks it once the answers are known.
create or replace function events.event_questions(p_event events.events, p_form events.registration_forms)
returns jsonb
language sql immutable set search_path = ''
as $$
  select (case when jsonb_typeof(p_event.metadata->'questions') = 'array' then p_event.metadata->'questions' else '[]'::jsonb end)
    || coalesce((
      select jsonb_agg(f.val || jsonb_build_object(
          'type', case f.val->>'type' when 'textarea' then 'long' else coalesce(f.val->>'type', 'text') end,
          'required', coalesce(f.val->>'required', 'false') = 'true' and coalesce(f.val#>>'{showWhen,fieldId}', '') = '',
          'requiredWhenShown', coalesce(f.val->>'required', 'false') = 'true', 'fromForm', true) order by f.ord)
        from jsonb_array_elements(case when jsonb_typeof(p_form.fields) = 'array' then p_form.fields else '[]'::jsonb end) with ordinality f(val, ord)
       where jsonb_typeof(f.val) = 'object' and coalesce(f.val->>'id', '') not in ('', 'name', 'email')
         and coalesce(f.val->>'label', '') !~* '^\s*((full\s*)?name|e-?mail)\s*$'), '[]'::jsonb);
$$;

-- The same questions for the server that books an order.
create or replace function events.registration_questions(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select events.event_questions(e, events.event_form(e)) from events.events e where e.id = p_event_id and e.deleted_at is null;
$$;
revoke all on function events.registration_questions(uuid) from public, anon, authenticated;
grant execute on function events.registration_questions(uuid) to service_role;

-- 3. Places -----------------------------------------------------------------------------
-- Seats given out on an event: confirmed guests, plus places offered to the waitlist, by either list, and still held for them.
create or replace function events.places_taken(p_event uuid, p_except uuid default null)
returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(r.party_size), 0)::integer from events.registrations r
   where r.event_id = p_event and r.deleted_at is null and r.id is distinct from p_except
     and (r.status in ('Confirmed', 'Checked-in') or (r.status = 'Waitlisted' and (r.claim_expires_at > now()
       or exists (select 1 from events.waitlist_entries w where w.registration_id = r.id and w.state = 'offered'))));
$$;
revoke all on function events.places_taken(uuid, uuid) from public, anon, authenticated;
grant execute on function events.places_taken(uuid, uuid) to service_role;

-- Whether people book tickets here, instead of answering an invitation.
create or replace function events.sells_tickets(p_metadata jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_metadata->'tickets') = 'array' and jsonb_array_length(p_metadata->'tickets') > 0, false)
      or coalesce(jsonb_typeof(p_metadata->'bundles') = 'array' and jsonb_array_length(p_metadata->'bundles') > 0, false);
$$;

-- Places free right now on the event as a whole; null when it has no limit.
create or replace function events.event_places_left(p_event events.events)
returns integer
language sql stable security definer set search_path = ''
as $$
  select case when coalesce(p_event.capacity, 0) > 0 then greatest(0,
    p_event.capacity + greatest(0, case when p_event.metadata->>'capacityBuffer' ~ '^\d{1,6}$' then (p_event.metadata->>'capacityBuffer')::integer else 0 end)
    - case when events.sells_tickets(p_event.metadata) then greatest(coalesce(p_event.sold, 0), 0) + coalesce((
        select sum(r.party_size) from events.registrations r where r.event_id = p_event.id and r.deleted_at is null and r.status = 'Waitlisted' and r.claim_expires_at > now()), 0)::integer
      else events.places_taken(p_event.id) end) end;
$$;
revoke all on function events.event_places_left(events.events) from public, anon, authenticated;
grant execute on function events.event_places_left(events.events) to service_role;

-- How many more of one ticket could be sold right now, as in 20261231160000, less the places offered to waiting guests without a ticket.
create or replace function events.places_left(p_event events.events, p_ticket_id text)
returns integer
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_meta jsonb := coalesce(p_event.metadata, '{}'::jsonb);
  v_ticket jsonb;
  v_left integer;
  v_reserved integer := 0;
  v_sold integer := coalesce((v_meta->'ticketSold'->>p_ticket_id)::integer, 0);
  v_unlocked integer;
  v_claimed integer;
begin
  select t.val into v_ticket
    from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
    where t.val->>'id' = p_ticket_id limit 1;
  if v_ticket is null and (coalesce(p_ticket_id, '') <> '' or jsonb_array_length(coalesce(v_meta->'tickets', '[]'::jsonb)) > 0) then
    return 0;
  end if;

  if coalesce(p_event.capacity, 0) > 0 then
    if coalesce((v_meta->'ticketRules'->>'reservedSeating')::boolean, false) and v_meta ? 'reserved' then
      select coalesce(sum(greatest(0, coalesce((r.value->>'qty')::integer, 0))), 0) into v_reserved
        from jsonb_each(v_meta->'reserved') r(key, value);
    end if;
    select coalesce(sum(r.party_size), 0) into v_claimed from events.registrations r
      where r.event_id = p_event.id and r.deleted_at is null and r.status = 'Waitlisted' and r.claim_expires_at > now();
    v_left := p_event.capacity + greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0)) - coalesce(p_event.sold, 0) - v_reserved - v_claimed;
  end if;
  if coalesce((v_ticket->>'qty')::integer, 0) > 0 then
    v_left := least(v_left, (v_ticket->>'qty')::integer - v_sold - greatest(0, coalesce((v_meta->'reserved'->p_ticket_id->>'qty')::integer, 0)));
  end if;
  v_unlocked := events.unlocked_release_qty(v_ticket->'releases', v_sold, coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb), now());
  if v_unlocked >= 0 then
    v_left := least(v_left, v_unlocked - v_sold);
  end if;
  v_left := least(v_left, events.standing_places_left(p_event.id, p_ticket_id));
  return case when v_left is null then null else greatest(0, v_left) end;
end;
$$;
revoke all on function events.places_left(events.events, text) from public, anon, authenticated;
grant execute on function events.places_left(events.events, text) to service_role;

-- Places left in the room or online at a hybrid event; null when that side has no limit of its own.
create or replace function events.attendance_left(p_event events.events, p_mode text, p_except uuid default null)
returns integer
language sql stable security definer set search_path = ''
as $$
  select case when c.cap > 0 then greatest(0, c.cap - coalesce((
      select sum(r.party_size) from events.registrations r
       where r.event_id = p_event.id and r.deleted_at is null and r.id is distinct from p_except and r.status in ('Confirmed', 'Checked-in')
         and coalesce(r.metadata->>'attending', 'in-person') = p_mode), 0)::integer) end
    from (select case when v.raw ~ '^\d{1,7}$' then v.raw::integer else 0 end as cap
            from (select p_event.metadata#>>array['hybrid', case when p_mode = 'online' then 'online' else 'inPerson' end] as raw) v) c;
$$;
revoke all on function events.attendance_left(events.events, text, uuid) from public, anon, authenticated;
grant execute on function events.attendance_left(events.events, text, uuid) to service_role;

-- 4. Why someone can't book ----------------------------------------------------------------
-- p_kind: 'rsvp' and 'register' take a place directly, 'checkout' buys one. Null when nothing stands in the way.
create or replace function events.booking_refusal(p_event uuid, p_email text, p_kind text default 'register')
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  e events.events;
  f events.registration_forms;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  select * into e from events.events x where x.id = p_event and x.deleted_at is null;
  if not found then return 'missing'; end if;
  if coalesce(e.status, 'Draft') in ('Ended', 'Cancelled') then return 'ended'; end if;
  if v_email <> '' and exists (select 1 from events.contacts c
       where c.project_id = e.project_id and c.deleted_at is null and c.blocked and lower(btrim(c.email)) = v_email) then return 'blocked'; end if;
  if p_kind in ('rsvp', 'register') then
    if not events.sells_tickets(e.metadata) and coalesce(e.metadata#>>'{rsvp,enabled}', 'true') = 'false' then return 'rsvp_off'; end if;
    if events.day_edge(e.metadata#>>'{rsvp,deadline}', e.timezone, true) <= now() then return 'rsvp_closed'; end if;
  end if;
  f := events.event_form(e);
  if f.id is not null then
    if events.day_edge(f.settings->>'opensAt', e.timezone) > now() then return 'form_early'; end if;
    if events.day_edge(f.settings->>'closesAt', e.timezone, true) <= now() then return 'form_late'; end if;
  end if;
  -- "One entry per guest on the waitlist"; somebody holding an offered place is claiming it, not jumping the line.
  if p_kind <> 'rsvp' and v_email <> '' and coalesce(e.metadata#>>'{rsvp,blockWaitlistedRebook}', 'false') = 'true' and exists (
       select 1 from events.registrations r where r.event_id = e.id and r.deleted_at is null and r.status = 'Waitlisted'
         and lower(btrim(r.email)) = v_email and coalesce(r.claim_expires_at, '-infinity') <= now()
         and not exists (select 1 from events.waitlist_entries w where w.registration_id = r.id and w.state in ('offered', 'taking'))) then return 'waitlisted'; end if;
  -- Last, because the app still has to look at the visitor's own sign-in for it.
  if coalesce(f.settings->>'memberOnly', 'false') = 'true' then return 'members_only'; end if;
  return null;
end;
$$;
revoke all on function events.booking_refusal(uuid, text, text) from public, anon, authenticated;
grant execute on function events.booking_refusal(uuid, text, text) to service_role;

-- 5. A guest's answer --------------------------------------------------------------------
-- Files or changes one guest's answer: 'yes', 'maybe' or 'no'. Every option on the RSVP screen is applied here, under the event's lock.
-- p_registration is set when the guest opened the link in their email, or claims an offered place.
drop function if exists events.save_rsvp(uuid, text, text, text, uuid, text, jsonb, integer, jsonb, text, text, boolean, text);
create or replace function events.save_rsvp(
  p_event uuid, p_response text, p_name text, p_email text, p_registration uuid default null, p_phone text default null,
  p_plus_ones jsonb default '[]'::jsonb, p_party integer default 1, p_answers jsonb default '{}'::jsonb,
  p_dietary text default null, p_accessibility text default null, p_listed boolean default false, p_source text default 'Online', p_attending text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e events.events;
  f events.registration_forms;
  prior events.registrations;
  r events.registrations;
  v_rsvp jsonb;
  v_guests jsonb := case when jsonb_typeof(p_plus_ones) = 'array' then p_plus_ones else '[]'::jsonb end;
  v_max integer := 0;
  v_party integer;
  v_status text;
  v_pos integer;
  v_cap integer;
  v_offer boolean := false;
  v_sells boolean;
  v_waitlist boolean;
  v_meta jsonb;
  v_mode text;
  v_left integer;
begin
  if p_response is null or p_response not in ('yes', 'maybe', 'no') then raise exception 'BAD_RESPONSE' using errcode = '22023'; end if;
  select * into e from events.events x where x.id = p_event and x.deleted_at is null for update;
  if not found or coalesce(e.status, 'Draft') = 'Draft' then raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002'; end if;
  v_rsvp := case when jsonb_typeof(e.metadata->'rsvp') = 'object' then e.metadata->'rsvp' else '{}'::jsonb end;
  v_sells := events.sells_tickets(e.metadata);
  v_waitlist := coalesce(v_rsvp->>'waitlist', 'true') <> 'false';
  f := events.event_form(e);

  if p_registration is not null then
    select * into prior from events.registrations x where x.id = p_registration and x.event_id = p_event and x.deleted_at is null for update;
    if not found then raise exception 'REGISTRATION_NOT_FOUND' using errcode = 'P0002'; end if;
    if prior.status = 'Checked-in' then raise exception 'ALREADY_CHECKED_IN' using errcode = '23514'; end if;
    if prior.status = 'Declined' then raise exception 'DECLINED' using errcode = '23514'; end if;
    v_offer := prior.status = 'Waitlisted' and prior.claim_expires_at > now();
    if not v_offer and coalesce(v_rsvp->>'allowChanges', 'true') = 'false' then raise exception 'CHANGES_OFF' using errcode = '42501'; end if;
  elsif btrim(coalesce(p_email, '')) <> '' then
    select * into prior from events.registrations x where x.event_id = p_event and x.deleted_at is null
        and lower(btrim(x.email)) = lower(btrim(p_email)) and x.status in ('Confirmed', 'Checked-in', 'Pending', 'Waitlisted', 'Maybe')
      order by x.created_at desc limit 1;
    if found then return jsonb_build_object('duplicate', true, 'id', prior.id, 'status', prior.status); end if;
  end if;

  -- How many people may come on one answer: the RSVP screen's plus-ones, or the form's group sign-up when it allows more.
  if coalesce(v_rsvp->>'allowGuests', 'false') = 'true' then
    v_max := greatest(1, least(50, case when v_rsvp->>'maxGuests' ~ '^\d{1,4}$' then (v_rsvp->>'maxGuests')::integer else 1 end));
  end if;
  if coalesce(f.settings->>'group', 'false') = 'true' then
    v_max := greatest(v_max, least(50, case when f.settings->>'groupMax' ~ '^\d{1,4}$' then (f.settings->>'groupMax')::integer else 10 end) - 1);
  end if;
  if jsonb_array_length(v_guests) > v_max then raise exception 'TOO_MANY_GUESTS' using errcode = '23514', detail = v_max::text; end if;
  v_party := case when v_sells then greatest(1, least(coalesce(p_party, 1), 50)) else 1 + jsonb_array_length(v_guests) end;

  v_cap := case when coalesce(e.capacity, 0) > 0
    then e.capacity + greatest(0, case when e.metadata->>'capacityBuffer' ~ '^\d{1,6}$' then (e.metadata->>'capacityBuffer')::integer else 0 end) else 0 end;

  if p_response = 'maybe' then
    if coalesce(v_rsvp->>'allowMaybe', 'true') = 'false' or v_sells then raise exception 'MAYBE_OFF' using errcode = '42501'; end if;
    v_status := 'Maybe';
  elsif p_response = 'no' then
    v_status := 'Cancelled';
  elsif prior.status = 'Confirmed' and v_party <= prior.party_size then
    v_status := 'Confirmed';
  elsif not v_offer and (coalesce(v_rsvp->>'requireApproval', 'false') = 'true' or coalesce(e.metadata#>>'{regSettings,requireApproval}', 'false') = 'true') then
    v_status := 'Pending';
  elsif v_cap > 0 and events.places_taken(p_event, prior.id) + v_party > v_cap then
    -- Someone who already has a place keeps it; only the bigger party is refused.
    if prior.status = 'Confirmed' or v_offer then raise exception 'NOT_ENOUGH_ROOM' using errcode = '23514', detail = greatest(0, v_cap - events.places_taken(p_event, prior.id))::text; end if;
    if not v_waitlist then raise exception 'EVENT_FULL' using errcode = 'check_violation'; end if;
    v_status := 'Waitlisted';
  elsif v_cap > 0 and v_waitlist and not v_offer and coalesce(prior.status, '') <> 'Confirmed' and coalesce(e.metadata#>>'{waitlistRules,autoPromote}', 'false') = 'true'
    and exists (select 1 from events.registrations w where w.event_id = p_event and w.deleted_at is null and w.status = 'Waitlisted' and w.id is distinct from prior.id) then
    -- A free place belongs to the people already waiting for it.
    v_status := 'Waitlisted';
  elsif jsonb_typeof(e.metadata->'tickets') = 'array' and exists (
    select 1 from jsonb_array_elements(e.metadata->'tickets') t(val) where coalesce(t.val->>'price', '') ~ '[1-9]') then
    -- An event that sells tickets only confirms a guest once an order is booked.
    v_status := 'Pending';
  else
    v_status := 'Confirmed';
  end if;

  -- A hybrid event has its own number of places in the room and online.
  if e.type = 'Hybrid' and not v_sells and v_status <> 'Cancelled' then
    v_mode := case when p_attending in ('in-person', 'online') then p_attending else coalesce(prior.metadata->>'attending', 'in-person') end;
    v_left := events.attendance_left(e, v_mode, prior.id);
    if v_status = 'Confirmed' and v_left < v_party then raise exception 'MODE_FULL' using errcode = '23514', detail = v_mode; end if;
  end if;

  if v_status = 'Waitlisted' then
    v_pos := case when prior.status = 'Waitlisted' then prior.waitlist_position end;
    if v_pos is null then
      select coalesce(max(w.waitlist_position), 0) + 1 into v_pos from events.registrations w
       where w.event_id = p_event and w.status = 'Waitlisted' and w.deleted_at is null;
    end if;
  end if;

  v_meta := jsonb_build_object('response', p_response, 'respondedAt', now(), 'listed', coalesce(p_listed, false) and v_status <> 'Cancelled')
    || case when v_mode is null then '{}'::jsonb else jsonb_build_object('attending', v_mode) end;
  if prior.id is null then
    insert into events.registrations (event_id, project_id, form_id, name, email, phone, status, source, party_size, plus_ones, dietary, accessibility, answers, waitlist_position, metadata)
    values (p_event, e.project_id, f.id, btrim(coalesce(p_name, '')), btrim(coalesce(p_email, '')), nullif(btrim(coalesce(p_phone, '')), ''), v_status, coalesce(p_source, 'Online'), v_party,
      v_guests, nullif(p_dietary, ''), nullif(p_accessibility, ''), coalesce(p_answers, '{}'::jsonb), v_pos, v_meta)
    returning * into r;
  else
    -- The address stays as it was: the link that got the guest here was sent to it.
    update events.registrations x set
      name = coalesce(nullif(btrim(coalesce(p_name, '')), ''), x.name), phone = coalesce(nullif(btrim(coalesce(p_phone, '')), ''), x.phone),
      status = v_status, claim_expires_at = null, waitlist_position = v_pos,
      party_size = case when p_response = 'no' then x.party_size else v_party end,
      plus_ones = case when p_response = 'no' then x.plus_ones else v_guests end,
      dietary = case when p_response = 'no' then x.dietary else nullif(p_dietary, '') end,
      accessibility = case when p_response = 'no' then x.accessibility else nullif(p_accessibility, '') end,
      answers = case when p_response = 'no' then x.answers else coalesce(p_answers, '{}'::jsonb) end,
      form_id = coalesce(f.id, x.form_id), metadata = coalesce(x.metadata, '{}'::jsonb) || v_meta
     where x.id = prior.id returning * into r;
  end if;
  return jsonb_build_object('id', r.id, 'status', r.status, 'previous', prior.status, 'position', r.waitlist_position, 'partySize', r.party_size);
end;
$$;
revoke all on function events.save_rsvp(uuid, text, text, text, uuid, text, jsonb, integer, jsonb, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function events.save_rsvp(uuid, text, text, text, uuid, text, jsonb, integer, jsonb, text, text, boolean, text, text) to service_role;

-- 6. The registration behind an order -------------------------------------------------------
-- Same function, one change: a guest who was let in from the queue or the waitlist gets their own registration completed
-- instead of a second one. 20270102230600 leaves it to the server once the new pages are live.
create or replace function events.register(
  p_event_id uuid, p_form_id uuid default null, p_name text default ''::text, p_email text default ''::text, p_phone text default null,
  p_party_size integer default 1, p_plus_ones jsonb default '[]'::jsonb, p_dietary text default null, p_accessibility text default null,
  p_answers jsonb default '{}'::jsonb, p_require_approval boolean default false, p_allow_waitlist boolean default true,
  p_source text default 'Online'::text, p_enforce_capacity boolean default true
)
returns events.registrations
language plpgsql security definer set search_path to 'events', 'public'
as $$
declare
  v_cap integer;
  v_meta jsonb;
  v_buffer integer;
  v_effcap integer;
  v_taken integer;
  v_party integer := greatest(1, coalesce(p_party_size, 1));
  v_status text;
  v_pos integer;
  v_project uuid;
  v_waiting uuid;
  v_trusted boolean := coalesce(auth.role(), '') = 'service_role';
  r events.registrations;
begin
  select capacity, project_id, metadata into v_cap, v_project, v_meta
    from events.events where id = p_event_id and deleted_at is null
    for update;
  if not found then
    raise exception 'EVENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- The event's own settings win over whatever a browser sends.
  if not v_trusted then
    p_enforce_capacity := true;
    p_require_approval := coalesce(p_require_approval, false)
      or coalesce(v_meta #>> '{rsvp,requireApproval}', '') = 'true' or coalesce(v_meta #>> '{regSettings,requireApproval}', '') = 'true';
    p_allow_waitlist := coalesce(p_allow_waitlist, true) and coalesce(v_meta #>> '{rsvp,waitlist}', '') <> 'false';
  end if;

  if v_trusted and not coalesce(p_enforce_capacity, true) and btrim(coalesce(p_email, '')) <> '' then
    select x.id into v_waiting from events.registrations x
     where x.event_id = p_event_id and x.deleted_at is null and lower(btrim(x.email)) = lower(btrim(p_email)) and not coalesce(x.metadata, '{}'::jsonb) ? 'orderedAt'
       and (x.status in ('Pending', 'Waitlisted') or (x.status = 'Confirmed' and (x.approved_at is not null or x.promoted_at is not null)))
       -- Someone in line for a ticket, maybe with a card on hold, stays there when they buy another one.
       and not exists (select 1 from events.waitlist_entries w where w.registration_id = x.id and w.state in ('waiting', 'held', 'taking', 'offered'))
     order by x.created_at desc limit 1;
    if v_waiting is not null then
      update events.registrations x set status = 'Confirmed', waitlist_position = null, claim_expires_at = null, party_size = v_party,
          name = coalesce(nullif(btrim(p_name), ''), x.name), phone = coalesce(nullif(p_phone, ''), x.phone), form_id = coalesce(p_form_id, x.form_id),
          dietary = coalesce(nullif(p_dietary, ''), x.dietary), accessibility = coalesce(nullif(p_accessibility, ''), x.accessibility),
          answers = coalesce(x.answers, '{}'::jsonb) || coalesce(p_answers, '{}'::jsonb), metadata = coalesce(x.metadata, '{}'::jsonb) || jsonb_build_object('orderedAt', now())
       where x.id = v_waiting returning * into r;
      -- They have just booked, so "finish your booking" would be wrong.
      if to_regclass('events.guest_emails') is not null then
        update events.guest_emails g set status = 'skipped', last_error = 'already booked', updated_at = now()
         where g.dedupe_key = 'registration:' || v_waiting::text || ':Confirmed' and g.status = 'queued';
      end if;
      return r;
    end if;
  end if;

  v_buffer := greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0));
  v_effcap := case when coalesce(v_cap, 0) > 0 then v_cap + v_buffer else 0 end;
  v_taken := events.places_taken(p_event_id);

  if p_require_approval then
    v_status := 'Pending';
  elsif p_enforce_capacity and v_effcap > 0 and (v_taken + v_party) > v_effcap then
    if not p_allow_waitlist then raise exception 'EVENT_FULL' using errcode = 'check_violation'; end if;
    v_status := 'Waitlisted';
    select coalesce(max(waitlist_position), 0) + 1 into v_pos from events.registrations
     where event_id = p_event_id and status = 'Waitlisted' and deleted_at is null;
  elsif not v_trusted and jsonb_typeof(v_meta -> 'tickets') = 'array' and exists (
    select 1 from jsonb_array_elements(v_meta -> 'tickets') t(val) where coalesce(t.val ->> 'price', '') ~ '[1-9]') then
    -- An event that sells tickets only confirms a guest once the server has booked an order.
    v_status := 'Pending';
  else
    v_status := 'Confirmed';
  end if;

  insert into events.registrations
    (event_id, project_id, form_id, name, email, phone, status, source, party_size,
     plus_ones, dietary, accessibility, answers, waitlist_position)
  values
    (p_event_id, v_project, p_form_id, p_name, p_email, nullif(p_phone, ''), v_status,
     coalesce(p_source, 'Online'), v_party, coalesce(p_plus_ones, '[]'::jsonb),
     nullif(p_dietary, ''), nullif(p_accessibility, ''),
     coalesce(p_answers, '{}'::jsonb), v_pos)
  returning * into r;
  return r;
end;
$$;

-- 7. The waitlist of guests without a ticket choice --------------------------------------------
-- Events that promote by themselves, with who is waiting and how many places are free. The app decides who is next.
create or replace function events.rsvp_waitlist_due(p_limit integer default 200)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(d.item), '[]'::jsonb) from (
    select jsonb_build_object('eventId', e.id, 'projectId', e.project_id, 'open', events.event_places_left(e), 'rules', e.metadata->'waitlistRules', 'sells', events.sells_tickets(e.metadata),
        'approval', coalesce(e.metadata#>>'{rsvp,requireApproval}', 'false') = 'true' or coalesce(e.metadata#>>'{regSettings,requireApproval}', 'false') = 'true',
        'queue', (select jsonb_agg(jsonb_build_object('id', q.id, 'party', q.party_size, 'position', q.waitlist_position, 'createdAt', q.created_at, 'claimExpiresAt', q.claim_expires_at, 'hasEmail', q.email like '%_@_%')
                    order by q.waitlist_position nulls last, q.created_at)
                  from (select * from events.registrations x where x.event_id = e.id and x.deleted_at is null and x.status = 'Waitlisted'
                         and not exists (select 1 from events.waitlist_entries w where w.registration_id = x.id)
                         order by x.waitlist_position nulls last, x.created_at limit 200) q)) as item
      from events.events e
     where e.deleted_at is null and coalesce(e.status, 'Draft') not in ('Draft', 'Ended', 'Cancelled') and coalesce(e.metadata#>>'{waitlistRules,autoPromote}', 'false') = 'true'
       and (e.event_date is null or e.event_date >= (now() at time zone events.safe_zone(e.timezone))::date)
       and exists (select 1 from events.registrations r where r.event_id = e.id and r.deleted_at is null and r.status = 'Waitlisted'
         and not exists (select 1 from events.waitlist_entries w where w.registration_id = r.id))
     order by e.event_date nulls last limit greatest(1, least(coalesce(p_limit, 200), 500))) d;
$$;
revoke all on function events.rsvp_waitlist_due(integer) from public, anon, authenticated;
grant execute on function events.rsvp_waitlist_due(integer) to service_role;

-- Gives one waiting guest a place: held until p_expires, or theirs at once without it. False when the place has gone or they moved on.
create or replace function events.offer_rsvp_place(p_registration uuid, p_expires timestamptz default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  e events.events;
  r events.registrations;
begin
  select x.* into e from events.events x join events.registrations y on y.event_id = x.id where y.id = p_registration and x.deleted_at is null for update of x;
  if not found then return false; end if;
  select * into r from events.registrations x where x.id = p_registration and x.deleted_at is null for update;
  if not found or r.status <> 'Waitlisted' or r.claim_expires_at is not null then return false; end if;
  if exists (select 1 from events.waitlist_entries w where w.registration_id = p_registration) then return false; end if;
  if coalesce(events.event_places_left(e), r.party_size) < r.party_size then return false; end if;
  update events.registrations set promoted_at = now(), claim_expires_at = p_expires, metadata = coalesce(metadata, '{}'::jsonb) - 'offerEmailedAt',
      status = case when p_expires is null then 'Confirmed' else status end, waitlist_position = case when p_expires is null then null else waitlist_position end
   where id = p_registration;
  return true;
end;
$$;
revoke all on function events.offer_rsvp_place(uuid, timestamptz) from public, anon, authenticated;
grant execute on function events.offer_rsvp_place(uuid, timestamptz) to service_role;

-- Offers nobody took. The guest leaves the waitlist, as the offer said, and the place goes to the next person.
create or replace function events.expire_waitlist_offers()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  update events.registrations r set status = 'Cancelled', claim_expires_at = null, waitlist_position = null,
      metadata = coalesce(r.metadata, '{}'::jsonb) || jsonb_build_object('response', 'expired', 'respondedAt', now())
   where r.status = 'Waitlisted' and r.deleted_at is null and r.claim_expires_at <= now()
     and not exists (select 1 from events.waitlist_entries w where w.registration_id = r.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function events.expire_waitlist_offers() from public, anon, authenticated;
grant execute on function events.expire_waitlist_offers() to service_role;

-- Whether these guests have something to do right now: an offer that ran out or wasn't emailed yet, or a place the next one could have.
create or replace function events.rsvp_waitlist_waiting()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1 from events.registrations r
       where r.status = 'Waitlisted' and r.deleted_at is null and r.claim_expires_at is not null
         and (r.claim_expires_at <= now() or (r.promoted_at > now() - interval '1 hour' and r.metadata->>'offerEmailedAt' is null))
         and not exists (select 1 from events.waitlist_entries w where w.registration_id = r.id))
    or exists (
      select 1 from events.events e
       where e.deleted_at is null and coalesce(e.status, 'Draft') not in ('Draft', 'Ended', 'Cancelled') and coalesce(e.metadata#>>'{waitlistRules,autoPromote}', 'false') = 'true'
         and (e.event_date is null or e.event_date >= (now() at time zone events.safe_zone(e.timezone))::date)
         and exists (select 1 from events.registrations r where r.event_id = e.id and r.deleted_at is null and r.status = 'Waitlisted' and r.claim_expires_at is null
           and r.party_size <= coalesce(events.event_places_left(e), r.party_size)
           and not exists (select 1 from events.waitlist_entries w where w.registration_id = r.id)));
$$;
revoke all on function events.rsvp_waitlist_waiting() from public, anon, authenticated;
grant execute on function events.rsvp_waitlist_waiting() to service_role;

-- As in 20261231160000: the timer wakes the app for either list.
create or replace function events.waitlist_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v events_push.runtime;
begin
  select * into v from events_push.runtime where id;
  if v.paused or coalesce(v.base_url, '') = '' or coalesce(v.secret, '') = '' 
     or not (exists (select 1 from events.waitlist_due()) or events.rsvp_waitlist_waiting()) then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v.base_url, '/') || '/api/internal/waitlist/run',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v.secret),
    timeout_milliseconds := 60000
  );
end;
$$;
revoke all on function events.waitlist_kick() from public, anon, authenticated;

-- 8. What the public page adds to the event ----------------------------------------------------
-- The form (without its access code), who's going when the organizer shows it, and places left on an event people RSVP to.
create or replace function events.event_page_extras(p_event events.events)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  f events.registration_forms := events.event_form(p_event);
  v_out jsonb := '{}'::jsonb;
begin
  v_out := v_out || jsonb_build_object('questions', events.event_questions(p_event, f));
  if f.id is not null then
    v_out := v_out || jsonb_build_object('registrationForm', jsonb_build_object('id', f.id, 'name', f.name, 'opensAt', f.settings->'opensAt', 'closesAt', f.settings->'closesAt',
      'membersOnly', coalesce(f.settings->>'memberOnly', 'false') = 'true', 'needsCode', coalesce(f.settings->>'codeRequired', 'false') = 'true' and btrim(coalesce(f.settings->>'code', '')) <> '',
      'group', coalesce(f.settings->>'group', 'false') = 'true', 'groupMax', f.settings->'groupMax', 'autofill', coalesce(f.settings->>'autofill', 'true') <> 'false', 'confirmation', f.settings->'confirmation'));
  end if;
  if not events.sells_tickets(p_event.metadata) then
    v_out := v_out || jsonb_build_object('placesLeft', events.event_places_left(p_event));
    if p_event.type = 'Hybrid' then
      v_out := v_out || jsonb_build_object('attendance', jsonb_build_object('inPerson', events.attendance_left(p_event, 'in-person'), 'online', events.attendance_left(p_event, 'online')));
    end if;
  end if;
  -- Co-hosts are named on the page; the rest of the team isn't. Names typed in before teams had accounts stay until a co-host has one.
  v_out := v_out || jsonb_build_object('team', coalesce((select jsonb_agg(jsonb_build_object('name', t.name, 'role', 'Co-host', 'avatarUrl', t.avatar_url) order by t.created_at)
      from events.event_team_members t where t.event_id = p_event.id and t.deleted_at is null and lower(t.status) = 'active' and t.role = 'Co-host' and btrim(coalesce(t.name, '')) <> ''),
    (select jsonb_agg(jsonb_build_object('name', o.value->'name', 'role', o.value->'role', 'avatarUrl', o.value->'avatarUrl') order by o.ordinality)
      from jsonb_array_elements(case when jsonb_typeof(p_event.metadata->'team') = 'array' then p_event.metadata->'team' else '[]'::jsonb end) with ordinality o where jsonb_typeof(o.value) = 'object'), '[]'::jsonb));
  -- Records the organizer attached, in the order they were attached; anything private on them stays behind.
  v_out := v_out || jsonb_build_object('speakers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'title', c.config->>'title', 'company', c.config->>'company',
        'bio', c.config->>'bio', 'photo', c.cover_url, 'website', c.config->>'website', 'linkedin', c.config->>'linkedin', 'twitter', c.config->>'twitter') order by a.ord)
      from jsonb_array_elements_text(case when jsonb_typeof(p_event.metadata->'speakerIds') = 'array' then p_event.metadata->'speakerIds' else '[]'::jsonb end) with ordinality a(id, ord)
      join events.conference_records c on c.id::text = a.id and c.project_id = p_event.project_id and c.module = 'speaker' and c.deleted_at is null and c.status <> 'Declined'), '[]'::jsonb),
    'stays', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.config->>'kind', 'city', c.config->>'city', 'address', c.config->>'address', 'image', c.cover_url,
        'rate', c.config->'ratePerNight', 'link', c.config->>'bookingLink', 'notes', c.config->>'notes', 'full', c.status = 'Full') order by a.ord)
      from jsonb_array_elements_text(case when jsonb_typeof(p_event.metadata->'stayIds') = 'array' then p_event.metadata->'stayIds' else '[]'::jsonb end) with ordinality a(id, ord)
      join events.conference_records c on c.id::text = a.id and c.project_id = p_event.project_id and c.module = 'housing' and c.deleted_at is null), '[]'::jsonb),
    'translations', case when jsonb_typeof(p_event.metadata->'translations') = 'object' then p_event.metadata->'translations' else '{}'::jsonb end,
    'embed', case when jsonb_typeof(p_event.metadata->'embed') = 'object' then p_event.metadata->'embed' else '{}'::jsonb end);
  if coalesce(p_event.metadata#>>'{rsvp,showGuestList}', 'false') = 'true' then
    v_out := v_out || (select jsonb_build_object('guestList', jsonb_build_object(
        'going', coalesce(sum(r.party_size) filter (where r.status in ('Confirmed', 'Checked-in')), 0),
        'maybe', count(*) filter (where r.status = 'Maybe'),
        -- Only guests who ticked the box are named, by first name and initial.
        'names', coalesce((select jsonb_agg(n.shown) from (
            select split_part(btrim(x.name), ' ', 1) || coalesce(' ' || nullif(left(split_part(regexp_replace(btrim(x.name), '^\S+\s*', ''), ' ', 1), 1), '') || '.', '') as shown
              from events.registrations x where x.event_id = p_event.id and x.deleted_at is null and x.status in ('Confirmed', 'Checked-in')
               and x.metadata->>'listed' = 'true' and btrim(x.name) <> '' order by x.created_at limit 60) n), '[]'::jsonb)))
      from events.registrations r where r.event_id = p_event.id and r.deleted_at is null);
  end if;
  return v_out;
end;
$$;
revoke all on function events.event_page_extras(events.events) from public, anon, authenticated;
grant execute on function events.event_page_extras(events.events) to service_role;

create or replace function events.event_view(p_event events.events)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select v.base || jsonb_build_object('sale_defaults', events.sale_defaults(p_event), 'metadata', (v.base->'metadata') || events.event_page_extras(p_event))
    from (select events.public_event_json(p_event) as base) v;
$$;
revoke all on function events.event_view(events.events) from public, anon, authenticated;
grant execute on function events.event_view(events.events) to service_role;

create or replace function events.public_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select case when events.event_page_open(e.id) then events.event_view(e)
    else jsonb_build_object('id', e.id, 'locked', events.event_page_lock(e.visibility, e.metadata)) end
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;

create or replace function events.unlocked_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select events.event_view(e) from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;

-- A form reaches visitors with its event, never by itself: its settings hold the access code.
drop policy if exists registration_forms_public_read on events.registration_forms;

notify pgrst, 'reload schema';

-- @down
drop policy if exists registration_forms_public_read on events.registration_forms;
create policy registration_forms_public_read on events.registration_forms for select to anon, authenticated using (status = 'Published' and deleted_at is null);
create or replace function events.public_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select case when events.event_page_open(e.id) then events.public_event_json(e) || jsonb_build_object('sale_defaults', events.sale_defaults(e))
    else jsonb_build_object('id', e.id, 'locked', events.event_page_lock(e.visibility, e.metadata)) end
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
create or replace function events.unlocked_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select events.public_event_json(e) || jsonb_build_object('sale_defaults', events.sale_defaults(e))
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;
drop function if exists events.event_view(events.events);
drop function if exists events.event_page_extras(events.events);
create or replace function events.waitlist_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v events_push.runtime;
begin
  select * into v from events_push.runtime where id;
  if v.paused or coalesce(v.base_url, '') = '' or coalesce(v.secret, '') = '' or not exists (select 1 from events.waitlist_due()) then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v.base_url, '/') || '/api/internal/waitlist/run',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v.secret),
    timeout_milliseconds := 60000
  );
end;
$$;
create or replace function events.places_left(p_event events.events, p_ticket_id text)
returns integer
language plpgsql
stable
security definer
set search_path = events, public
as $$
declare
  v_meta jsonb := coalesce(p_event.metadata, '{}'::jsonb);
  v_ticket jsonb;
  v_left integer;
  v_reserved integer := 0;
  v_sold integer := coalesce((v_meta->'ticketSold'->>p_ticket_id)::integer, 0);
  v_unlocked integer;
begin
  select t.val into v_ticket
    from jsonb_array_elements(coalesce(v_meta->'tickets', '[]'::jsonb)) t(val)
    where t.val->>'id' = p_ticket_id limit 1;
  if v_ticket is null and (coalesce(p_ticket_id, '') <> '' or jsonb_array_length(coalesce(v_meta->'tickets', '[]'::jsonb)) > 0) then
    return 0;
  end if;

  if coalesce(p_event.capacity, 0) > 0 then
    if coalesce((v_meta->'ticketRules'->>'reservedSeating')::boolean, false) and v_meta ? 'reserved' then
      select coalesce(sum(greatest(0, coalesce((r.value->>'qty')::integer, 0))), 0) into v_reserved
        from jsonb_each(v_meta->'reserved') r(key, value);
    end if;
    v_left := p_event.capacity + greatest(0, coalesce((v_meta->>'capacityBuffer')::integer, 0)) - coalesce(p_event.sold, 0) - v_reserved;
  end if;
  if coalesce((v_ticket->>'qty')::integer, 0) > 0 then
    v_left := least(v_left, (v_ticket->>'qty')::integer - v_sold - greatest(0, coalesce((v_meta->'reserved'->p_ticket_id->>'qty')::integer, 0)));
  end if;
  v_unlocked := events.unlocked_release_qty(v_ticket->'releases', v_sold, coalesce(v_meta->'releaseSoldOutAt', '{}'::jsonb), now());
  if v_unlocked >= 0 then
    v_left := least(v_left, v_unlocked - v_sold);
  end if;
  v_left := least(v_left, events.standing_places_left(p_event.id, p_ticket_id));
  return case when v_left is null then null else greatest(0, v_left) end;
end;
$$;
drop function if exists events.rsvp_waitlist_waiting();
drop function if exists events.expire_waitlist_offers();
drop function if exists events.offer_rsvp_place(uuid, timestamptz);
drop function if exists events.rsvp_waitlist_due(integer);
drop function if exists events.save_rsvp(uuid, text, text, text, uuid, text, jsonb, integer, jsonb, text, text, boolean, text, text);
drop function if exists events.attendance_left(events.events, text, uuid);
drop function if exists events.booking_refusal(uuid, text, text);
-- events.register keeps its merge step and needs events.places_taken; the added columns stay with their data.
drop function if exists events.event_places_left(events.events);
drop function if exists events.registration_questions(uuid);
drop function if exists events.event_questions(events.events, events.registration_forms);
drop function if exists events.event_form(events.events);
drop function if exists events.sells_tickets(jsonb);
drop function if exists events.day_edge(text, text, boolean);
-- events.safe_zone stays: the reports of 20270101204500 use it too.
notify pgrst, 'reload schema';

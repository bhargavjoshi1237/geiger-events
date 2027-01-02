-- @up
-- Everyone who orders or registers gets a card in the Contact Book, however the order came in: one card per address, and nothing the team typed is changed.
-- People who leave their address on an event page are saved there too, with when and where they agreed.
-- Depends on: events.contacts, events.contact_activity, events.event_orders, events.registrations, events.message_optouts.

-- 1. Finding somebody's card ----------------------------------------------------
-- Addresses of cards that were merged into another one, so the next order doesn't bring the old card back.
create index if not exists contacts_other_emails_idx on events.contacts using gin ((metadata -> 'otherEmails')) where metadata ? 'otherEmails';

create or replace function events.contact_for_email(p_project uuid, p_email text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select c.id from events.contacts c
   where c.project_id = p_project and c.deleted_at is null
     and (lower(c.email) = lower(btrim(p_email)) or (c.metadata ? 'otherEmails' and (c.metadata -> 'otherEmails') ? lower(btrim(p_email))))
   order by lower(c.email) = lower(btrim(p_email)) desc, c.blocked desc, c.created_at
   limit 1;
$$;

create or replace function events.is_email(p_email text)
returns boolean
language sql immutable set search_path = ''
as $$ select coalesce(p_email, '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(p_email) <= 320; $$;

-- 2. Adding somebody ------------------------------------------------------------
-- A card that's there only gets its blank name and phone filled in. Consent, blocks, tags and everything typed stay as they are.
create or replace function events.remember_contact(p_project uuid, p_email text, p_name text, p_phone text, p_source text, p_event uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_id uuid;
begin
  if p_project is null or not events.is_email(v_email) then return null; end if;
  -- Two orders by one person in the same moment make one card, and neither waits for the other.
  if not pg_try_advisory_xact_lock(hashtextextended('events.contact:' || p_project::text || ':' || v_email, 0)) then return null; end if;
  v_id := events.contact_for_email(p_project, v_email);
  if v_id is not null then
    update events.contacts c
       set name = case when btrim(c.name) = '' then v_name else c.name end,
           phone = case when btrim(coalesce(c.phone, '')) = '' and v_phone <> '' then v_phone else c.phone end
     where c.id = v_id and ((btrim(c.name) = '' and v_name <> '') or (btrim(coalesce(c.phone, '')) = '' and v_phone <> ''));
    return v_id;
  end if;
  insert into events.contacts (project_id, name, email, phone, metadata)
  values (p_project, v_name, v_email, nullif(v_phone, ''), jsonb_build_object('source', p_source, 'sourceEventId', p_event))
  returning id into v_id;
  return v_id;
end;
$$;

-- A problem here never stops an order or a registration, so each trigger keeps its own errors.
create or replace function events.contact_from_order()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if tg_op = 'UPDATE' and lower(btrim(new.buyer_email)) = lower(btrim(old.buyer_email)) then return null; end if;
    perform events.remember_contact(coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id)),
      new.buyer_email, new.buyer_name, null, 'order', new.event_id);
  exception when others then
    raise warning '[contacts] order skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists event_orders_contact on events.event_orders;
create trigger event_orders_contact after insert or update of buyer_email on events.event_orders
  for each row when (new.buyer_email <> '') execute function events.contact_from_order();

create or replace function events.contact_from_registration()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if new.deleted_at is not null then return null; end if;
    if tg_op = 'UPDATE' and lower(btrim(new.email)) = lower(btrim(coalesce(old.email, ''))) and new.phone is not distinct from old.phone then return null; end if;
    perform events.remember_contact(coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id)),
      new.email, new.name, new.phone, 'registration', new.event_id);
  exception when others then
    raise warning '[contacts] registration skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists registrations_contact on events.registrations;
create trigger registrations_contact after insert or update of email, phone on events.registrations
  for each row when (coalesce(new.email, '') <> '') execute function events.contact_from_registration();

-- 3. The email form on an event page ----------------------------------------------
-- Saves an address with the person's yes. It answers the same whether the address was known, blocked or new; false only when the event has no Contact Book.
create or replace function events.capture_contact(p_event uuid, p_email text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_event events.events;
  v_card events.contacts;
  v_out boolean;
begin
  select * into v_event from events.events e where e.id = p_event and e.deleted_at is null;
  if v_event.id is null or v_event.project_id is null or not events.is_email(v_email) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('events.contact:' || v_event.project_id::text || ':' || v_email, 0));
  -- Someone who unsubscribed can only take that back from the link in their own email.
  v_out := exists (select 1 from events.message_optouts o where o.project_id = v_event.project_id and o.channel = 'email' and o.address = v_email);
  select * into v_card from events.contacts c where c.id = events.contact_for_email(v_event.project_id, v_email);
  if v_card.id is null then
    insert into events.contacts (project_id, email, consent_email, consent_updated_at, metadata)
    values (v_event.project_id, v_email, not v_out, now(),
      jsonb_build_object('source', 'page', 'sourceEventId', v_event.id, 'consentFrom', jsonb_build_object('place', 'page', 'eventId', v_event.id, 'at', now())))
    returning * into v_card;
  elsif v_card.blocked then
    return true;
  elsif not v_card.consent_email and not v_out then
    update events.contacts c
       set consent_email = true, consent_updated_at = now(),
           metadata = c.metadata || jsonb_build_object('consentFrom', jsonb_build_object('place', 'page', 'eventId', v_event.id, 'at', now()))
     where c.id = v_card.id;
  end if;
  insert into events.contact_activity (project_id, contact_id, channel, direction, subject, body, metadata)
  select v_event.project_id, v_card.id, 'System', 'Inbound', 'Asked for news',
         'Left their email address on the page of ' || coalesce(nullif(btrim(v_event.name), ''), 'an event') || ' and agreed to get emails.'
           || case when v_out then ' They unsubscribed earlier, so they stay off the mailing list until they undo that from one of your emails.' else '' end,
         jsonb_build_object('source', 'page', 'eventId', v_event.id)
   where not exists (select 1 from events.contact_activity a
                      where a.contact_id = v_card.id and a.metadata->>'source' = 'page' and a.metadata->>'eventId' = v_event.id::text);
  return true;
end;
$$;

-- 4. Merging keeps the addresses --------------------------------------------------
create or replace function events.merge_contacts(p_survivor uuid, p_losers uuid[])
returns events.contacts
language plpgsql
as $$
declare
  r events.contacts;
  v_tags text[] := '{}';
  v_email boolean := false;
  v_sms boolean := false;
  v_blocked boolean := false;
  v_notes jsonb := '[]'::jsonb;
  v_emails jsonb := '[]'::jsonb;
begin
  if p_survivor is null or p_losers is null then
    raise exception 'MERGE_MISSING_ARGS';
  end if;

  select coalesce(array_agg(distinct tg), '{}')
    into v_tags
    from events.contacts c
    cross join lateral unnest(coalesce(c.tags, '{}'::text[])) as tg
    where c.id = p_survivor or c.id = any(p_losers);

  select bool_or(coalesce(consent_email, false)),
         bool_or(coalesce(consent_sms, false)),
         bool_or(coalesce(blocked, false))
    into v_email, v_sms, v_blocked
    from events.contacts
    where id = p_survivor or id = any(p_losers);

  select coalesce(jsonb_agg(n), '[]'::jsonb)
    into v_notes
    from events.contacts c
    cross join lateral jsonb_array_elements(
      coalesce(c.metadata->'notes', '[]'::jsonb)
    ) as n
    where c.id = p_survivor or c.id = any(p_losers);

  -- The other cards' addresses still belong to this person.
  select coalesce(jsonb_agg(distinct x.email), '[]'::jsonb)
    into v_emails
    from (
      select lower(btrim(c.email)) as email from events.contacts c where c.id = any(p_losers)
      union
      select e.value from events.contacts c
        cross join lateral jsonb_array_elements_text(case when jsonb_typeof(c.metadata->'otherEmails') = 'array' then c.metadata->'otherEmails' else '[]'::jsonb end) as e(value)
       where c.id = p_survivor or c.id = any(p_losers)
    ) x
    where x.email <> '' and x.email <> (select lower(btrim(s.email)) from events.contacts s where s.id = p_survivor);

  update events.contact_activity set contact_id = p_survivor
    where contact_id = any(p_losers);
  update events.data_requests set contact_id = p_survivor
    where contact_id = any(p_losers);

  update events.contacts set deleted_at = now()
    where id = any(p_losers);

  update events.contacts s set
      tags = v_tags,
      consent_email = v_email,
      consent_sms = v_sms,
      blocked = v_blocked,
      metadata = jsonb_set(coalesce(s.metadata, '{}'::jsonb), '{notes}', v_notes, true)
        || case when v_emails <> '[]'::jsonb then jsonb_build_object('otherEmails', v_emails) else '{}'::jsonb end
    where s.id = p_survivor
    returning * into r;

  return r;
end;
$$;

-- 5. Who may call what --------------------------------------------------------------
revoke all on function events.contact_for_email(uuid, text) from public, anon, authenticated;
revoke all on function events.remember_contact(uuid, text, text, text, text, uuid) from public, anon, authenticated;
revoke all on function events.contact_from_order() from public, anon, authenticated;
revoke all on function events.contact_from_registration() from public, anon, authenticated;
revoke all on function events.capture_contact(uuid, text) from public, anon, authenticated;
grant execute on function events.capture_contact(uuid, text) to service_role;
grant execute on function events.merge_contacts(uuid, uuid[]) to authenticated;

-- 6. Everyone who ordered or registered before this ------------------------------------
-- An address that has a card, or had one the team deleted or merged, is left alone.
with seen as (
  select coalesce(o.project_id, e.project_id) as project_id, lower(btrim(o.buyer_email)) as email, btrim(coalesce(o.buyer_name, '')) as name, '' as phone,
         o.created_at as at, 'order' as source, o.event_id
    from events.event_orders o join events.events e on e.id = o.event_id
   where coalesce(o.buyer_email, '') <> ''
  union all
  select coalesce(r.project_id, e.project_id), lower(btrim(r.email)), btrim(coalesce(r.name, '')), btrim(coalesce(r.phone, '')), r.created_at, 'registration', r.event_id
    from events.registrations r join events.events e on e.id = r.event_id
   where coalesce(r.email, '') <> '' and r.deleted_at is null
), people as (
  select s.project_id, s.email,
         coalesce((array_agg(s.name order by s.at desc) filter (where s.name <> ''))[1], '') as name,
         (array_agg(s.phone order by s.at desc) filter (where s.phone <> ''))[1] as phone,
         min(s.at) as first_at, (array_agg(s.source order by s.at))[1] as source, (array_agg(s.event_id order by s.at))[1] as event_id
    from seen s join public.projects p on p.id = s.project_id
   where events.is_email(s.email)
   group by s.project_id, s.email
)
insert into events.contacts (project_id, name, email, phone, created_at, metadata)
select p.project_id, p.name, p.email, p.phone, coalesce(p.first_at, now()), jsonb_build_object('source', p.source, 'sourceEventId', p.event_id)
  from people p
 where not exists (select 1 from events.contacts c where c.project_id = p.project_id and lower(btrim(c.email)) = p.email);

notify pgrst, 'reload schema';

-- @down
-- The cards that were added stay: by now the team may have typed in them.
drop trigger if exists registrations_contact on events.registrations;
drop trigger if exists event_orders_contact on events.event_orders;
drop function if exists events.contact_from_registration();
drop function if exists events.contact_from_order();
drop function if exists events.capture_contact(uuid, text);
drop function if exists events.remember_contact(uuid, text, text, text, text, uuid);
drop function if exists events.contact_for_email(uuid, text);
drop function if exists events.is_email(text);
drop index if exists events.contacts_other_emails_idx;
create or replace function events.merge_contacts(p_survivor uuid, p_losers uuid[])
returns events.contacts
language plpgsql
as $$
declare
  r events.contacts;
  v_tags text[] := '{}';
  v_email boolean := false;
  v_sms boolean := false;
  v_blocked boolean := false;
  v_notes jsonb := '[]'::jsonb;
begin
  if p_survivor is null or p_losers is null then
    raise exception 'MERGE_MISSING_ARGS';
  end if;
  select coalesce(array_agg(distinct tg), '{}') into v_tags
    from events.contacts c cross join lateral unnest(coalesce(c.tags, '{}'::text[])) as tg
    where c.id = p_survivor or c.id = any(p_losers);
  select bool_or(coalesce(consent_email, false)), bool_or(coalesce(consent_sms, false)), bool_or(coalesce(blocked, false))
    into v_email, v_sms, v_blocked
    from events.contacts where id = p_survivor or id = any(p_losers);
  select coalesce(jsonb_agg(n), '[]'::jsonb) into v_notes
    from events.contacts c cross join lateral jsonb_array_elements(coalesce(c.metadata->'notes', '[]'::jsonb)) as n
    where c.id = p_survivor or c.id = any(p_losers);
  update events.contact_activity set contact_id = p_survivor where contact_id = any(p_losers);
  update events.data_requests set contact_id = p_survivor where contact_id = any(p_losers);
  update events.contacts set deleted_at = now() where id = any(p_losers);
  update events.contacts s set tags = v_tags, consent_email = v_email, consent_sms = v_sms, blocked = v_blocked,
      metadata = jsonb_set(coalesce(s.metadata, '{}'::jsonb), '{notes}', v_notes, true)
    where s.id = p_survivor returning * into r;
  return r;
end;
$$;
notify pgrst, 'reload schema';

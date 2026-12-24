-- @up
-- Password-protected and private events, for real. The app's unlock route checks the password or invitation and gives the
-- visitor a signed cookie for that one event, plus a short-lived pass the browser sends to these functions as `x-event-pass`.
-- Everything a visitor can read or do on a locked event goes through events.event_page_open().

-- 1. Invited guests ---------------------------------------------------------------
create table if not exists events.event_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  email text not null,
  name text not null default '',
  invited_by uuid,
  sent_at timestamptz,
  opened_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists events_event_invites_email_uniq on events.event_invites (event_id, lower(email));
create index if not exists events_event_invites_project_idx on events.event_invites (project_id);
drop trigger if exists event_invites_touch on events.event_invites;
create trigger event_invites_touch before update on events.event_invites for each row execute function events.touch_updated_at();
alter table events.event_invites enable row level security;
revoke all on events.event_invites from public, anon, authenticated;
grant select on events.event_invites to authenticated;
grant all on events.event_invites to service_role;
drop policy if exists event_invites_staff_read on events.event_invites;
create policy event_invites_staff_read on events.event_invites for select to authenticated
  using (events.event_allows(event_id, 'events.guests.view') or events.event_allows(event_id, 'events.event.edit'));

-- 2. Passes -------------------------------------------------------------------------
create table if not exists events.event_page_passes (
  token_hash text primary key,
  event_id uuid not null references events.events(id) on delete cascade,
  invite_id uuid references events.event_invites(id) on delete cascade,
  fingerprint text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists events_event_page_passes_event_idx on events.event_page_passes (event_id);
create index if not exists events_event_page_passes_expiry_idx on events.event_page_passes (expires_at);
alter table events.event_page_passes enable row level security;
revoke all on events.event_page_passes from public, anon, authenticated;
grant all on events.event_page_passes to service_role;

-- Attendees sign in with a code sent to their address: for events that ask for a sign-in, and for guests of a private event.
create table if not exists events.attendee_codes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists events_attendee_codes_email_idx on events.attendee_codes (event_id, email, created_at desc);
alter table events.attendee_codes enable row level security;
revoke all on events.attendee_codes from public, anon, authenticated;
grant all on events.attendee_codes to service_role;

-- Uses up one try of the newest code. Five wrong tries end it, and a right one can't be used again.
create or replace function events.take_attendee_code(p_event uuid, p_email text, p_hash text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_code events.attendee_codes;
begin
  delete from events.attendee_codes where expires_at < now() - interval '1 day';
  select * into v_code from events.attendee_codes c where c.event_id = p_event and c.email = lower(btrim(p_email)) order by c.created_at desc limit 1 for update;
  if not found or v_code.expires_at <= now() or v_code.attempts >= 5 then return false; end if;
  if v_code.code_hash = p_hash then
    delete from events.attendee_codes c where c.event_id = p_event and c.email = v_code.email;
    return true;
  end if;
  update events.attendee_codes set attempts = attempts + 1 where id = v_code.id;
  return false;
end;
$$;
revoke all on function events.take_attendee_code(uuid, text, text) from public, anon, authenticated;
grant execute on function events.take_attendee_code(uuid, text, text) to service_role;

-- Changes whenever the lock or its password does, which ends every cookie and pass given out before.
create or replace function events.event_lock_fingerprint(p_event uuid, p_visibility text, p_metadata jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select encode(sha256(convert_to(p_event::text || ':' || events.event_page_lock(p_visibility, p_metadata) || ':' ||
    case when events.event_page_lock(p_visibility, p_metadata) = 'password' then coalesce(p_metadata#>>'{access,passwordValue}', '') else '' end, 'utf8')), 'hex');
$$;
revoke all on function events.event_lock_fingerprint(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function events.event_lock_fingerprint(uuid, text, jsonb) to service_role;

create or replace function events.event_page_open(p_event uuid)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_event record;
  v_pass text;
begin
  select e.project_id, e.visibility, e.metadata into v_event from events.events e where e.id = p_event and e.deleted_at is null;
  if not found then return false; end if;
  if events.event_page_lock(v_event.visibility, v_event.metadata) = '' or coalesce(auth.role(), '') = 'service_role' then return true; end if;
  if auth.uid() is not null and (events.can_access_project(v_event.project_id) or events.event_team_role(p_event) is not null) then return true; end if;
  v_pass := nullif(current_setting('request.headers', true), '')::json->>'x-event-pass';
  return coalesce(v_pass, '') <> '' and exists (
    select 1 from events.event_page_passes p
     where p.token_hash = encode(sha256(convert_to(v_pass, 'utf8')), 'hex') and p.event_id = p_event and p.expires_at > now()
       and p.fingerprint = events.event_lock_fingerprint(p_event, v_event.visibility, v_event.metadata));
end;
$$;
revoke all on function events.event_page_open(uuid) from public;
grant execute on function events.event_page_open(uuid) to anon, authenticated, service_role;

create or replace function events.require_open_page(p_event uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_event is not null and not events.event_page_open(p_event) and exists (select 1 from events.events e where e.id = p_event) then
    raise exception 'EVENT_LOCKED' using errcode = '42501';
  end if;
end;
$$;
revoke all on function events.require_open_page(uuid) from public;
grant execute on function events.require_open_page(uuid) to anon, authenticated, service_role;

-- 3. What the server asks ------------------------------------------------------------
-- The lock on an event and whether this person passes it. p_emails are addresses they have proved are theirs.
create or replace function events.event_page_gate(p_event uuid, p_user uuid default null, p_emails text[] default '{}', p_invite uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_event record;
  v_lock text;
  v_emails text[] := array(select lower(btrim(x)) from unnest(coalesce(p_emails, '{}'::text[])) x where btrim(coalesce(x, '')) <> '');
  v_via text;
begin
  select e.project_id, e.visibility, e.metadata, e.status into v_event from events.events e where e.id = p_event and e.deleted_at is null;
  if not found then return null; end if;
  v_lock := events.event_page_lock(v_event.visibility, v_event.metadata);
  if p_user is not null and (events.project_member_access(v_event.project_id, p_user) or events.event_team_role_for(p_event, p_user) is not null) then
    v_via := 'staff';
  elsif v_lock = '' then
    v_via := 'open';
  elsif v_lock = 'private' then
    if exists (select 1 from events.event_invites i where i.event_id = p_event and i.revoked_at is null and (i.id = p_invite or lower(i.email) = any (v_emails))) then
      v_via := 'invited';
    elsif cardinality(v_emails) > 0 and (
      exists (select 1 from events.registrations r where r.event_id = p_event and r.deleted_at is null
        and r.status not in ('Declined', 'Cancelled') and lower(r.email) = any (v_emails))
      or exists (select 1 from events.event_orders o where o.event_id = p_event and o.cancelled_at is null
        and coalesce(o.status, 'confirmed') not in ('cancelled', 'refunded') and lower(o.buyer_email) = any (v_emails))) then
      v_via := 'guest';
    end if;
  end if;
  return jsonb_build_object(
    'lock', v_lock, 'via', v_via, 'projectId', v_event.project_id, 'draft', coalesce(v_event.status, 'Draft') = 'Draft',
    'fingerprint', events.event_lock_fingerprint(p_event, v_event.visibility, v_event.metadata),
    'requireSignin', coalesce(v_event.metadata#>>'{access,requireSignin}', 'false') = 'true');
end;
$$;
revoke all on function events.event_page_gate(uuid, uuid, text[], uuid) from public, anon, authenticated;
grant execute on function events.event_page_gate(uuid, uuid, text[], uuid) to service_role;

-- Compared here so the password itself never leaves the database.
create or replace function events.check_event_password(p_event uuid, p_password text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.id = p_event and e.deleted_at is null and events.event_page_lock(e.visibility, e.metadata) = 'password'
       and sha256(convert_to(e.metadata#>>'{access,passwordValue}', 'utf8')) = sha256(convert_to(coalesce(p_password, ''), 'utf8')));
$$;
revoke all on function events.check_event_password(uuid, text) from public, anon, authenticated;
grant execute on function events.check_event_password(uuid, text) to service_role;

create or replace function events.grant_event_pass(p_event uuid, p_hash text, p_fingerprint text, p_expires timestamptz, p_invite uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into events.event_page_passes (token_hash, event_id, invite_id, fingerprint, expires_at) values (p_hash, p_event, p_invite, p_fingerprint, p_expires)
  on conflict (token_hash) do update set expires_at = greatest(events.event_page_passes.expires_at, excluded.expires_at);
  delete from events.event_page_passes where expires_at < now() - interval '1 day';
end;
$$;
revoke all on function events.grant_event_pass(uuid, text, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function events.grant_event_pass(uuid, text, text, timestamptz, uuid) to service_role;

-- Withdrawing an invitation ends the visits it opened.
create or replace function events.on_invite_revoked()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from events.event_page_passes where invite_id = new.id;
  return null;
end;
$$;
revoke all on function events.on_invite_revoked() from public, anon, authenticated;
drop trigger if exists event_invites_revoked on events.event_invites;
create trigger event_invites_revoked after update of revoked_at on events.event_invites
  for each row when (new.revoked_at is not null) execute function events.on_invite_revoked();

-- 4. The lock on everything a visitor can call ----------------------------------------
create or replace function events.public_event(p_event_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select case when events.event_page_open(e.id) then events.public_event_json(e) || jsonb_build_object('sale_defaults', events.sale_defaults(e))
    else jsonb_build_object('id', e.id, 'locked', events.event_page_lock(e.visibility, e.metadata)) end
  from events.events e
  where e.id = p_event_id and e.deleted_at is null and coalesce(e.status, 'Draft') <> 'Draft';
$$;

-- These answer only while the event's page is open to the caller. The check is added to each function as it stands now,
-- so its own migration stays the place to change the rest of it.
do $$
declare
  v_fn record;
  v_new text;
begin
  for v_fn in
    select p.oid, p.proname, l.lanname, pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
     where n.nspname = 'events' and l.lanname = 'plpgsql'
       and p.proname = any (array['public_event_seat_map', 'public_event_hall_map', 'public_event_access_code', 'public_event_discount', 'resolve_lines_discount',
         'hold_seats', 'hold_booths', 'submit_dietary_request', 'save_ticket_answers', 'public_affiliate_ref'])
       and pg_get_function_identity_arguments(p.oid) like 'p_event_id uuid%'
  loop
    if v_fn.def like '%require_open_page%' then continue; end if;
    v_new := regexp_replace(v_fn.def, '(\n\s*begin\s*\n)', E'\\1  perform events.require_open_page(p_event_id);\n', 'i');
    if v_new = v_fn.def then raise exception 'Could not add the page lock to events.%', v_fn.proname; end if;
    execute v_new;
  end loop;
end;
$$;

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
    and ((coalesce(e.status, 'Draft') <> 'Draft' and events.event_page_open(e.id))
      or coalesce(auth.role(), '') = 'service_role'
      or (auth.uid() is not null and (events.can_access_project(e.project_id) or events.event_team_role(e.id) is not null)));
$$;

-- Whether an address is on the waitlist is the guest's business; only the server asks now.
revoke all on function events.has_waitlisted_registration(uuid, text) from public, anon, authenticated;
grant execute on function events.has_waitlisted_registration(uuid, text) to service_role;

create or replace function events.sponsor_form_open(p_event_id uuid, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = events, public
as $$
  select exists (
    select 1 from events.events e
    where e.id = p_event_id and e.project_id = p_project_id
      and e.deleted_at is null and events.event_page_open(e.id)
      and e.metadata#>'{sponsorshipPage,enabled}' = 'true'::jsonb
      and coalesce(e.metadata#>'{sponsorshipPage,formEnabled}' <> 'false'::jsonb, true)
  );
$$;

create or replace function events.package_form_open(p_event_id uuid, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.id = p_event_id and e.project_id = p_project_id and e.deleted_at is null
       and coalesce(e.status, 'Draft') <> 'Draft' and events.event_page_open(e.id));
$$;
revoke all on function events.package_form_open(uuid, uuid) from public;
grant execute on function events.package_form_open(uuid, uuid) to anon, authenticated, service_role;
drop policy if exists package_enquiries_public_insert on events.package_enquiries;
create policy package_enquiries_public_insert on events.package_enquiries for insert to anon, authenticated
  with check (status = 'new' and deleted_at is null and events.package_form_open(event_id, project_id));

notify pgrst, 'reload schema';

-- @down
drop policy if exists package_enquiries_public_insert on events.package_enquiries;
create policy package_enquiries_public_insert on events.package_enquiries for insert to anon, authenticated with check (true);
drop function if exists events.package_form_open(uuid, uuid);
grant execute on function events.has_waitlisted_registration(uuid, text) to anon, authenticated;
drop trigger if exists event_invites_revoked on events.event_invites;
drop function if exists events.on_invite_revoked();
drop function if exists events.grant_event_pass(uuid, text, text, timestamptz, uuid);
drop function if exists events.check_event_password(uuid, text);
drop function if exists events.event_page_gate(uuid, uuid, text[], uuid);
-- events.event_page_open and events.require_open_page stay, without passes: the visitor functions above still call them.
create or replace function events.event_page_open(p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.id = p_event and e.deleted_at is null
       and (events.event_page_lock(e.visibility, e.metadata) = '' or coalesce(auth.role(), '') = 'service_role'
         or (auth.uid() is not null and events.can_access_project(e.project_id))));
$$;
drop function if exists events.event_lock_fingerprint(uuid, text, jsonb);
drop function if exists events.take_attendee_code(uuid, text, text);
drop table if exists events.attendee_codes;
drop table if exists events.event_page_passes;
drop table if exists events.event_invites;
notify pgrst, 'reload schema';

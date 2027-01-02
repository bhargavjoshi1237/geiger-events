-- @up
-- What the team should hear about and nobody told them: someone asking for approval, a guest writing in the members portal, stock running low.
-- The guest hears when the team answers their message. Triggers queue one row per piece of news; the app's "notices.send" job sends it.
-- * notice_key is unique, so nothing is told twice. Several things in a short time become one notice.
-- * Nothing is queued for what happened before this.
-- Depends on: events.registrations, events.portal_threads, events.portal_thread_messages, events.inventory_items, events.member_blocked, events.queue_guest_email.

-- 1. The queue ------------------------------------------------------------------
create table if not exists events.notices (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid references events.events(id) on delete cascade,
  kind text not null check (kind in ('approval', 'guest_message', 'team_reply', 'low_stock')),
  notice_key text not null unique,
  -- What the notice is about, so the next one can wait for it: an event, a conversation or an item.
  subject_id uuid not null,
  ref jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'skipped', 'failed')),
  send_after timestamptz not null default now(),
  attempts integer not null default 0,
  lease_until timestamptz,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notices_due_idx on events.notices (send_after) where status in ('queued', 'sending');
create index if not exists notices_subject_idx on events.notices (kind, subject_id, created_at desc);
create index if not exists notices_project_idx on events.notices (project_id);
create index if not exists notices_event_idx on events.notices (event_id);

alter table events.notices enable row level security;
revoke all on events.notices from public, anon, authenticated;
grant all on events.notices to service_role;

-- Adds a notice. One that's still waiting covers what comes after it, and the next waits until p_gap after the last.
create or replace function events.queue_notice(p_project uuid, p_event uuid, p_kind text, p_subject uuid, p_key text, p_ref jsonb, p_wait interval, p_gap interval)
returns void
language sql security definer set search_path = ''
as $$
  insert into events.notices (project_id, event_id, kind, subject_id, notice_key, ref, send_after)
  select p_project, p_event, p_kind, p_subject, p_key, coalesce(p_ref, '{}'::jsonb),
         greatest(now() + p_wait, (select max(n.sent_at) from events.notices n where n.kind = p_kind and n.subject_id = p_subject) + p_gap)
   where p_project is not null
     and not exists (select 1 from events.notices n where n.kind = p_kind and n.subject_id = p_subject and n.status = 'queued')
  on conflict (notice_key) do nothing;
$$;

create or replace function events.claim_notices(p_limit integer default 20, p_lease_seconds integer default 120)
returns setof events.notices
language plpgsql security definer set search_path = ''
as $$
begin
  update events.notices n set status = 'failed', last_error = coalesce(n.last_error, 'interrupted'), lease_until = null, updated_at = now()
   where n.status = 'sending' and n.lease_until < now() and n.attempts >= 5;
  return query
    update events.notices n
       set status = 'sending', attempts = n.attempts + 1, lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
     where n.id in (
       select d.id from events.notices d
        where (d.status = 'queued' and d.send_after <= now()) or (d.status = 'sending' and d.lease_until < now())
        order by d.send_after
        limit greatest(1, least(coalesce(p_limit, 20), 100))
        for update skip locked)
    returning n.*;
end;
$$;

-- Who on the team gets the email: the people the bell rings for, and the hosts of the event it's about.
create or replace function events.notice_people(p_project uuid, p_event uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$
  with managers as (
    select u.id, u.email::text as email
      from public.projects p
      join public.organization_users ou on ou."organization" = p.organization_id
      join auth.users u on u.id = ou."user"
     where p.id = p_project and lower(ou.role::text) in ('owner', 'admin', 'manager')
  ), people as (
    select * from managers
    union all
    select u.id, u.email::text from public.projects p join auth.users u on u.id = p.created_by
     where p.id = p_project and not exists (select 1 from managers)
    union all
    select t.user_id, t.email from events.event_team_members t
     where p_event is not null and t.event_id = p_event and t.deleted_at is null and t.status = 'active' and t.role in ('Owner', 'Admin', 'Co-host')
  )
  select coalesce(array_agg(distinct lower(btrim(x.email))), '{}') from people x
   where x.email like '%_@_%' and (x.id is null or not events.member_blocked(p_project, x.id));
$$;

-- 2. What queues a notice ---------------------------------------------------------
-- A problem here never stops the change that caused it, so each trigger keeps its own errors.
create or replace function events.notice_on_registration()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if new.deleted_at is null and coalesce(new.source, '') <> 'Import' then
      -- The first request goes out at once; a rush after it is one email an hour.
      perform events.queue_notice(coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id)), new.event_id,
        'approval', new.event_id, 'approval:' || new.id::text, jsonb_build_object('since', new.created_at), interval '0', interval '1 hour');
    end if;
  exception when others then
    raise warning '[notices] approval skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists registrations_notice on events.registrations;
create trigger registrations_notice after insert on events.registrations
  for each row when (new.status = 'Pending') execute function events.notice_on_registration();

create or replace function events.notice_on_thread_message()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  t events.portal_threads;
begin
  begin
    select * into t from events.portal_threads where id = new.thread_id;
    if t.id is null or t.project_id is null then return null; end if;
    if new.sender = 'member' then
      -- A guest who writes again before anyone has read it was already announced, unless that was half a day ago.
      if not t.organiser_unread or not exists (
        select 1 from events.notices n where n.kind = 'guest_message' and n.subject_id = t.id and n.created_at > now() - interval '12 hours') then
        perform events.queue_notice(t.project_id, t.event_id, 'guest_message', t.id, 'guest_message:' || new.id::text,
          jsonb_build_object('messageId', new.id), interval '0', interval '5 minutes');
      end if;
    elsif new.sender = 'organiser' and exists (select 1 from events.portal_thread_messages m where m.thread_id = t.id and m.sender = 'member') then
      -- Only an answer: a message sent to many people at once isn't one. It waits a little, in case the guest is reading along.
      perform events.queue_notice(t.project_id, t.event_id, 'team_reply', t.id, 'team_reply:' || new.id::text,
        jsonb_build_object('messageId', new.id), interval '2 minutes', interval '15 minutes');
    end if;
  exception when others then
    raise warning '[notices] message skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists portal_thread_messages_notice on events.portal_thread_messages;
create trigger portal_thread_messages_notice after insert on events.portal_thread_messages
  for each row execute function events.notice_on_thread_message();

-- One alert when stock reaches its "Reorder at" number from above. 0 means no alert, and it has to be restocked before the next one.
create or replace function events.notice_on_stock()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if not exists (select 1 from events.notices n where n.kind = 'low_stock' and n.subject_id = new.id and n.created_at > now() - interval '1 hour') then
      perform events.queue_notice(new.project_id, null, 'low_stock', new.id, 'low_stock:' || new.id::text || ':' || gen_random_uuid()::text,
        '{}'::jsonb, interval '0', interval '0');
    end if;
  exception when others then
    raise warning '[notices] stock skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists inventory_items_notice on events.inventory_items;
create trigger inventory_items_notice after update of on_hand on events.inventory_items
  for each row when (new.reorder_point > 0 and old.on_hand > new.reorder_point and new.on_hand <= new.reorder_point and new.active and new.deleted_at is null)
  execute function events.notice_on_stock();

-- 3. The app's own copy first --------------------------------------------------------
-- Same as before, except that the request and waitlist emails wait two minutes, so one the app sends itself is never sent again from here.
create or replace function events.guest_email_on_registration()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text;
  v_date date;
  v_from text := case when tg_op = 'UPDATE' then old.status end;
begin
  begin
    if new.deleted_at is not null or new.status is not distinct from v_from then return null; end if;
    if tg_op = 'INSERT' and new.source = 'Import' then return null; end if;
    v_kind := case
      when new.status = 'Confirmed' and v_from in ('Pending', 'Waitlisted') then 'registration_approved'
      when new.status = 'Confirmed' and v_from is null then 'registration_confirmed'
      when new.status = 'Pending' and v_from is null then 'registration_pending'
      when new.status = 'Declined' and v_from in ('Pending', 'Waitlisted') then 'registration_declined'
      when new.status = 'Waitlisted' then 'waitlist_joined'
    end;
    if v_kind is null then return null; end if;
    select e.event_date into v_date from events.events e where e.id = new.event_id and e.deleted_at is null;
    if not found or coalesce(v_date, current_date) < current_date then return null; end if;
    perform events.queue_guest_email(new.project_id, new.event_id, v_kind, new.email,
      'registration:' || new.id::text || ':' || new.status,
      jsonb_build_object('registrationId', new.id, 'previous', v_from),
      now() + case v_kind when 'registration_approved' then interval '5 minutes' when 'registration_declined' then interval '0' else interval '2 minutes' end);
  exception when others then
    raise warning '[guest_emails] registration skipped: %', sqlerrm;
  end;
  return null;
end;
$$;

-- 4. Who may call what ------------------------------------------------------------------
revoke all on function events.queue_notice(uuid, uuid, text, uuid, text, jsonb, interval, interval) from public, anon, authenticated;
revoke all on function events.claim_notices(integer, integer) from public, anon, authenticated;
revoke all on function events.notice_people(uuid, uuid) from public, anon, authenticated;
revoke all on function events.notice_on_registration() from public, anon, authenticated;
revoke all on function events.notice_on_thread_message() from public, anon, authenticated;
revoke all on function events.notice_on_stock() from public, anon, authenticated;
revoke all on function events.guest_email_on_registration() from public, anon, authenticated;
grant execute on function events.claim_notices(integer, integer) to service_role;
grant execute on function events.notice_people(uuid, uuid) to service_role;

notify pgrst, 'reload schema';

-- @down
drop trigger if exists inventory_items_notice on events.inventory_items;
drop trigger if exists portal_thread_messages_notice on events.portal_thread_messages;
drop trigger if exists registrations_notice on events.registrations;
drop function if exists events.notice_on_stock();
drop function if exists events.notice_on_thread_message();
drop function if exists events.notice_on_registration();
drop function if exists events.notice_people(uuid, uuid);
drop function if exists events.claim_notices(integer, integer);
drop function if exists events.queue_notice(uuid, uuid, text, uuid, text, jsonb, interval, interval);
drop table if exists events.notices;
-- The two-minute wait in guest_email_on_registration() stays: it's harmless on its own.
notify pgrst, 'reload schema';

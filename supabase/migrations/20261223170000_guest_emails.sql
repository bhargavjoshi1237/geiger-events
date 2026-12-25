-- @up
-- Emails guests rely on: registration decisions, waitlist, event changes and cancellations, order and refund news, reminders and alerts.
-- Triggers queue one row per message; the app's /api/internal/guest-emails route writes and sends it.
-- * dedupe_key is unique, so a retry or a second trigger never queues the same message twice.
-- * Nothing is queued for changes made before this migration.
-- * pg_cron wakes the app through pg_net. The address and secret come from Supabase Vault; until both exist every run is a no-op:
--     select vault.create_secret('<CRON_SECRET>', 'events_cron_secret');
--     select vault.create_secret('https://<app host>/events', 'events_app_url');
--   Use the app's own host, not geiger.studio: the suite sign-in gate would redirect the call.
-- Depends on: pg_cron, pg_net and supabase_vault for the schedule (skipped with a notice where pg_cron is missing).

-- 1. The queue ----------------------------------------------------------------
create table if not exists events.guest_emails (
  id uuid primary key default gen_random_uuid(),
  project_id uuid,
  event_id uuid references events.events (id) on delete cascade,
  kind text not null,
  to_email text not null,
  dedupe_key text not null unique,
  ref jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'skipped', 'failed')),
  send_after timestamptz not null default now(),
  attempts integer not null default 0,
  lease_until timestamptz,
  last_error text,
  provider_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists guest_emails_due_idx on events.guest_emails (send_after) where status in ('queued', 'sending');
create index if not exists guest_emails_event_idx on events.guest_emails (event_id, kind, created_at desc);
create index if not exists guest_emails_project_idx on events.guest_emails (project_id, created_at desc);

alter table events.guest_emails enable row level security;
revoke all on events.guest_emails from public, anon, authenticated;
grant select on events.guest_emails to authenticated;
grant all on events.guest_emails to service_role;
drop policy if exists guest_emails_member_read on events.guest_emails;
create policy guest_emails_member_read on events.guest_emails
  for select to authenticated
  using (events.can_access_project(project_id));

-- 2. Queueing and claiming ----------------------------------------------------
create or replace function events.queue_guest_email(
  p_project_id uuid, p_event_id uuid, p_kind text, p_to text, p_key text,
  p_ref jsonb default '{}'::jsonb, p_send_after timestamptz default now()
)
returns void
language sql security definer set search_path = ''
as $$
  insert into events.guest_emails (project_id, event_id, kind, to_email, dedupe_key, ref, send_after)
  select p_project_id, p_event_id, p_kind, lower(btrim(p_to)), p_key, coalesce(p_ref, '{}'::jsonb), coalesce(p_send_after, now())
  where coalesce(p_to, '') like '%_@_%' and p_key is not null
  on conflict (dedupe_key) do nothing;
$$;

-- Everyone holding a place: ticket buyers and confirmed guests, plus the ones still waiting when asked for.
create or replace function events.event_guest_addresses(p_event_id uuid, p_waiting boolean default false)
returns setof text
language sql stable security definer set search_path = ''
as $$
  select lower(btrim(o.buyer_email)) from events.event_orders o
   where o.event_id = p_event_id and o.cancelled_at is null and coalesce(o.status, 'confirmed') in ('confirmed', 'paid')
     and coalesce(o.buyer_email, '') <> ''
  union
  select lower(btrim(r.email)) from events.registrations r
   where r.event_id = p_event_id and r.deleted_at is null and coalesce(r.email, '') <> ''
     and (r.status in ('Confirmed', 'Checked-in') or (p_waiting and r.status in ('Pending', 'Waitlisted')));
$$;

create or replace function events.claim_guest_emails(p_limit integer default 50, p_lease_seconds integer default 120)
returns setof events.guest_emails
language plpgsql security definer set search_path = ''
as $$
begin
  update events.guest_emails g set status = 'failed', last_error = coalesce(g.last_error, 'interrupted'), lease_until = null, updated_at = now()
   where g.status = 'sending' and g.lease_until < now() and g.attempts >= 5;
  return query
    update events.guest_emails g
       set status = 'sending', attempts = g.attempts + 1, lease_until = now() + make_interval(secs => p_lease_seconds), updated_at = now()
     where g.id in (
       select d.id from events.guest_emails d
        where (d.status = 'queued' and d.send_after <= now()) or (d.status = 'sending' and d.lease_until < now())
        order by d.send_after
        limit greatest(1, least(coalesce(p_limit, 50), 200))
        for update skip locked)
    returning g.*;
end;
$$;

-- The registrations and orders behind a batch of addresses, however the guest capitalised theirs.
create or replace function events.guest_email_context(p_event_ids uuid[], p_emails text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'registrations', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'event_id', r.event_id, 'name', r.name, 'email', r.email, 'status', r.status,
        'waitlist_position', r.waitlist_position, 'deleted_at', r.deleted_at, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
      from events.registrations r where r.event_id = any (p_event_ids) and lower(btrim(r.email)) = any (p_emails)),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'event_id', o.event_id, 'buyer_name', o.buyer_name, 'buyer_email', o.buyer_email,
        'ticket_name', o.ticket_name, 'total', o.total, 'status', o.status, 'cancelled_at', o.cancelled_at, 'created_at', o.created_at) order by o.created_at desc), '[]'::jsonb)
      from events.event_orders o where o.event_id = any (p_event_ids) and lower(btrim(o.buyer_email)) = any (p_emails)));
$$;

-- One reminder per guest for the event's current date; p_due is the moment it became due.
create or replace function events.queue_event_reminders(p_event_id uuid, p_due timestamptz)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into events.guest_emails (project_id, event_id, kind, to_email, dedupe_key, ref)
  select e.project_id, e.id, 'event_reminder', a.email,
         'event_reminder:' || e.id::text || ':' || coalesce(e.event_date::text, '') || ':' || a.email, jsonb_build_object('due', p_due)
    from events.events e cross join lateral events.event_guest_addresses(e.id) a(email)
   where e.id = p_event_id and e.deleted_at is null and a.email like '%_@_%'
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 3. What queues a message ----------------------------------------------------
-- A mail problem never fails the change that caused it, so each trigger keeps its own errors.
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
    -- A new sign-up waits for the ticket email that covers it; an approval waits for the one the dashboard sends itself.
    perform events.queue_guest_email(new.project_id, new.event_id, v_kind, new.email,
      'registration:' || new.id::text || ':' || new.status,
      jsonb_build_object('registrationId', new.id, 'previous', v_from),
      now() + case v_kind when 'registration_confirmed' then interval '2 minutes' when 'registration_approved' then interval '5 minutes' else interval '0' end);
  exception when others then
    raise warning '[guest_emails] registration skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists registrations_guest_email on events.registrations;
create trigger registrations_guest_email after insert or update of status on events.registrations
  for each row execute function events.guest_email_on_registration();

create or replace function events.guest_email_on_order()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if old.cancelled_at is null and coalesce(old.status, '') <> 'cancelled' and (new.cancelled_at is not null or new.status = 'cancelled') then
      perform events.queue_guest_email(new.project_id, new.event_id, 'order_cancelled', new.buyer_email,
        'order_cancelled:' || new.id::text, jsonb_build_object('orderId', new.id), now() + interval '2 minutes');
    end if;
  exception when others then
    raise warning '[guest_emails] order skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists event_orders_guest_email on events.event_orders;
create trigger event_orders_guest_email after update of status, cancelled_at on events.event_orders
  for each row execute function events.guest_email_on_order();

create or replace function events.guest_email_on_refund_request()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_email text;
begin
  begin
    if new.deleted_at is not null or (tg_op = 'UPDATE' and new.status is not distinct from old.status) then return null; end if;
    v_email := coalesce(nullif(new.buyer_email, ''), (select o.buyer_email from events.event_orders o where o.id = new.order_id));
    if tg_op = 'INSERT' and coalesce(new.metadata->>'source', '') <> 'organizer' and new.status not in ('Denied', 'Refunded') then
      perform events.queue_guest_email(new.project_id, new.event_id, 'refund_requested', v_email, 'refund_requested:' || new.id::text,
        jsonb_build_object('refundRequestId', new.id, 'orderId', new.order_id));
    elsif new.status = 'Denied' then
      perform events.queue_guest_email(new.project_id, new.event_id, 'refund_declined', v_email, 'refund_declined:' || new.id::text,
        jsonb_build_object('refundRequestId', new.id, 'orderId', new.order_id));
    end if;
  exception when others then
    raise warning '[guest_emails] refund request skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists refund_requests_guest_email on events.refund_requests;
create trigger refund_requests_guest_email after insert or update of status on events.refund_requests
  for each row execute function events.guest_email_on_refund_request();

create or replace function events.guest_email_on_refund()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if new.deleted_at is null and new.status = 'Issued' and (tg_op = 'INSERT' or old.status is distinct from 'Issued') then
      perform events.queue_guest_email(new.project_id, new.event_id, 'refund_processed',
        (select o.buyer_email from events.event_orders o where o.id = new.order_id), 'refund_processed:' || new.id::text,
        jsonb_build_object('refundId', new.id, 'orderId', new.order_id, 'amount', new.amount));
    end if;
  exception when others then
    raise warning '[guest_emails] refund skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists order_refunds_guest_email on events.order_refunds;
create trigger order_refunds_guest_email after insert or update of status on events.order_refunds
  for each row execute function events.guest_email_on_refund();

-- Both wait ten minutes: a burst of edits sends one email with the final details, and a cancellation can still be taken back.
create or replace function events.guest_email_on_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_before jsonb;
  v_link text := coalesce(new.metadata#>>'{hybrid,joinLink}', '');
begin
  begin
    if coalesce(new.event_date, current_date) < current_date and coalesce(old.event_date, current_date) < current_date then return null; end if;
    if coalesce(old.status, 'Draft') in ('Draft', 'Ended') and new.status is not distinct from old.status then return null; end if;

    if (old.deleted_at is null and new.deleted_at is not null) or (coalesce(old.status, '') <> 'Cancelled' and new.status = 'Cancelled') then
      insert into events.guest_emails (project_id, event_id, kind, to_email, dedupe_key, ref, send_after)
      select new.project_id, new.id, 'event_cancelled', a.email, 'event_cancelled:' || new.id::text || ':' || a.email, '{}'::jsonb, now() + interval '10 minutes'
        from events.event_guest_addresses(new.id, true) a(email)
      on conflict (dedupe_key) do update set status = 'queued', send_after = excluded.send_after, attempts = 0, last_error = null, updated_at = now()
        where events.guest_emails.status = 'skipped';
      return null;
    end if;
    if new.deleted_at is not null or coalesce(new.status, 'Draft') in ('Draft', 'Ended', 'Cancelled') then return null; end if;

    if row(old.event_date, old.event_time, old.timezone, old.venue, old.address, old.city)
       is distinct from row(new.event_date, new.event_time, new.timezone, new.venue, new.address, new.city)
       or (coalesce(new.type, '') in ('Online', 'Hybrid') and v_link <> '' and v_link is distinct from coalesce(old.metadata#>>'{hybrid,joinLink}', '')) then
      -- Compared with the details guests last heard, not with the edit before this one.
      select g.ref->'before' into v_before from events.guest_emails g
       where g.event_id = new.id and g.kind = 'event_updated' and g.status = 'queued' order by g.created_at limit 1;
      delete from events.guest_emails g where g.event_id = new.id and g.kind = 'event_updated' and g.status = 'queued';
      v_before := coalesce(v_before, jsonb_build_object('event_date', old.event_date, 'event_time', old.event_time, 'timezone', old.timezone,
        'venue', old.venue, 'address', old.address, 'city', old.city, 'joinLink', coalesce(old.metadata#>>'{hybrid,joinLink}', '')));
      insert into events.guest_emails (project_id, event_id, kind, to_email, dedupe_key, ref, send_after)
      select new.project_id, new.id, 'event_updated', a.email, 'event_updated:' || new.id::text || ':' || txid_current()::text || ':' || a.email,
             jsonb_build_object('before', v_before), now() + interval '10 minutes'
        from events.event_guest_addresses(new.id) a(email)
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning '[guest_emails] event change skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists events_guest_email on events.events;
create trigger events_guest_email after update on events.events
  for each row execute function events.guest_email_on_event();

revoke all on function events.queue_guest_email(uuid, uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function events.event_guest_addresses(uuid, boolean) from public, anon, authenticated;
revoke all on function events.claim_guest_emails(integer, integer) from public, anon, authenticated;
revoke all on function events.guest_email_context(uuid[], text[]) from public, anon, authenticated;
revoke all on function events.queue_event_reminders(uuid, timestamptz) from public, anon, authenticated;
revoke all on function events.guest_email_on_registration() from public, anon, authenticated;
revoke all on function events.guest_email_on_order() from public, anon, authenticated;
revoke all on function events.guest_email_on_refund_request() from public, anon, authenticated;
revoke all on function events.guest_email_on_refund() from public, anon, authenticated;
revoke all on function events.guest_email_on_event() from public, anon, authenticated;
grant execute on function events.queue_guest_email(uuid, uuid, text, text, text, jsonb, timestamptz) to service_role;
grant execute on function events.event_guest_addresses(uuid, boolean) to service_role;
grant execute on function events.claim_guest_emails(integer, integer) to service_role;
grant execute on function events.queue_event_reminders(uuid, timestamptz) to service_role;
grant execute on function events.guest_email_context(uuid[], text[]) to service_role;

-- 4. The schedule -------------------------------------------------------------
-- POSTs one app route with the scheduler's bearer secret; null when the vault entries aren't set yet.
create or replace function events.call_scheduled_route(p_path text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select max(s.decrypted_secret) filter (where s.name = 'events_app_url'),
         max(s.decrypted_secret) filter (where s.name = 'events_cron_secret')
    into v_url, v_secret
    from vault.decrypted_secrets s
   where s.name in ('events_app_url', 'events_cron_secret');
  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then return null; end if;
  return net.http_post(
    url := rtrim(btrim(v_url), '/') || p_path,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || btrim(v_secret)),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
end;
$$;
revoke all on function events.call_scheduled_route(text) from public, anon, authenticated, service_role;

do $$
begin
  if to_regprocedure('cron.schedule(text, text, text)') is null then
    raise notice 'pg_cron is not installed: the guest email jobs were not created';
    return;
  end if;
  perform cron.schedule('events-guest-emails', '* * * * *',
    $job$select events.call_scheduled_route('/api/internal/guest-emails') where exists (select 1 from events.guest_emails where status in ('queued', 'sending') and send_after <= now())$job$);
  perform cron.schedule('events-guest-emails-plan', '*/10 * * * *',
    $job$select events.call_scheduled_route('/api/internal/guest-emails/plan')$job$);
end;
$$;

notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_job text;
begin
  if to_regclass('cron.job') is null then return; end if;
  for v_job in select jobname from cron.job where jobname in ('events-guest-emails', 'events-guest-emails-plan') loop
    perform cron.unschedule(v_job);
  end loop;
end;
$$;
drop function if exists events.call_scheduled_route(text);
drop trigger if exists events_guest_email on events.events;
drop trigger if exists order_refunds_guest_email on events.order_refunds;
drop trigger if exists refund_requests_guest_email on events.refund_requests;
drop trigger if exists event_orders_guest_email on events.event_orders;
drop trigger if exists registrations_guest_email on events.registrations;
drop function if exists events.guest_email_on_event();
drop function if exists events.guest_email_on_refund();
drop function if exists events.guest_email_on_refund_request();
drop function if exists events.guest_email_on_order();
drop function if exists events.guest_email_on_registration();
drop function if exists events.queue_event_reminders(uuid, timestamptz);
drop function if exists events.guest_email_context(uuid[], text[]);
drop function if exists events.claim_guest_emails(integer, integer);
drop function if exists events.event_guest_addresses(uuid, boolean);
drop function if exists events.queue_guest_email(uuid, uuid, text, text, text, jsonb, timestamptz);
drop table if exists events.guest_emails;
notify pgrst, 'reload schema';

-- @up
-- Workflows and drip sequences that really run.
-- * automation_events is an outbox: triggers write a row only when something active is waiting for that kind of event, and a job reads it.
-- * A workflow or sequence starts working when someone switches it on after this release (activated_at), so nothing that was
--   marked active while no engine existed starts writing to guests by itself.

-- 1. Switching on ----------------------------------------------------------------
alter table events.workflows add column if not exists activated_at timestamptz;
alter table events.campaign_assets add column if not exists activated_at timestamptz;

create or replace function events.workflow_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.run_count := 0;
      new.last_run_at := null;
      new.activated_at := null;
    else
      new.run_count := old.run_count;
      new.last_run_at := old.last_run_at;
      new.activated_at := old.activated_at;
      new.project_id := old.project_id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists workflow_guard on events.workflows;
create trigger workflow_guard before insert or update on events.workflows for each row execute function events.workflow_guard();

-- Runs after the guard (triggers fire in name order), and only when the switch itself is written.
create or replace function events.workflow_switch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_table_name = 'workflows' then
    new.activated_at := case when new.status = 'Active' then coalesce(new.activated_at, now()) end;
  else
    new.activated_at := case when new.active then coalesce(new.activated_at, now()) end;
  end if;
  return new;
end;
$$;
drop trigger if exists workflow_switch on events.workflows;
create trigger workflow_switch before insert or update of status on events.workflows for each row execute function events.workflow_switch();
drop trigger if exists campaign_assets_switch on events.campaign_assets;
create trigger campaign_assets_switch before insert or update of active on events.campaign_assets for each row execute function events.workflow_switch();

-- 2. What happened ---------------------------------------------------------------
create table if not exists events.automation_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  type text not null,
  event_id uuid,
  -- Set when a planned event is meant for one workflow only.
  workflow_id uuid,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text not null unique,
  attempts integer not null default 0,
  lease_until timestamptz,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists automation_events_open_idx on events.automation_events (created_at) where processed_at is null;
create index if not exists automation_events_done_idx on events.automation_events (processed_at) where processed_at is not null;
alter table events.automation_events enable row level security;
revoke all on events.automation_events from public, anon, authenticated;
grant all on events.automation_events to service_role;

create or replace function events.automation_wants(p_project uuid, p_type text, p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_project is not null and (
    exists (
      select 1 from events.workflows w
       where w.project_id = p_project and w.status = 'Active' and w.activated_at is not null and w.deleted_at is null
         and w.trigger = p_type and (w.scope <> 'event' or w.event_id = p_event))
    or (p_type in ('registration.submitted', 'ticket.purchased', 'rsvp.confirmed') and exists (
      select 1 from events.campaign_assets s
       where s.project_id = p_project and s.module = 'sequence' and s.active and s.activated_at is not null and s.deleted_at is null
         and coalesce(s.config ->> 'trigger', 'registration') = case when p_type = 'rsvp.confirmed' then 'rsvp' else 'registration' end
         and (coalesce(s.config ->> 'eventId', '') = '' or s.config ->> 'eventId' = p_event::text)))
  );
$$;

create or replace function events.automation_emit(p_project uuid, p_type text, p_event uuid, p_key text, p_data jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if events.automation_wants(p_project, p_type, p_event) then
    insert into events.automation_events (project_id, type, event_id, dedupe_key, data)
    values (p_project, p_type, p_event, p_key, jsonb_strip_nulls(coalesce(p_data, '{}'::jsonb)))
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;

-- One capture function per table. A failure here must never block a sale, a registration or a check-in.
create or replace function events.automation_on_order()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_good boolean := new.cancelled_at is null and coalesce(new.status, 'confirmed') in ('confirmed', 'paid');
begin
  begin
    if v_good and (tg_op = 'INSERT' or coalesce(old.status, '') not in ('confirmed', 'paid', 'refunded', 'cancelled')) then
      perform events.automation_emit(
        coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id)),
        'ticket.purchased', new.event_id, 'order:' || new.id,
        jsonb_build_object('name', new.buyer_name, 'email', new.buyer_email, 'orderId', new.id));
    end if;
  exception when others then
    raise warning '[automations] order capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists automation_on_order on events.event_orders;
create trigger automation_on_order after insert or update of status on events.event_orders for each row execute function events.automation_on_order();

create or replace function events.automation_on_registration()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_data jsonb;
begin
  begin
    if new.deleted_at is not null then return null; end if;
    v_project := coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id));
    v_data := jsonb_build_object('name', new.name, 'email', new.email, 'phone', new.phone, 'registrationId', new.id);
    if tg_op = 'INSERT' and new.status <> 'Cancelled' then
      perform events.automation_emit(v_project, 'registration.submitted', new.event_id, 'registration:' || new.id, v_data);
    end if;
    if new.status = 'Confirmed' and (tg_op = 'INSERT' or old.status in ('Pending', 'Waitlisted')) then
      perform events.automation_emit(v_project, 'rsvp.confirmed', new.event_id, 'confirmed:' || new.id, v_data);
    elsif new.status = 'Waitlisted' and (tg_op = 'INSERT' or old.status <> 'Waitlisted') then
      perform events.automation_emit(v_project, 'waitlist.joined', new.event_id, 'waitlist:' || new.id, v_data);
    end if;
  exception when others then
    raise warning '[automations] registration capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists automation_on_registration on events.registrations;
create trigger automation_on_registration after insert or update of status on events.registrations for each row execute function events.automation_on_registration();

create or replace function events.automation_on_refund()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_order events.event_orders;
begin
  begin
    if new.deleted_at is not null or new.status <> 'Issued' then return null; end if;
    if tg_op = 'UPDATE' and old.status = 'Issued' then return null; end if;
    select * into v_order from events.event_orders where id = new.order_id;
    if found then
      perform events.automation_emit(
        coalesce(new.project_id, v_order.project_id, (select e.project_id from events.events e where e.id = v_order.event_id)),
        'refund.issued', v_order.event_id, 'refund:' || new.id,
        jsonb_build_object('name', v_order.buyer_name, 'email', v_order.buyer_email, 'orderId', v_order.id, 'amount', new.amount));
    end if;
  exception when others then
    raise warning '[automations] refund capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists automation_on_refund on events.order_refunds;
create trigger automation_on_refund after insert or update of status on events.order_refunds for each row execute function events.automation_on_refund();

create or replace function events.automation_on_checkin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := new.attendee_name;
  v_email text;
  v_phone text;
begin
  begin
    if new.status <> 'in' or new.deleted_at is not null then return null; end if;
    if new.registration_id is not null then
      select coalesce(nullif(v_name, ''), r.name), r.email, r.phone into v_name, v_email, v_phone from events.registrations r where r.id = new.registration_id;
    elsif new.order_id is not null then
      select coalesce(nullif(v_name, ''), o.buyer_name), o.buyer_email into v_name, v_email from events.event_orders o where o.id = new.order_id;
    end if;
    -- A group order is scanned once per ticket, so the buyer still gets one run per event.
    perform events.automation_emit(
      coalesce(new.project_id, (select e.project_id from events.events e where e.id = new.event_id)),
      'attendee.checked_in', new.event_id,
      'checkin:' || new.event_id || ':' || coalesce(new.registration_id::text, new.order_id::text, new.id::text),
      jsonb_build_object('name', v_name, 'email', v_email, 'phone', v_phone, 'orderId', new.order_id, 'registrationId', new.registration_id));
  exception when others then
    raise warning '[automations] check-in capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists automation_on_checkin on events.checkin_attendance;
create trigger automation_on_checkin after insert on events.checkin_attendance for each row execute function events.automation_on_checkin();

-- 3. Workflow runs ---------------------------------------------------------------
alter table events.workflow_runs add column if not exists event_id uuid;
alter table events.workflow_runs add column if not exists run_key text;
alter table events.workflow_runs add column if not exists cursor integer not null default 0;
alter table events.workflow_runs add column if not exists wake_at timestamptz;
alter table events.workflow_runs add column if not exists lease_until timestamptz;
alter table events.workflow_runs add column if not exists attempts integer not null default 0;
create unique index if not exists workflow_runs_key_idx on events.workflow_runs (run_key);
create index if not exists workflow_runs_due_idx on events.workflow_runs (wake_at) where status = 'Running';

-- The server writes the history; the browser reads it.
drop policy if exists workflow_runs_member_all on events.workflow_runs;
drop policy if exists workflow_runs_member_read on events.workflow_runs;
create policy workflow_runs_member_read on events.workflow_runs for select to authenticated using (events.can_access_project(project_id));
revoke insert, update, delete, truncate on events.workflow_runs from anon, authenticated;

create or replace function events.start_workflow_run(p_workflow uuid, p_key text, p_event uuid, p_steps_total integer, p_context jsonb, p_metadata jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_run uuid;
begin
  insert into events.workflow_runs (workflow_id, project_id, trigger, status, event_id, run_key, wake_at, steps_total, context, metadata)
  select w.id, w.project_id, w.trigger, 'Running', p_event, p_key, now(), p_steps_total, coalesce(p_context, '{}'::jsonb), coalesce(p_metadata, '{}'::jsonb)
    from events.workflows w where w.id = p_workflow
  on conflict (run_key) do nothing
  returning id into v_run;
  if v_run is not null then
    update events.workflows set run_count = run_count + 1, last_run_at = now() where id = p_workflow;
  end if;
  return v_run;
end;
$$;

create or replace function events.claim_automation_events(p_limit integer default 50, p_lease_seconds integer default 120)
returns setof events.automation_events
language sql security definer set search_path = ''
as $$
  update events.automation_events a
     set attempts = a.attempts + 1, lease_until = now() + make_interval(secs => greatest(30, p_lease_seconds))
   where a.id in (
     select x.id from events.automation_events x
      where x.processed_at is null and (x.lease_until is null or x.lease_until < now())
      order by x.created_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked)
  returning a.*;
$$;

create or replace function events.claim_workflow_runs(p_limit integer default 25, p_lease_seconds integer default 120)
returns setof events.workflow_runs
language plpgsql security definer set search_path = ''
as $$
begin
  update events.workflow_runs r set status = 'Skipped', error = 'The workflow was deleted.', finished_at = now(), lease_until = null
    from events.workflows w
   where r.status = 'Running' and r.wake_at <= now() and w.id = r.workflow_id and w.deleted_at is not null;
  -- A paused workflow keeps its waiting runs where they are.
  return query
    update events.workflow_runs r
       set attempts = r.attempts + 1, lease_until = now() + make_interval(secs => greatest(30, p_lease_seconds))
     where r.id in (
       select x.id from events.workflow_runs x
         join events.workflows w on w.id = x.workflow_id and w.status = 'Active' and w.activated_at is not null and w.deleted_at is null
        where x.status = 'Running' and x.run_key is not null and x.wake_at <= now() and (x.lease_until is null or x.lease_until < now())
        order by x.wake_at limit greatest(1, least(coalesce(p_limit, 25), 100)) for update of x skip locked)
    returning r.*;
end;
$$;

-- Tag and segment changes in one statement, so two runs at once can't lose each other's change.
create or replace function events.set_contact_tag(p_contact uuid, p_tag text, p_on boolean)
returns void
language sql security definer set search_path = ''
as $$
  update events.contacts c
     set tags = case when p_on then array_append(array_remove(coalesce(c.tags, '{}'), p_tag), p_tag) else array_remove(coalesce(c.tags, '{}'), p_tag) end,
         updated_at = now()
   where c.id = p_contact and (p_tag = any (coalesce(c.tags, '{}'))) is distinct from p_on;
$$;

create or replace function events.add_to_segment(p_project uuid, p_segment uuid, p_contact uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update events.contact_segments s
     set metadata = jsonb_set(coalesce(s.metadata, '{}'::jsonb), '{manualIds}',
           case when jsonb_typeof(s.metadata -> 'manualIds') = 'array' then s.metadata -> 'manualIds' else '[]'::jsonb end || to_jsonb(p_contact::text)),
         updated_at = now()
   where s.id = p_segment and s.project_id = p_project and s.deleted_at is null
     and not coalesce(s.metadata -> 'manualIds' ? p_contact::text, false);
  return exists (select 1 from events.contact_segments s where s.id = p_segment and s.project_id = p_project and s.deleted_at is null);
end;
$$;

-- 4. Sequences -------------------------------------------------------------------
create table if not exists events.sequence_enrolments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  sequence_id uuid not null references events.campaign_assets(id) on delete cascade,
  event_id uuid,
  -- registration | order | rsvp | date | manual
  source text not null default 'manual',
  source_id uuid,
  contact_id uuid,
  name text not null default '',
  email text not null default '',
  phone text not null default '',
  dedupe_key text not null unique,
  step_index integer not null default 0,
  next_run_at timestamptz,
  status text not null default 'active' check (status in ('active', 'done', 'stopped')),
  reason text,
  attempts integer not null default 0,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists sequence_enrolments_due_idx on events.sequence_enrolments (next_run_at) where status = 'active';
create index if not exists sequence_enrolments_sequence_idx on events.sequence_enrolments (sequence_id, created_at desc);
create index if not exists sequence_enrolments_event_idx on events.sequence_enrolments (event_id) where status = 'active';
alter table events.sequence_enrolments enable row level security;
drop policy if exists sequence_enrolments_read on events.sequence_enrolments;
create policy sequence_enrolments_read on events.sequence_enrolments for select to authenticated using (events.can_access_project(project_id));
revoke all on events.sequence_enrolments from public, anon, authenticated;
grant select on events.sequence_enrolments to authenticated;
grant all on events.sequence_enrolments to service_role;

create or replace function events.claim_enrolments(p_limit integer default 50, p_lease_seconds integer default 120)
returns setof events.sequence_enrolments
language plpgsql security definer set search_path = ''
as $$
begin
  update events.sequence_enrolments e set status = 'stopped', reason = 'The sequence was deleted.', finished_at = now(), lease_until = null
    from events.campaign_assets s
   where e.status = 'active' and e.next_run_at <= now() and s.id = e.sequence_id and s.deleted_at is not null;
  return query
    update events.sequence_enrolments e
       set attempts = e.attempts + 1, lease_until = now() + make_interval(secs => greatest(30, p_lease_seconds)), updated_at = now()
     where e.id in (
       select x.id from events.sequence_enrolments x
         join events.campaign_assets s on s.id = x.sequence_id and s.module = 'sequence' and s.active and s.activated_at is not null and s.deleted_at is null
        where x.status = 'active' and x.next_run_at <= now() and (x.lease_until is null or x.lease_until < now())
        order by x.next_run_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update of x skip locked)
    returning e.*;
end;
$$;

create or replace function events.sequence_stats(p_project uuid)
returns table (sequence_id uuid, active bigint, done bigint, stopped bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform events.require_project_access(p_project);
  return query
    select e.sequence_id, count(*) filter (where e.status = 'active'), count(*) filter (where e.status = 'done'), count(*) filter (where e.status = 'stopped')
      from events.sequence_enrolments e where e.project_id = p_project group by e.sequence_id;
end;
$$;

-- An event that moves or is cancelled wakes everyone whose next message depends on it.
create or replace function events.automation_on_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  begin
    if tg_op = 'UPDATE' and row(old.event_date, old.event_time, old.timezone, old.status, old.deleted_at)
         is distinct from row(new.event_date, new.event_time, new.timezone, new.status, new.deleted_at) then
      update events.sequence_enrolments set next_run_at = now()
       where event_id = new.id and status = 'active' and (source = 'date' or new.status = 'Cancelled' or new.deleted_at is not null);
    end if;
    if new.deleted_at is null and coalesce(new.status, 'Draft') not in ('Draft', 'Ended', 'Cancelled')
       and (tg_op = 'INSERT' or coalesce(old.status, 'Draft') = 'Draft') then
      perform events.automation_emit(new.project_id, 'event.published', new.id, 'published:' || new.id, '{}'::jsonb);
    end if;
  exception when others then
    raise warning '[automations] event capture skipped: %', sqlerrm;
  end;
  return null;
end;
$$;
drop trigger if exists automation_on_event on events.events;
create trigger automation_on_event after insert or update of status, event_date, event_time, timezone, deleted_at on events.events
  for each row execute function events.automation_on_event();

create or replace function events.trim_automations(p_keep_days integer default 60)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from events.automation_events where processed_at < now() - make_interval(days => greatest(7, p_keep_days));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function events.workflow_guard() from public, anon, authenticated;
revoke all on function events.workflow_switch() from public, anon, authenticated;
revoke all on function events.automation_wants(uuid, text, uuid) from public, anon, authenticated;
revoke all on function events.automation_emit(uuid, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function events.automation_on_order() from public, anon, authenticated;
revoke all on function events.automation_on_registration() from public, anon, authenticated;
revoke all on function events.automation_on_refund() from public, anon, authenticated;
revoke all on function events.automation_on_checkin() from public, anon, authenticated;
revoke all on function events.automation_on_event() from public, anon, authenticated;
revoke all on function events.start_workflow_run(uuid, text, uuid, integer, jsonb, jsonb) from public, anon, authenticated;
revoke all on function events.claim_automation_events(integer, integer) from public, anon, authenticated;
revoke all on function events.claim_workflow_runs(integer, integer) from public, anon, authenticated;
revoke all on function events.set_contact_tag(uuid, text, boolean) from public, anon, authenticated;
revoke all on function events.add_to_segment(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function events.claim_enrolments(integer, integer) from public, anon, authenticated;
revoke all on function events.trim_automations(integer) from public, anon, authenticated;
revoke all on function events.sequence_stats(uuid) from public, anon;
grant execute on function events.automation_emit(uuid, text, uuid, text, jsonb) to service_role;
grant execute on function events.start_workflow_run(uuid, text, uuid, integer, jsonb, jsonb) to service_role;
grant execute on function events.claim_automation_events(integer, integer) to service_role;
grant execute on function events.claim_workflow_runs(integer, integer) to service_role;
grant execute on function events.set_contact_tag(uuid, text, boolean) to service_role;
grant execute on function events.add_to_segment(uuid, uuid, uuid) to service_role;
grant execute on function events.claim_enrolments(integer, integer) to service_role;
grant execute on function events.trim_automations(integer) to service_role;
grant execute on function events.sequence_stats(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

-- @down
drop trigger if exists automation_on_event on events.events;
drop trigger if exists automation_on_checkin on events.checkin_attendance;
drop trigger if exists automation_on_refund on events.order_refunds;
drop trigger if exists automation_on_registration on events.registrations;
drop trigger if exists automation_on_order on events.event_orders;
drop trigger if exists campaign_assets_switch on events.campaign_assets;
drop trigger if exists workflow_switch on events.workflows;
drop trigger if exists workflow_guard on events.workflows;
drop function if exists events.trim_automations(integer);
drop function if exists events.automation_on_event();
drop function if exists events.sequence_stats(uuid);
drop function if exists events.claim_enrolments(integer, integer);
drop table if exists events.sequence_enrolments;
drop function if exists events.add_to_segment(uuid, uuid, uuid);
drop function if exists events.set_contact_tag(uuid, text, boolean);
drop function if exists events.claim_workflow_runs(integer, integer);
drop function if exists events.claim_automation_events(integer, integer);
drop function if exists events.start_workflow_run(uuid, text, uuid, integer, jsonb, jsonb);
drop policy if exists workflow_runs_member_read on events.workflow_runs;
grant insert, update, delete on events.workflow_runs to authenticated;
create policy workflow_runs_member_all on events.workflow_runs for all to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
drop index if exists events.workflow_runs_due_idx;
drop index if exists events.workflow_runs_key_idx;
alter table events.workflow_runs drop column if exists attempts;
alter table events.workflow_runs drop column if exists lease_until;
alter table events.workflow_runs drop column if exists wake_at;
alter table events.workflow_runs drop column if exists cursor;
alter table events.workflow_runs drop column if exists run_key;
alter table events.workflow_runs drop column if exists event_id;
drop function if exists events.automation_on_checkin();
drop function if exists events.automation_on_refund();
drop function if exists events.automation_on_registration();
drop function if exists events.automation_on_order();
drop function if exists events.automation_emit(uuid, text, uuid, text, jsonb);
drop function if exists events.automation_wants(uuid, text, uuid);
drop table if exists events.automation_events;
drop function if exists events.workflow_switch();
drop function if exists events.workflow_guard();
alter table events.campaign_assets drop column if exists activated_at;
alter table events.workflows drop column if exists activated_at;
notify pgrst, 'reload schema';

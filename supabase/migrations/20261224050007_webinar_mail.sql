-- @up
-- Webinar emails: a confirmation, a reminder and a note when the replay is ready. They go through the message queue, so one unsubscribe stops them all.
alter table events.message_sends drop constraint if exists message_sends_source_check;
alter table events.message_sends add constraint message_sends_source_check check (source in ('campaign', 'sequence', 'workflow', 'announcement', 'follow', 'webinar'));

-- How long before the start the reminder goes out: a day, an hour unless the organizer chose otherwise, or never.
create or replace function events.webinar_lead(p_config jsonb)
returns interval language sql immutable set search_path = ''
as $$ select case p_config ->> 'reminder' when 'off' then null when 'day' then interval '1 day' else interval '1 hour' end; $$;

-- Who should still get one step of a webinar's emails. Someone who gave the place back before a message left is asked again after registering again.
create or replace function events.webinar_people(p_room uuid, p_step text)
returns table (email text, name text)
language sql stable security definer set search_path = ''
as $$
  select p.email, p.name
    from events.room_places p
    join events.conference_records r on r.id = p.room_id and r.module = 'webinar' and r.deleted_at is null
    join events.events e on e.id::text = r.config ->> 'eventId' and e.project_id = r.project_id and e.deleted_at is null and coalesce(e.status, 'Draft') not in ('Draft', 'Cancelled')
   where p.room_id = p_room and p.round_id is null
     and coalesce(case p_step
           when 'registered' then r.status in ('Scheduled', 'Live') and p.created_at > now() - interval '2 days'
           when 'reminder' then r.status = 'Scheduled' and r.starts_at > now() and r.starts_at - events.webinar_lead(r.config) <= now() and p.created_at <= r.starts_at - events.webinar_lead(r.config)
           when 'replay' then r.status not in ('Draft', 'Cancelled') and btrim(coalesce(r.config ->> 'replayUrl', '')) <> ''
         end, false)
     and not exists (select 1 from events.message_sends m where m.dedupe_key = 'webinar:' || p.room_id || ':' || p_step || ':' || p.email
                      and not (m.status = 'skipped' and m.reason = 'removed' and m.updated_at < p.created_at));
$$;

-- The webinars with someone to write to. A replay is looked for while the webinar has changed or ended in the last three days.
create or replace function events.webinars_to_mail()
returns table (room_id uuid, step text)
language sql stable security definer set search_path = ''
as $$
  select r.id, s.step
    from events.conference_records r
    cross join (values ('registered'), ('reminder'), ('replay')) s(step)
   where r.module = 'webinar' and r.deleted_at is null and r.status not in ('Draft', 'Cancelled')
     and (s.step <> 'replay' or greatest(r.updated_at, r.ends_at) > now() - interval '3 days')
     and (s.step <> 'reminder' or r.starts_at > now())
     and exists (select 1 from events.webinar_people(r.id, s.step))
   limit 200;
$$;

-- Puts one step in the queue for everyone who should get it. The key keeps it to one message per person, however often this runs.
create or replace function events.queue_webinar_mail(p_room uuid, p_step text, p_content jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into events.message_sends as m (project_id, event_id, source, source_id, step, channel, name, address, dedupe_key, content)
    select r.project_id, e.id, 'webinar', r.id, p_step, 'email', w.name, w.email, 'webinar:' || r.id || ':' || p_step || ':' || w.email, p_content
      from events.webinar_people(p_room, p_step) w
      join events.conference_records r on r.id = p_room
      join events.events e on e.id::text = r.config ->> 'eventId' and e.project_id = r.project_id
  on conflict (dedupe_key) do update
    set status = 'queued', reason = null, attempts = 0, send_after = now(), content = excluded.content, name = excluded.name, event_id = excluded.event_id, updated_at = now()
    where m.status = 'skipped' and m.reason = 'removed';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Asked right before sending: a row for everyone who still has their place, and whether they hold a ticket or registration.
create or replace function events.webinar_mail_people(p_sends uuid[])
returns table (send_id uuid, holds boolean)
language sql stable security definer set search_path = ''
as $$
  select m.id, coalesce(events.holds_place_at(m.event_id, m.address), false)
    from events.message_sends m
    join events.room_places p on p.room_id = m.source_id and p.email = m.address and p.round_id is null
   where m.id = any (p_sends) and m.source = 'webinar';
$$;

revoke all on function events.webinar_lead(jsonb), events.webinar_people(uuid, text), events.webinars_to_mail(), events.queue_webinar_mail(uuid, text, jsonb), events.webinar_mail_people(uuid[]) from public, anon, authenticated;
grant execute on function events.webinars_to_mail(), events.queue_webinar_mail(uuid, text, jsonb), events.webinar_mail_people(uuid[]) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.webinar_mail_people(uuid[]);
drop function if exists events.queue_webinar_mail(uuid, text, jsonb);
drop function if exists events.webinars_to_mail();
drop function if exists events.webinar_people(uuid, text);
drop function if exists events.webinar_lead(jsonb);
delete from events.message_sends where source = 'webinar';
alter table events.message_sends drop constraint if exists message_sends_source_check;
alter table events.message_sends add constraint message_sends_source_check check (source in ('campaign', 'sequence', 'workflow', 'announcement', 'follow'));
notify pgrst, 'reload schema';

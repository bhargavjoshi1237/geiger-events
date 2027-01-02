-- Versions, the assistant's change list and share links follow the same roles as the event they belong to:
-- whoever may look at the event can read them, whoever may edit it can use them. That includes the event's own team.
-- Changes: events.lock_version_event, event_version_list, event_version_detail, save_event_version, cancel_event_version_schedule and
-- version_left_out (20261230145625), share_event_page (20270101120000), event_file_in_use (20261230145625).
-- Renames: the trigger of events.guard_event_write (20270101210300).

-- @up
-- A repeating event's rule, which date a copy stands for, and the check-in sessions the agenda keeps up to date belong to the event
-- and not to how it looked at some point.
create or replace function events.version_left_out()
returns text[] language sql immutable set search_path = ''
as $$
  select array[
    'ticketSold', 'slotsSold', 'releaseSoldOutAt',
    'draftCheck', 'firstPublished',
    'access',
    'seating', 'expo', 'sponsorship', 'sponsorIds',
    'recurring', 'occurrence', 'checkinSessions'
  ];
$$;

drop policy if exists event_versions_member_read on events.event_versions;
create policy event_versions_member_read on events.event_versions
  for select to authenticated
  using (deleted_at is null and events.event_allows(event_id, 'events.events.view'));
drop policy if exists event_versions_member_rename on events.event_versions;
create policy event_versions_member_rename on events.event_versions
  for update to authenticated
  using (deleted_at is null and events.event_allows(event_id, 'events.event.edit'))
  with check (events.event_allows(event_id, 'events.event.edit'));
drop policy if exists event_version_schedules_member_read on events.event_version_schedules;
create policy event_version_schedules_member_read on events.event_version_schedules
  for select to authenticated
  using (events.event_allows(event_id, 'events.events.view'));

drop policy if exists agent_changes_member_read on events.agent_changes;
create policy agent_changes_member_read on events.agent_changes
  for select to authenticated
  using (events.event_allows(event_id, 'events.events.view'));
drop policy if exists agent_changes_member_add on events.agent_changes;
create policy agent_changes_member_add on events.agent_changes
  for insert to authenticated
  with check (user_id = auth.uid() and events.event_allows(event_id, 'events.event.edit'));
drop policy if exists agent_changes_member_undo on events.agent_changes;
create policy agent_changes_member_undo on events.agent_changes
  for update to authenticated
  using (events.event_allows(event_id, 'events.event.edit'))
  with check (events.event_allows(event_id, 'events.event.edit'));

drop policy if exists event_page_shares_member_read on events.event_page_shares;
create policy event_page_shares_member_read on events.event_page_shares
  for select to authenticated
  using (events.event_allows(event_id, 'events.events.view'));
drop policy if exists event_page_shares_member_stop on events.event_page_shares;
create policy event_page_shares_member_stop on events.event_page_shares
  for delete to authenticated
  using (events.event_allows(event_id, 'events.event.edit'));

-- Roles are checked on what the person wrote, so this runs before the draft check, which stamps the first publish on the same row.
drop trigger if exists events_guard_write on events.events;
drop trigger if exists events_access_guard on events.events;
create trigger events_access_guard before insert or update or delete on events.events
  for each row execute function events.guard_event_write();

-- The waitlist follows the registrations it belongs to.
drop policy if exists waitlist_entries_event_scope on events.waitlist_entries;
create policy waitlist_entries_event_scope on events.waitlist_entries as restrictive
  for select to authenticated
  using (events.sees_event(project_id, event_id));
drop policy if exists waitlist_entries_event_team_read on events.waitlist_entries;
create policy waitlist_entries_event_team_read on events.waitlist_entries
  for select to authenticated
  using (events.event_team_allows(event_id, 'events.registrations.view'));

-- The event of a version the caller may work on, with its row held, or null.
create or replace function events.lock_version_event(p_version uuid)
returns events.events language plpgsql volatile set search_path = ''
as $$
declare
  v_row events.events;
begin
  select e.* into v_row from events.event_versions v join events.events e on e.id = v.event_id
   where v.id = p_version and v.deleted_at is null and e.deleted_at is null for update of e;
  if not found or auth.uid() is null or not events.event_allows(v_row.id, 'events.event.edit') then
    return null;
  end if;
  return v_row;
end;
$$;

-- Every version without its content, newest first, and what is scheduled. Null when the caller can't see the event.
create or replace function events.event_version_list(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_row events.events;
begin
  select * into v_row from events.events e where e.id = p_event and e.deleted_at is null;
  if not found or auth.uid() is null or not events.event_allows(p_event, 'events.events.view') then
    return null;
  end if;
  return jsonb_build_object(
    'mark', md5(events.version_content(v_row)::text),
    'versions', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'number', v.number, 'name', v.name, 'source', v.source, 'fromNumber', v.from_number,
               'createdBy', v.created_by, 'createdAt', v.created_at, 'updatedAt', v.updated_at, 'mark', v.mark) order by v.number desc), '[]'::jsonb)
        from events.event_versions v where v.event_id = p_event and v.deleted_at is null),
    'schedules', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'versionId', s.version_id, 'number', v.number, 'name', v.name, 'state', s.state,
               'startsAt', s.starts_at, 'endsAt', s.ends_at, 'startedAt', s.started_at, 'endedAt', s.ended_at, 'reason', s.reason, 'notes', s.notes) order by s.starts_at), '[]'::jsonb)
        from events.event_version_schedules s join events.event_versions v on v.id = s.version_id
       where s.event_id = p_event and (s.state in ('waiting', 'live', 'refused') or s.notes <> '{}'::jsonb)));
end;
$$;

-- What the event holds now, what it would hold with this version, and why it can't go live, if it can't. `mark` is handed back when acting on it.
create or replace function events.event_version_detail(p_version uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_row events.events;
  v_next events.events;
  v_content jsonb;
  v_live jsonb;
begin
  select v.content into v_content from events.event_versions v where v.id = p_version and v.deleted_at is null;
  select e.* into v_row from events.event_versions v join events.events e on e.id = v.event_id where v.id = p_version and e.deleted_at is null;
  if v_content is null or v_row.id is null or auth.uid() is null or not events.event_allows(v_row.id, 'events.events.view') then
    return null;
  end if;
  v_live := events.version_content(v_row);
  v_next := events.event_from_version(v_row, v_content);
  return jsonb_build_object('live', v_live, 'next', events.version_content(v_next), 'mark', md5(v_live::text), 'blocked', events.version_problem(v_row, v_next));
end;
$$;

-- Keeps unsaved work, {"columns": {}, "metadata": {}} on top of the event, as a version. The event itself doesn't change.
create or replace function events.save_event_version(p_event uuid, p_name text default '', p_patch jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row events.events;
  v_live jsonb;
  v_version events.event_versions;
begin
  select * into v_row from events.events e where e.id = p_event and e.deleted_at is null for update;
  if not found or auth.uid() is null or not events.event_allows(p_event, 'events.event.edit') then
    return jsonb_build_object('missing', true);
  end if;
  v_live := events.version_content(v_row);
  v_version := events.add_event_version(p_event, v_row.project_id, 'prepared', coalesce(p_name, ''), events.version_content(events.event_from_version(v_row, jsonb_build_object(
    'columns', (v_live -> 'columns') || coalesce(p_patch -> 'columns', '{}'::jsonb),
    'metadata', (v_live -> 'metadata') || coalesce(p_patch -> 'metadata', '{}'::jsonb)))), auth.uid());
  return jsonb_build_object('id', v_version.id, 'number', v_version.number);
end;
$$;

-- Calls off a waiting one, stops a live one from going back, and puts away one that was refused or has something to say.
-- p_state is what the person saw: one that started a moment ago isn't stopped halfway.
create or replace function events.cancel_event_version_schedule(p_schedule uuid, p_state text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  update events.event_version_schedules s
     set state = case when s.started_at is null then 'cancelled' else 'done' end, reason = '', notes = '{}'::jsonb, base = null, before = null, applied = null
   where s.id = p_schedule and s.state = p_state and auth.uid() is not null and events.event_allows(s.event_id, 'events.event.edit');
  return found;
end;
$$;

-- The link of an event, or of one of its versions. Asking again gives the same one until it is stopped.
create or replace function events.share_event_page(p_event uuid, p_version uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_token text;
begin
  select e.project_id into v_project from events.events e where e.id = p_event and e.deleted_at is null;
  if not found or auth.uid() is null or not events.event_allows(p_event, 'events.event.edit')
    or (p_version is not null and not exists (select 1 from events.event_versions v where v.id = p_version and v.event_id = p_event and v.deleted_at is null)) then
    return jsonb_build_object('missing', true);
  end if;
  insert into events.event_page_shares (event_id, project_id, version_id, token)
  values (p_event, v_project, p_version, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict (event_id, version_id) do update set project_id = excluded.project_id
  returning token into v_token;
  return jsonb_build_object('token', v_token);
end;
$$;

-- Whether a picture or file is still shown: by any event of the project, or by a version of this event or of one made from it.
-- Someone who can't edit the event is told it is, so nothing of it is thrown away for them.
create or replace function events.event_file_in_use(p_event uuid, p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when coalesce(p_path, '') = '' then false
    when not coalesce(events.event_allows(p_event, 'events.event.edit'), false) then true
    else exists (
      select 1 from events.events e
       where e.project_id = (select o.project_id from events.events o where o.id = p_event) and e.deleted_at is null
         and (position(p_path in coalesce(e.cover_url, '')) > 0 or position(p_path in coalesce(e.gallery::text, '')) > 0 or position(p_path in coalesce(e.metadata::text, '')) > 0))
      or exists (
      select 1 from events.event_versions v join events.events e on e.id = v.event_id
       where v.deleted_at is null and position(p_path in v.content::text) > 0
         and (e.id = p_event or e.metadata #>> '{occurrence,sourceId}' = p_event::text
           or e.metadata @> jsonb_build_object('draftCheck', jsonb_build_object('from', jsonb_build_object('events', jsonb_build_array(p_event))))))
  end;
$$;

notify pgrst, 'reload schema';

-- @down
create or replace function events.version_left_out()
returns text[] language sql immutable set search_path = ''
as $$
  select array[
    'ticketSold', 'slotsSold', 'releaseSoldOutAt',
    'draftCheck', 'firstPublished',
    'access',
    'seating', 'expo', 'sponsorship', 'sponsorIds'
  ];
$$;

drop policy if exists event_versions_member_read on events.event_versions;
create policy event_versions_member_read on events.event_versions
  for select to authenticated using (deleted_at is null and events.can_access_project(project_id));
drop policy if exists event_versions_member_rename on events.event_versions;
create policy event_versions_member_rename on events.event_versions
  for update to authenticated using (deleted_at is null and events.can_access_project(project_id)) with check (events.can_access_project(project_id));
drop policy if exists event_version_schedules_member_read on events.event_version_schedules;
create policy event_version_schedules_member_read on events.event_version_schedules
  for select to authenticated using (events.can_access_project(project_id));
drop policy if exists agent_changes_member_read on events.agent_changes;
create policy agent_changes_member_read on events.agent_changes
  for select to authenticated using (events.can_access_project(project_id));
drop policy if exists agent_changes_member_add on events.agent_changes;
create policy agent_changes_member_add on events.agent_changes
  for insert to authenticated with check (user_id = auth.uid() and events.can_access_project(project_id));
drop policy if exists agent_changes_member_undo on events.agent_changes;
create policy agent_changes_member_undo on events.agent_changes
  for update to authenticated using (events.can_access_project(project_id)) with check (events.can_access_project(project_id));
drop policy if exists event_page_shares_member_read on events.event_page_shares;
create policy event_page_shares_member_read on events.event_page_shares for select to authenticated using (events.can_access_project(project_id));
drop policy if exists event_page_shares_member_stop on events.event_page_shares;
create policy event_page_shares_member_stop on events.event_page_shares for delete to authenticated using (events.can_access_project(project_id));

drop policy if exists waitlist_entries_event_scope on events.waitlist_entries;
drop policy if exists waitlist_entries_event_team_read on events.waitlist_entries;
drop trigger if exists events_access_guard on events.events;
create trigger events_guard_write before insert or update or delete on events.events
  for each row execute function events.guard_event_write();

-- The functions go on asking for the event's roles, which 20270101210300 keeps.
notify pgrst, 'reload schema';

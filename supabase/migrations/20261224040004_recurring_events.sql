-- @up
-- Repeating events and series create real events, and roles decide who may set that up.

-- One event per date and source, deleted ones included, so a removed date never comes back and two runs can't both create it.
create unique index if not exists events_occurrence_uniq on events.events ((metadata #>> '{occurrence,sourceId}'), (metadata #>> '{occurrence,date}'))
  where metadata #>> '{occurrence,sourceId}' is not null;
create index if not exists events_recurring_idx on events.events (id) where metadata #>> '{recurring,active}' = 'true' and deleted_at is null;

-- Letting a repeat rule publish its own events needs the permission to publish.
create or replace function events.guard_repeat_publish()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if coalesce(new.metadata #>> '{recurring,publish}', 'false') = 'true'
     and (tg_op = 'INSERT' or coalesce(old.metadata #>> '{recurring,publish}', 'false') <> 'true')
     and not events.rbac_allows('events.event.publish', new.project_id, 'event', new.id) and not events.event_team_allows(new.id, 'events.event.publish') then
    raise exception 'Your role can''t publish events.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function events.guard_repeat_publish() from public, anon, authenticated;
drop trigger if exists events_guard_repeat on events.events;
create trigger events_guard_repeat before insert or update of metadata on events.events for each row execute function events.guard_repeat_publish();

-- Series and templates follow the same three permissions as events.
create or replace function events.guard_event_library()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_project uuid := coalesce(v_new->>'project_id', v_old->>'project_id')::uuid;
  v_removes boolean := tg_op = 'DELETE' or (v_old is not null and v_new->>'deleted_at' is distinct from v_old->>'deleted_at');
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return coalesce(new, old); end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.projects p where p.id = v_project) then return old; end if;
  if v_removes and not events.rbac_allows('events.event.delete', v_project) then
    raise exception 'Your role can''t delete this.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  -- Using a template only counts it.
  if tg_op = 'UPDATE' and (v_new - 'uses' - 'updated_at' - 'deleted_at') = (v_old - 'uses' - 'updated_at' - 'deleted_at') then return new; end if;
  if not events.rbac_allows('events.event.edit', v_project) then
    raise exception 'Your role can''t change this.' using errcode = '42501';
  end if;
  if tg_table_name = 'event_series' and coalesce(v_new #>> '{settings,recurrence,publish}', 'false') = 'true'
     and coalesce(v_old #>> '{settings,recurrence,publish}', 'false') <> 'true' and not events.rbac_allows('events.event.publish', v_project) then
    raise exception 'Your role can''t publish events.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function events.guard_event_library() from public, anon, authenticated;
drop trigger if exists event_series_guard on events.event_series;
create trigger event_series_guard before insert or update or delete on events.event_series for each row execute function events.guard_event_library();
drop trigger if exists event_templates_guard on events.event_templates;
create trigger event_templates_guard before insert or update or delete on events.event_templates for each row execute function events.guard_event_library();

-- Copies share the original's pictures, so a file is only thrown away once no event of the project shows it.
create or replace function events.event_file_in_use(p_event uuid, p_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.project_id = (select o.project_id from events.events o where o.id = p_event) and events.can_access_project(e.project_id) and e.deleted_at is null
       and (position(p_path in coalesce(e.cover_url, '')) > 0 or position(p_path in e.gallery::text) > 0 or position(p_path in e.metadata::text) > 0));
$$;
revoke all on function events.event_file_in_use(uuid, text) from public, anon;
grant execute on function events.event_file_in_use(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.event_file_in_use(uuid, text);
drop trigger if exists event_templates_guard on events.event_templates;
drop trigger if exists event_series_guard on events.event_series;
drop function if exists events.guard_event_library();
drop trigger if exists events_guard_repeat on events.events;
drop function if exists events.guard_repeat_publish();
drop index if exists events.events_recurring_idx;
drop index if exists events.events_occurrence_uniq;

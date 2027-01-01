-- A link to an event's page before it is published, or to one of its versions: whoever has the link can look at the page, and nobody can register there.
-- Members make and stop links. Visitors only ever get the page of the one link they hold, in the same public shape as a published event.

-- @up
create table if not exists events.event_page_shares (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events (id) on delete cascade,
  project_id uuid not null,
  -- Null for the event itself, as it is when someone opens the link.
  version_id uuid references events.event_versions (id) on delete cascade,
  token text not null unique,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique nulls not distinct (event_id, version_id)
);
create index if not exists event_page_shares_version_idx on events.event_page_shares (version_id);

alter table events.event_page_shares enable row level security;
revoke all on events.event_page_shares from public, anon, authenticated;
grant select, delete on events.event_page_shares to authenticated;
grant all on events.event_page_shares to service_role;

drop policy if exists event_page_shares_member_read on events.event_page_shares;
create policy event_page_shares_member_read on events.event_page_shares for select to authenticated using (events.can_access_project(project_id));
drop policy if exists event_page_shares_member_stop on events.event_page_shares;
create policy event_page_shares_member_stop on events.event_page_shares for delete to authenticated using (events.can_access_project(project_id));

-- The link of an event, or of one of its versions. Asking again gives the same one until it is stopped.
create or replace function events.share_event_page(p_event uuid, p_version uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_token text;
begin
  select e.project_id into v_project from events.events e where e.id = p_event and e.deleted_at is null;
  if not found or auth.uid() is null or not coalesce(events.can_access_project(v_project), false)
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

-- What a link shows: { event, version }, or null when it was stopped or never existed. `published` is whether the event's own page is open to everyone by now.
create or replace function events.shared_event_page(p_token text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'event', events.public_event_json(case when s.version_id is null then e else events.event_from_version(e, v.content) end),
    'version', v.number,
    'published', coalesce(e.status, 'Draft') <> 'Draft' and events.event_page_lock(e.visibility, e.metadata) = '')
  from events.event_page_shares s
  join events.events e on e.id = s.event_id and e.deleted_at is null
  left join events.event_versions v on v.id = s.version_id
  where s.token = p_token and v.deleted_at is null;
$$;

-- As in 20261230145625_event_versions, and a shared version is kept and never written over.
create or replace function events.record_event_version()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  c_kept constant integer := 50;
  v_was jsonb;
  v_is jsonb;
  v_last events.event_versions;
  v_source text;
  v_user uuid;
begin
  begin
    v_was := events.version_content(old);
    v_is := events.version_content(new);
    if v_was = v_is then
      return null;
    end if;
    -- Set for one transaction by agent_save and by a version going live.
    v_source := coalesce(nullif(current_setting('events.version_source', true), ''), 'edit');
    v_user := coalesce(nullif(current_setting('events.version_user', true), '')::uuid, auth.uid());

    select * into v_last from events.event_versions v
     where v.event_id = new.id and v.source <> 'prepared' and v.deleted_at is null order by v.number desc limit 1;
    if v_last.id is null or v_last.content <> v_was then
      -- Nothing holds the event as it was before this change, so there would be nothing to go back to.
      perform events.add_event_version(new.id, new.project_id, 'edit', case when v_last.id is null then 'Starting point' else '' end, v_was, null, null, coalesce(old.updated_at, now()));
    elsif v_source in ('edit', 'ai') and v_last.source = v_source and v_last.name = '' and v_last.created_by is not distinct from v_user
      and v_last.created_at > now() - interval '10 minutes'
      and not exists (select 1 from events.event_version_schedules s where s.version_id = v_last.id)
      and not exists (select 1 from events.event_page_shares h where h.version_id = v_last.id) then
      update events.event_versions set content = v_is, updated_at = now() where id = v_last.id;
      return null;
    end if;
    perform events.add_event_version(new.id, new.project_id, v_source, '', v_is, v_user, nullif(current_setting('events.version_from', true), '')::integer);

    -- Versions with a name, prepared ones, ones with a schedule and shared ones are never cleared away.
    with automatic as (
      select v.id, row_number() over (order by v.number desc) as place from events.event_versions v
       where v.event_id = new.id and v.source <> 'prepared' and v.name = '' and v.deleted_at is null
         and not exists (select 1 from events.event_version_schedules s where s.version_id = v.id)
      and not exists (select 1 from events.event_page_shares h where h.version_id = v.id)
    )
    delete from events.event_versions v
     where v.event_id = new.id and (v.deleted_at is not null or v.id in (select a.id from automatic a where a.place > c_kept));
  exception when others then
    raise warning '[event_versions] version skipped: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function events.share_event_page(uuid, uuid), events.shared_event_page(text), events.record_event_version() from public, anon, authenticated;
grant execute on function events.share_event_page(uuid, uuid) to authenticated, service_role;
grant execute on function events.shared_event_page(text) to anon, authenticated, service_role;

-- @down
create or replace function events.record_event_version()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  c_kept constant integer := 50;
  v_was jsonb;
  v_is jsonb;
  v_last events.event_versions;
  v_source text;
  v_user uuid;
begin
  begin
    v_was := events.version_content(old);
    v_is := events.version_content(new);
    if v_was = v_is then
      return null;
    end if;
    -- Set for one transaction by agent_save and by a version going live.
    v_source := coalesce(nullif(current_setting('events.version_source', true), ''), 'edit');
    v_user := coalesce(nullif(current_setting('events.version_user', true), '')::uuid, auth.uid());

    select * into v_last from events.event_versions v
     where v.event_id = new.id and v.source <> 'prepared' and v.deleted_at is null order by v.number desc limit 1;
    if v_last.id is null or v_last.content <> v_was then
      -- Nothing holds the event as it was before this change, so there would be nothing to go back to.
      perform events.add_event_version(new.id, new.project_id, 'edit', case when v_last.id is null then 'Starting point' else '' end, v_was, null, null, coalesce(old.updated_at, now()));
    elsif v_source in ('edit', 'ai') and v_last.source = v_source and v_last.name = '' and v_last.created_by is not distinct from v_user
      and v_last.created_at > now() - interval '10 minutes'
      and not exists (select 1 from events.event_version_schedules s where s.version_id = v_last.id) then
      update events.event_versions set content = v_is, updated_at = now() where id = v_last.id;
      return null;
    end if;
    perform events.add_event_version(new.id, new.project_id, v_source, '', v_is, v_user, nullif(current_setting('events.version_from', true), '')::integer);

    -- Versions with a name, prepared ones and ones with a schedule are never cleared away.
    with automatic as (
      select v.id, row_number() over (order by v.number desc) as place from events.event_versions v
       where v.event_id = new.id and v.source <> 'prepared' and v.name = '' and v.deleted_at is null
         and not exists (select 1 from events.event_version_schedules s where s.version_id = v.id)
    )
    delete from events.event_versions v
     where v.event_id = new.id and (v.deleted_at is not null or v.id in (select a.id from automatic a where a.place > c_kept));
  exception when others then
    raise warning '[event_versions] version skipped: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function events.record_event_version() from public, anon, authenticated;
drop function if exists events.shared_event_page(text);
drop function if exists events.share_event_page(uuid, uuid);
drop table if exists events.event_page_shares;

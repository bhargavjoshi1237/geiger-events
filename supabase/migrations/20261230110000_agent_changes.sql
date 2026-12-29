-- @up
-- What the AI assistant changed on an event, one row per change, so each can be shown and undone.
-- agent_save writes an event and its change row together, and only when the values the change was built from are still there.
create table if not exists events.agent_changes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events (id) on delete cascade,
  project_id uuid not null,
  session_id uuid not null,
  turn uuid not null,
  call_id text not null,
  input_mark text not null default '',
  user_id uuid not null default auth.uid(),
  target text not null,
  title text not null,
  details jsonb not null default '[]'::jsonb,
  section text,
  before jsonb not null,
  after jsonb not null,
  content text not null default '',
  undone_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  -- A call sent twice is one change.
  unique (event_id, session_id, call_id)
);
create index if not exists agent_changes_session_idx on events.agent_changes (session_id, created_at);

drop trigger if exists agent_changes_event_project on events.agent_changes;
create trigger agent_changes_event_project
  before insert or update of event_id, project_id on events.agent_changes
  for each row execute function events.assert_event_in_project();

alter table events.agent_changes enable row level security;
revoke all on events.agent_changes from public, anon, authenticated;
grant select, insert on events.agent_changes to authenticated;
grant update (undone_at) on events.agent_changes to authenticated;
grant all on events.agent_changes to service_role;

drop policy if exists agent_changes_member_read on events.agent_changes;
create policy agent_changes_member_read on events.agent_changes
  for select to authenticated
  using (events.can_access_project(project_id));

drop policy if exists agent_changes_member_add on events.agent_changes;
create policy agent_changes_member_add on events.agent_changes
  for insert to authenticated
  with check (user_id = auth.uid() and events.can_access_project(project_id));

drop policy if exists agent_changes_member_undo on events.agent_changes;
create policy agent_changes_member_undo on events.agent_changes
  for update to authenticated
  using (events.can_access_project(project_id))
  with check (events.can_access_project(project_id));

-- p_seen and p_next are {"columns": {}, "metadata": {}}; a null in p_next.metadata removes that key.
-- Runs as the person, so the event's own access rules decide what they may change. Status, visibility and listing can't be set here.
create or replace function events.agent_save(
  p_event uuid, p_seen jsonb, p_next jsonb, p_change jsonb default null, p_undone uuid[] default '{}'
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_row events.events;
  v_new events.events;
  v_change events.agent_changes;
  v_columns jsonb := coalesce(p_next -> 'columns', '{}'::jsonb);
  v_patch jsonb := coalesce(p_next -> 'metadata', '{}'::jsonb);
begin
  select * into v_row from events.events where id = p_event and deleted_at is null for update;
  if not found then
    return jsonb_build_object('missing', true);
  end if;

  if exists (
    select 1 from jsonb_each(coalesce(p_seen -> 'columns', '{}'::jsonb)) s
    where s.value is distinct from coalesce(to_jsonb(v_row) -> s.key, 'null'::jsonb)
  ) or exists (
    select 1 from jsonb_each(coalesce(p_seen -> 'metadata', '{}'::jsonb)) s
    where s.value is distinct from coalesce(v_row.metadata -> s.key, 'null'::jsonb)
  ) then
    return jsonb_build_object('conflict', true);
  end if;

  v_new := jsonb_populate_record(v_row, v_columns);
  update events.events set
    name = v_new.name,
    type = v_new.type,
    event_date = v_new.event_date,
    event_time = v_new.event_time,
    timezone = v_new.timezone,
    venue = v_new.venue,
    venue_id = v_new.venue_id,
    address = v_new.address,
    city = v_new.city,
    capacity = v_new.capacity,
    organizer = v_new.organizer,
    summary = v_new.summary,
    metadata = (metadata || v_patch) - array(select p.key from jsonb_each(v_patch) p where p.value = 'null'::jsonb)
  where id = p_event
  returning * into v_row;

  if p_change is not null then
    insert into events.agent_changes (event_id, project_id, session_id, turn, call_id, input_mark, target, title, details, section, before, after, content)
    select p_event, v_row.project_id, c.session_id, c.turn, c.call_id, coalesce(c.input_mark, ''), c.target, c.title, c.details, c.section, c.before, c.after, c.content
      from jsonb_populate_record(null::events.agent_changes, p_change) c
    returning * into v_change;
  end if;

  update events.agent_changes set undone_at = clock_timestamp()
   where id = any (p_undone) and event_id = p_event and undone_at is null;

  return jsonb_build_object('row', to_jsonb(v_row), 'change', case when p_change is not null then to_jsonb(v_change) end);
end;
$$;
revoke all on function events.agent_save(uuid, jsonb, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function events.agent_save(uuid, jsonb, jsonb, jsonb, uuid[]) to authenticated, service_role;

-- @down
drop function if exists events.agent_save(uuid, jsonb, jsonb, jsonb, uuid[]);
drop table if exists events.agent_changes;

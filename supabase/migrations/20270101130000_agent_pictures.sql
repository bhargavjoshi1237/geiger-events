-- The assistant can set the cover picture and the gallery, from pictures the person gave it.

-- @up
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
  perform set_config('events.version_source', 'ai', true);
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
    cover_url = v_new.cover_url,
    gallery = coalesce(v_new.gallery, gallery),
    metadata = (metadata || v_patch) - array(select p.key from jsonb_each(v_patch) p where p.value = 'null'::jsonb)
  where id = p_event
  returning * into v_row;
  perform set_config('events.version_source', '', true);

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

-- @down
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
  perform set_config('events.version_source', 'ai', true);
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
  perform set_config('events.version_source', '', true);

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

-- @up
-- A chair somebody has been given can no longer be deleted out from under them, and a section and its chairs are saved together.
-- Push this before deploying the app: the seat map editor saves through events.save_section_seats.

-- Deleting a chair looks it up by these columns; without an index every deleted chair scans the whole table.
create index if not exists events_seat_assignments_seat_idx on events.seat_assignments (seat_id);
create index if not exists events_seat_holds_seat_idx on events.seat_holds (seat_id);
create index if not exists events_seats_companion_idx on events.seats (companion_of) where companion_of is not null;

-- 1. Guard --------------------------------------------------------------------
-- Checked at commit, so deleting an event or project passes whichever order its rows go in: by then the event is gone too.
create or replace function events.guard_assigned_seat_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from events.seats s where s.id = old.seat_id)
     and exists (select 1 from events.events e where e.id = old.event_id) then
    raise exception 'SEAT_IN_USE' using errcode = 'restrict_violation',
      detail = 'A seat that is sold, comped or blocked cannot be deleted.';
  end if;
  return null;
end;
$$;
revoke all on function events.guard_assigned_seat_delete() from public, anon, authenticated;

-- Released (refunded) rows never reach the check.
drop trigger if exists seat_assignments_guard_delete on events.seat_assignments;
create constraint trigger seat_assignments_guard_delete
  after delete on events.seat_assignments
  deferrable initially deferred
  for each row when (old.released_at is null)
  execute function events.guard_assigned_seat_delete();

-- 2. Saving sections with their chairs ----------------------------------------
-- Writes sections and all their chairs in one transaction. p_keep and p_remove must cover every chair the sections have.
-- Returns 'ok', 'locked' (a removed chair is sold, comped or blocked) or 'stale' (the chairs changed since they were read);
-- nothing is written unless it returns 'ok'.
create or replace function events.save_section_seats(
  p_map uuid,
  p_sections jsonb,
  p_keep jsonb default '[]'::jsonb,
  p_add jsonb default '[]'::jsonb,
  p_remove uuid[] default '{}'::uuid[]
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_count integer;
  v_known integer;
begin
  perform events.require_project_access((select m.project_id from events.seat_maps m where m.id = p_map));

  select array_agg(n.id) into v_ids from jsonb_to_recordset(p_sections) as n(id uuid);

  -- One save at a time per section.
  perform 1 from events.seat_map_sections s where s.id = any(v_ids) and s.seat_map_id = p_map order by s.id for update;
  get diagnostics v_count = row_count;
  if v_count = 0 or v_count <> cardinality(v_ids) then
    return 'stale';
  end if;

  select count(*), count(*) filter (where k.id is not null or s.id = any(p_remove))
    into v_count, v_known
    from events.seats s
    left join jsonb_to_recordset(p_keep) as k(id uuid) on k.id = s.id
    where s.section_id = any(v_ids);
  if v_count <> v_known or v_known <> jsonb_array_length(p_keep) + cardinality(p_remove) then
    return 'stale';
  end if;

  -- Locking the chairs first makes a sale in progress finish before the check, or fail after it.
  perform 1 from events.seats s where s.id = any(p_remove) order by s.id for update;
  if exists (select 1 from events.seat_assignments a where a.seat_id = any(p_remove) and a.released_at is null) then
    return 'locked';
  end if;
  delete from events.seats s where s.id = any(p_remove);

  -- Labels are unique within a section, so changing ones step aside first; swaps would collide otherwise.
  update events.seats s
    set row_label = '~' || s.id::text
    from jsonb_to_recordset(p_keep) as k(id uuid, row_label text, seat_label text)
    where s.id = k.id and (s.row_label, s.seat_label) is distinct from (k.row_label, k.seat_label);
  update events.seats s
    set row_label = k.row_label, seat_label = k.seat_label, x = k.x, y = k.y
    from jsonb_to_recordset(p_keep) as k(id uuid, row_label text, seat_label text, x numeric, y numeric)
    where s.id = k.id;

  insert into events.seats (id, seat_map_id, section_id, row_label, seat_label, x, y)
  select a.id, p_map, a.section_id, a.row_label, a.seat_label, a.x, a.y
    from jsonb_to_recordset(p_add) as a(id uuid, section_id uuid, row_label text, seat_label text, x numeric, y numeric)
    where a.section_id = any(v_ids);

  update events.seat_map_sections s
    set kind = n.kind, x = n.x, y = n.y, width = n.width, height = n.height, rotation = n.rotation, layout = n.layout
    from jsonb_to_recordset(p_sections)
      as n(id uuid, kind text, x numeric, y numeric, width numeric, height numeric, rotation numeric, layout jsonb)
    where s.id = n.id;

  return 'ok';
end;
$$;
revoke all on function events.save_section_seats(uuid, jsonb, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function events.save_section_seats(uuid, jsonb, jsonb, jsonb, uuid[]) to authenticated, service_role;

-- @down
drop function if exists events.save_section_seats(uuid, jsonb, jsonb, jsonb, uuid[]);
drop trigger if exists seat_assignments_guard_delete on events.seat_assignments;
drop function if exists events.guard_assigned_seat_delete();
drop index if exists events.events_seats_companion_idx;
drop index if exists events.events_seat_holds_seat_idx;
drop index if exists events.events_seat_assignments_seat_idx;

-- @up
-- Seat notes, a photo of the view from each section, and one save that puts sections back exactly as they were (undo, redo, duplicate, delete).
-- Push this before deploying the app.

-- 1. Columns ------------------------------------------------------------------
alter table events.seats add column if not exists note text not null default '';
alter table events.seats drop constraint if exists seats_note_length;
alter table events.seats add constraint seats_note_length check (char_length(note) <= 120);
-- view_path is the stored file, kept so a replaced photo can be deleted.
alter table events.seat_map_sections add column if not exists view_url text not null default '';
alter table events.seat_map_sections add column if not exists view_path text not null default '';

-- 2. What buyers see ----------------------------------------------------------
-- Adds each section's photo and each chair's note, left out when blank to keep a big map light. The function is changed as it
-- stands now, so the lock another migration puts in it (private events) stays, whichever of the two runs first.
do $do$
declare
  v_def text := pg_get_functiondef('events.public_event_seat_map(uuid)'::regprocedure);
  v_new text;
begin
  if v_def like '%s.view_url%' then return; end if;
  v_new := regexp_replace(v_def, $a$('sortOrder', s\.sort_order,)$a$, $a$\1 'viewUrl', s.view_url,$a$);
  if v_new = v_def then raise exception 'Could not add the section photo to events.public_event_seat_map'; end if;
  v_def := v_new;
  v_new := regexp_replace(v_def, $a$('companionOf', st\.companion_of\s*\))$a$,
    $a$\1 || case when st.note <> '' then jsonb_build_object('note', st.note) else '{}'::jsonb end$a$);
  if v_new = v_def then raise exception 'Could not add the seat note to events.public_event_seat_map'; end if;
  execute v_new;
end;
$do$;

-- 3. Sections set to an exact state -------------------------------------------
-- Makes p_sections and all their chairs exactly as given, by id, adding what is missing, and deletes p_delete with its chairs.
-- Returns { status, paint }: 'ok', or with nothing written 'locked' (a chair that would go is sold, given away or held) or
-- 'stale' (a chair that would go isn't in p_seen, the ones the caller last saw, so somebody else added it).
-- `paint` is the price level paint that went with deleted sections and chairs; passing it back as p_paint restores it.
create or replace function events.put_sections(
  p_map uuid,
  p_sections jsonb default '[]'::jsonb,
  p_seats jsonb default '[]'::jsonb,
  p_delete uuid[] default '{}'::uuid[],
  p_seen uuid[] default '{}'::uuid[],
  p_paint jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_ids uuid[];
  v_seats uuid[];
  v_gone uuid[];
  v_paint jsonb;
begin
  select m.project_id into v_project from events.seat_maps m where m.id = p_map and m.deleted_at is null;
  perform events.require_project_access(v_project);

  v_ids := array(select n.id from jsonb_to_recordset(p_sections) as n(id uuid));
  v_seats := array(select n.id from jsonb_to_recordset(p_seats) as n(id uuid));
  if exists (select 1 from events.seat_map_sections s where s.id = any(v_ids || p_delete) and s.seat_map_id <> p_map)
     or exists (select 1 from events.seats s where s.id = any(v_seats) and (s.seat_map_id <> p_map or not (s.section_id = any(v_ids))))
     or exists (select 1 from jsonb_to_recordset(p_seats) as n(section_id uuid) where n.section_id is null or not (n.section_id = any(v_ids)))
     or v_ids && p_delete then
    raise exception 'Those seats belong to another section' using errcode = 'check_violation';
  end if;

  -- One save at a time per section; locking the chairs that go makes a sale in progress finish before the check, or fail after it.
  perform 1 from events.seat_map_sections s where s.id = any(v_ids || p_delete) order by s.id for update;
  v_gone := array(select s.id from events.seats s where s.section_id = any(v_ids || p_delete)
                  except select unnest(v_seats));
  if exists (select unnest(v_gone) except select unnest(p_seen)) then
    return jsonb_build_object('status', 'stale');
  end if;
  perform 1 from events.seats s where s.id = any(v_gone) order by s.id for update;
  if exists (select 1 from events.seat_assignments a where a.seat_id = any(v_gone) and a.released_at is null) then
    return jsonb_build_object('status', 'locked');
  end if;

  select jsonb_agg(jsonb_build_object('event_id', l.event_id, 'section_id', l.section_id, 'row_label', l.row_label, 'seat_id', l.seat_id, 'level_id', l.level_id))
    into v_paint
    from events.event_seat_levels l
    where l.section_id = any(p_delete) or l.seat_id = any(v_gone);

  delete from events.seats s where s.id = any(v_gone);
  delete from events.seat_map_sections s where s.id = any(p_delete);

  -- The photo only comes back with a deleted section; it isn't part of an edit to one that is there.
  insert into events.seat_map_sections as s (id, seat_map_id, name, kind, x, y, width, height, rotation, layout, capacity, sort_order, view_url, view_path)
    select n.id, p_map, coalesce(n.name, 'Section'), coalesce(n.kind, 'seated'), n.x, n.y, n.width, n.height, coalesce(n.rotation, 0),
           coalesce(n.layout, '{}'::jsonb), greatest(0, coalesce(n.capacity, 0)), coalesce(n.sort_order, 0), coalesce(n.view_url, ''), coalesce(n.view_path, '')
      from jsonb_to_recordset(p_sections) as n(id uuid, name text, kind text, x numeric, y numeric, width numeric, height numeric,
        rotation numeric, layout jsonb, capacity integer, sort_order integer, view_url text, view_path text)
    on conflict (id) do update
      set name = excluded.name, kind = excluded.kind, x = excluded.x, y = excluded.y, width = excluded.width, height = excluded.height,
          rotation = excluded.rotation, layout = excluded.layout, capacity = excluded.capacity, sort_order = excluded.sort_order;

  -- Labels are unique within a section, so changing ones step aside first; swaps would collide otherwise.
  update events.seats s
    set row_label = '~' || s.id::text
    from jsonb_to_recordset(p_seats) as n(id uuid, row_label text, seat_label text)
    where s.id = n.id and (s.row_label, s.seat_label) is distinct from (n.row_label, n.seat_label);
  insert into events.seats (id, seat_map_id, section_id, row_label, seat_label, x, y)
    select n.id, p_map, n.section_id, n.row_label, n.seat_label, n.x, n.y
      from jsonb_to_recordset(p_seats) as n(id uuid, section_id uuid, row_label text, seat_label text, x numeric, y numeric)
    on conflict (id) do nothing;
  -- Pairs come last, once both chairs are there.
  update events.seats s
    set row_label = n.row_label, seat_label = n.seat_label, x = n.x, y = n.y, kind = coalesce(n.kind, 'standard'),
        note = left(coalesce(n.note, ''), 120), active = coalesce(n.active, true),
        companion_of = (select c.id from events.seats c where c.id = n.companion_of and c.seat_map_id = p_map)
    from jsonb_to_recordset(p_seats) as n(id uuid, row_label text, seat_label text, x numeric, y numeric, kind text, note text, active boolean, companion_of uuid)
    where s.id = n.id;

  insert into events.event_seat_levels (event_id, section_id, row_label, seat_id, level_id)
    select l.event_id, l.section_id, l.row_label, l.seat_id, l.level_id
      from jsonb_to_recordset(p_paint) as l(event_id uuid, section_id uuid, row_label text, seat_id uuid, level_id text)
      join events.events e on e.id = l.event_id and e.project_id = v_project
      where l.section_id = any(v_ids) and (l.seat_id is null or l.seat_id = any(v_seats)) and l.level_id is not null
    on conflict do nothing;

  return jsonb_build_object('status', 'ok', 'paint', coalesce(v_paint, '[]'::jsonb));
end;
$$;
revoke all on function events.put_sections(uuid, jsonb, jsonb, uuid[], uuid[], jsonb) from public, anon;
grant execute on function events.put_sections(uuid, jsonb, jsonb, uuid[], uuid[], jsonb) to authenticated, service_role;

-- 4. Seats taken off the map ----------------------------------------------------
-- An inactive chair is a gap: no map shows it and nobody can buy it. So one that is sold, given away or held has to stay active.
create or replace function events.guard_assigned_seat_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A sale that has already taken this chair finishes before the check.
  perform 1 from events.seats s where s.id = new.id for update;
  if exists (select 1 from events.seat_assignments a where a.seat_id = new.id and a.released_at is null) then
    raise exception 'SEAT_IN_USE' using errcode = 'restrict_violation',
      detail = 'A seat that is sold, given away or held cannot be taken off the map.';
  end if;
  return new;
end;
$$;
revoke all on function events.guard_assigned_seat_off() from public, anon, authenticated;
drop trigger if exists seats_guard_off on events.seats;
create trigger seats_guard_off
  before update of active on events.seats
  for each row when (old.active and not new.active)
  execute function events.guard_assigned_seat_off();

-- 5. Standing places ------------------------------------------------------------
-- A chair given away counts as a ticket sold, so it has to be taken off again like a bought one, or it used up a standing place.
do $do$
declare
  v_def text := pg_get_functiondef('events.standing_places_left(uuid, text)'::regprocedure);
  v_new text := regexp_replace(v_def, $a$a\.status = 'sold' and a\.order_id$a$, $a$a.status in ('sold', 'comp') and a.order_id$a$);
begin
  if v_def like '%a.status in (''sold'', ''comp'') and a.order_id%' then return; end if;
  if v_new = v_def then raise exception 'Could not count given seats in events.standing_places_left'; end if;
  execute v_new;
end;
$do$;

notify pgrst, 'reload schema';

-- @down
drop trigger if exists seats_guard_off on events.seats;
drop function if exists events.guard_assigned_seat_off();
drop function if exists events.put_sections(uuid, jsonb, jsonb, uuid[], uuid[], jsonb);
do $do$
declare
  v_def text := pg_get_functiondef('events.public_event_seat_map(uuid)'::regprocedure);
begin
  v_def := replace(v_def, $a$ 'viewUrl', s.view_url,$a$, '');
  v_def := replace(v_def, $a$ || case when st.note <> '' then jsonb_build_object('note', st.note) else '{}'::jsonb end$a$, '');
  execute v_def;
end;
$do$;
do $do$
begin
  execute replace(pg_get_functiondef('events.standing_places_left(uuid, text)'::regprocedure), $a$a.status in ('sold', 'comp') and a.order_id$a$, $a$a.status = 'sold' and a.order_id$a$);
end;
$do$;
alter table events.seat_map_sections drop column if exists view_path;
alter table events.seat_map_sections drop column if exists view_url;
alter table events.seats drop column if exists note;
notify pgrst, 'reload schema';

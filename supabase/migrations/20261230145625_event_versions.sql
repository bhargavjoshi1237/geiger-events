-- Versions of an event: every change is kept, any version can be made live, and one can go live at a set time and go back after.
-- An event's own row is public, so versions live in member-only tables that visitors can never read.

-- @up
create table if not exists events.event_versions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events (id) on delete cascade,
  project_id uuid not null,
  number integer not null,
  name text not null default '' check (char_length(name) <= 120),
  source text not null check (source in ('edit', 'ai', 'restored', 'prepared', 'scheduled')),
  -- The version this one was made from.
  from_number integer,
  content jsonb not null,
  mark text generated always as (md5(content::text)) stored,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A deleted version leaves an empty row behind, so its number is never used twice.
  deleted_at timestamptz,
  unique (event_id, number)
);

create table if not exists events.event_version_schedules (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events.events (id) on delete cascade,
  project_id uuid not null,
  version_id uuid not null references events.event_versions (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz check (ends_at > starts_at),
  -- waiting: not live yet. live: live, and goes back at ends_at. refused: it couldn't, for `reason`.
  state text not null default 'waiting' check (state in ('waiting', 'live', 'done', 'refused', 'cancelled')),
  reason text not null default '',
  -- {"replaced": [settings changed by hand before it went live], "kept": [settings changed since, left alone on going back], "soldOut": [names of tickets people hold]}.
  notes jsonb not null default '{}'::jsonb,
  -- The event when this was scheduled, just before it started, and just after.
  base jsonb,
  before jsonb,
  applied jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index if not exists event_version_schedules_event_idx on events.event_version_schedules (event_id);
create index if not exists event_version_schedules_version_idx on events.event_version_schedules (version_id);
create index if not exists event_version_schedules_due_idx on events.event_version_schedules (starts_at) where state in ('waiting', 'live');

drop trigger if exists event_versions_event_project on events.event_versions;
create trigger event_versions_event_project
  before insert or update of event_id, project_id on events.event_versions
  for each row execute function events.assert_event_in_project();
drop trigger if exists event_version_schedules_event_project on events.event_version_schedules;
create trigger event_version_schedules_event_project
  before insert or update of event_id, project_id on events.event_version_schedules
  for each row execute function events.assert_event_in_project();

-- Members read both and may rename a version. Everything else goes through the functions below.
alter table events.event_versions enable row level security;
alter table events.event_version_schedules enable row level security;
revoke all on events.event_versions, events.event_version_schedules from public, anon, authenticated;
grant select on events.event_versions, events.event_version_schedules to authenticated;
grant update (name) on events.event_versions to authenticated;
grant all on events.event_versions, events.event_version_schedules to service_role;

drop policy if exists event_versions_member_read on events.event_versions;
create policy event_versions_member_read on events.event_versions
  for select to authenticated
  using (deleted_at is null and events.can_access_project(project_id));
drop policy if exists event_versions_member_rename on events.event_versions;
create policy event_versions_member_rename on events.event_versions
  for update to authenticated
  using (deleted_at is null and events.can_access_project(project_id))
  with check (events.can_access_project(project_id));
drop policy if exists event_version_schedules_member_read on events.event_version_schedules;
create policy event_version_schedules_member_read on events.event_version_schedules
  for select to authenticated
  using (events.can_access_project(project_id));

-- ---------------------------------------------------------------------------
-- What a version holds
-- ---------------------------------------------------------------------------

-- The one list of settings a version never holds, so they never make a version and going live never changes them:
-- counts kept by sales, records of drafting and publishing, who can open the page, and what is stored together with
-- other tables (seat maps, exhibitor floors, sponsor deals). Columns not named in version_content are left out the same way.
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

create or replace function events.version_content(p_row events.events)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'columns', jsonb_build_object(
      'name', p_row.name, 'type', p_row.type, 'event_date', p_row.event_date, 'event_time', p_row.event_time, 'timezone', p_row.timezone,
      'venue', p_row.venue, 'venue_id', p_row.venue_id, 'address', p_row.address, 'city', p_row.city, 'capacity', p_row.capacity,
      'organizer', p_row.organizer, 'summary', p_row.summary, 'cover_url', p_row.cover_url, 'gallery', p_row.gallery),
    'metadata', case when jsonb_typeof(p_row.metadata) = 'object' then p_row.metadata - events.version_left_out() else '{}'::jsonb end);
$$;

create or replace function events.json_list(p_value jsonb)
returns jsonb language sql immutable set search_path = ''
as $$ select case when jsonb_typeof(p_value) = 'array' then p_value else '[]'::jsonb end; $$;

create or replace function events.json_number(p_value jsonb)
returns numeric language sql immutable set search_path = ''
as $$ select case when p_value #>> '{}' ~ '^\s*-?\d+(\.\d+)?\s*$' then (p_value #>> '{}')::numeric else 0 end; $$;

-- The event as it would be with this content: everything a version doesn't hold stays as it is on p_row.
create or replace function events.event_from_version(p_row events.events, p_content jsonb)
returns events.events language plpgsql stable set search_path = ''
as $$
declare
  c_stock constant text := 'pur\_inv\_%';
  v events.events := jsonb_populate_record(p_row, coalesce(p_content -> 'columns', '{}'::jsonb));
  v_live jsonb := case when jsonb_typeof(p_row.metadata) = 'object' then p_row.metadata else '{}'::jsonb end;
  v_meta jsonb := coalesce(p_content -> 'metadata', '{}'::jsonb) - events.version_left_out();
  v_extras jsonb;
begin
  v.name := coalesce(v.name, p_row.name);
  v.type := coalesce(v.type, p_row.type);
  v.timezone := coalesce(v.timezone, p_row.timezone);
  v.capacity := coalesce(v.capacity, p_row.capacity);
  v.gallery := coalesce(v.gallery, p_row.gallery);

  if v.venue_id is null then
    -- Setting up seats links the same venue to its saved one, and the seat map needs that link.
    if coalesce(v_live #>> '{seating,seatMapId}', '') <> '' and lower(btrim(coalesce(v.venue, ''))) = lower(btrim(coalesce(p_row.venue, ''))) then
      v.venue_id := p_row.venue_id;
    end if;
  elsif v.venue_id is distinct from p_row.venue_id
    and not exists (select 1 from events.venues s where s.id = v.venue_id and s.project_id = p_row.project_id and s.deleted_at is null) then
    v.venue_id := null;
  end if;

  -- Add-ons sold from stock belong to their inventory allocation, so they stay as they are now.
  select jsonb_agg(x.item order by x.place) into v_extras from (
    select coalesce(l.item, m.item) as item, m.place
      from jsonb_array_elements(events.json_list(v_meta -> 'purchasables')) with ordinality m(item, place)
      left join jsonb_array_elements(events.json_list(v_live -> 'purchasables')) l(item) on l.item ->> 'id' = m.item ->> 'id' and m.item ->> 'id' like c_stock
     where l.item is not null or coalesce(m.item ->> 'id', '') not like c_stock
    union all
    select l.item, 1000000 + l.place
      from jsonb_array_elements(events.json_list(v_live -> 'purchasables')) with ordinality l(item, place)
     where l.item ->> 'id' like c_stock
       and not exists (select 1 from jsonb_array_elements(events.json_list(v_meta -> 'purchasables')) m(item) where m.item ->> 'id' = l.item ->> 'id')
  ) x;
  if v_extras is not null or jsonb_array_length(events.json_list(v_meta -> 'purchasables')) > 0 then
    v_meta := v_meta || jsonb_build_object('purchasables', coalesce(v_extras, '[]'::jsonb));
  end if;

  v.metadata := v_meta || coalesce((select jsonb_object_agg(l.key, l.value) from jsonb_each(v_live) l where l.key = any (events.version_left_out())), '{}'::jsonb);
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- What can't go live
-- ---------------------------------------------------------------------------

-- Discounts that are on with numbers nobody set. The same rules as unsetDeals() in lib/agent/deals.js.
create or replace function events.unset_deals(p_metadata jsonb)
returns text[] language sql immutable set search_path = ''
as $$
  select array_remove(array[
    case when p_metadata #> '{ticketRules,earlybird}' = 'true'::jsonb and (
      events.json_number(case when p_metadata #>> '{earlybird,mode}' = 'flat' then p_metadata #> '{earlybird,amount}' else p_metadata #> '{earlybird,percent}' end) <= 0
      or coalesce(p_metadata #>> '{earlybird,endAt}', '') = '') then 'Early-bird pricing' end,
    case when p_metadata #> '{ticketRules,groupPurchase}' = 'true'::jsonb and (
      coalesce(p_metadata #>> '{groupPurchase,discountPercent}', '') = '' or coalesce(p_metadata #>> '{groupPurchase,minSeats}', '') = '') then 'Group purchasing' end,
    case when p_metadata #> '{ticketRules,donation}' = 'true'::jsonb and (
      coalesce(p_metadata #>> '{donation,suggestedAmounts}', '') = ''
      or (p_metadata #> '{donation,suggestedAmounts}' = '[]'::jsonb and p_metadata #> '{donation,allowCustom}' = 'false'::jsonb)
      or (p_metadata #> '{donation,required}' = 'true'::jsonb and coalesce(p_metadata #>> '{donation,minAmount}', '') = '')) then 'Donations' end
  ], null);
$$;

-- Why the event can't become p_next, in words for the organiser, or ''. Starts from the same refusals as harm() in lib/agent/changes.js.
create or replace function events.version_problem(p_now events.events, p_next events.events)
returns text language plpgsql stable set search_path = ''
as $$
declare
  v_had jsonb := events.json_list(p_now.metadata -> 'tickets');
  v_left jsonb := events.json_list(p_next.metadata -> 'tickets');
  v_names text;
begin
  select string_agg(coalesce(nullif(t.item ->> 'name', ''), 'Untitled ticket'), ', ') into v_names
    from jsonb_array_elements(v_had) t(item)
   where events.json_number(p_now.metadata -> 'ticketSold' -> (t.item ->> 'id')) > 0
     and not exists (select 1 from jsonb_array_elements(v_left) n(item) where n.item ->> 'id' = t.item ->> 'id');
  if v_names is not null then
    return 'People already hold tickets this version doesn''t have: ' || v_names || '.';
  end if;

  select string_agg(coalesce(nullif(t.item ->> 'label', ''), nullif(t.item ->> 'name', ''), 'Untitled slot'), ', ') into v_names
    from jsonb_array_elements(events.json_list(p_now.metadata -> 'slots')) t(item)
   where events.json_number(p_now.metadata -> 'slotsSold' -> (t.item ->> 'id')) > 0
     and not exists (select 1 from jsonb_array_elements(events.json_list(p_next.metadata -> 'slots')) n(item) where n.item ->> 'id' = t.item ->> 'id');
  if v_names is not null then
    return 'People have booked time slots this version doesn''t have: ' || v_names || '.';
  end if;

  if jsonb_array_length(v_had) > 0 and jsonb_array_length(v_left) = 0 and p_now.status <> 'Draft' then
    return 'The event would have no tickets left, and people could register for free.';
  end if;

  select string_agg(d.title, ', ') into v_names from unnest(events.unset_deals(p_next.metadata)) d(title)
   where d.title <> all (events.unset_deals(p_now.metadata));
  if v_names is not null then
    return 'A discount is on in this version, but its numbers were never filled in: ' || v_names || '.';
  end if;

  select string_agg(coalesce(nullif(t.item ->> 'name', ''), 'Untitled ticket'), ', ') into v_names
    from jsonb_array_elements(v_had) t(item)
   where t.item ->> 'id' <> ''
     and jsonb_path_exists(jsonb_build_array(p_now.metadata -> 'seating', p_now.metadata -> 'expo'), '$.** ? (@ == $id)', jsonb_build_object('id', t.item ->> 'id'))
     and not exists (select 1 from jsonb_array_elements(v_left) n(item) where n.item ->> 'id' = t.item ->> 'id');
  if v_names is not null then
    return 'Your seats or booths are sold with tickets this version doesn''t have: ' || v_names || '. Change that in Seating or Exhibitor Floor first.';
  end if;

  if coalesce(p_now.metadata #>> '{seating,seatMapId}', '') <> '' and p_next.venue_id is distinct from p_now.venue_id then
    return 'This version is at another venue, and seats are sold from the current venue''s seat map. Take the map off in Seating first.';
  end if;
  return '';
end;
$$;

-- ---------------------------------------------------------------------------
-- Joining two changes, so a schedule never undoes what someone else edited
-- ---------------------------------------------------------------------------

create or replace function events.json_has_ids(p_list jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select jsonb_typeof(p_list) = 'array' and (
    select coalesce(bool_and(coalesce(i.item ->> 'id', '') <> ''), true) and count(*) = count(distinct i.item ->> 'id')
      from jsonb_array_elements(events.json_list(p_list)) i(item));
$$;

-- Makes the change from p_from to p_to on top of p_now, down to a single field or list item. SQL null means "not there".
-- Where p_now was changed too, `clash` is true and p_to wins only if p_to_wins.
create or replace function events.merge_json(p_now jsonb, p_from jsonb, p_to jsonb, p_to_wins boolean, out value jsonb, out clash boolean)
language plpgsql immutable set search_path = ''
as $$
declare
  v_key text;
  v_part record;
begin
  clash := false;
  if p_now is not distinct from p_from then
    value := p_to;
  elsif p_from is not distinct from p_to or p_now is not distinct from p_to then
    value := p_now;
  elsif jsonb_typeof(p_now) = 'object' and jsonb_typeof(p_from) = 'object' and jsonb_typeof(p_to) = 'object' then
    value := '{}'::jsonb;
    for v_key in select jsonb_object_keys(p_now) union select jsonb_object_keys(p_to) loop
      select * into v_part from events.merge_json(p_now -> v_key, p_from -> v_key, p_to -> v_key, p_to_wins);
      clash := clash or v_part.clash;
      if v_part.value is not null then
        value := value || jsonb_build_object(v_key, v_part.value);
      end if;
    end loop;
  elsif events.json_has_ids(p_now) and events.json_has_ids(p_from) and events.json_has_ids(p_to) then
    value := '[]'::jsonb;
    -- In the order of p_to, unless p_now was put in an order of its own.
    for v_part in
      with n as (select i.item, i.item ->> 'id' as id, i.place from jsonb_array_elements(p_now) with ordinality i(item, place)),
           f as (select i.item, i.item ->> 'id' as id, i.place from jsonb_array_elements(p_from) with ordinality i(item, place)),
           t as (select i.item, i.item ->> 'id' as id, i.place from jsonb_array_elements(p_to) with ordinality i(item, place)),
           moved as (select (select array_agg(n.id order by n.place) from n where n.id in (select f.id from f))
                       is distinct from (select array_agg(f.id order by f.place) from f where f.id in (select n.id from n)) as yes)
      select m.value, m.clash
        from (select id, n.item as now_item, n.place as now_place, t.item as to_item, t.place as to_place from n full join t using (id)) b
        left join f using (id)
        cross join moved
        cross join lateral events.merge_json(b.now_item, f.item, b.to_item, p_to_wins) m
       order by case when moved.yes then b.now_place else b.to_place end nulls last, b.now_place, b.to_place
    loop
      clash := clash or v_part.clash;
      if v_part.value is not null then
        value := value || jsonb_build_array(v_part.value);
      end if;
    end loop;
  else
    value := case when p_to_wins then p_to else p_now end;
    clash := true;
  end if;
end;
$$;

-- The same for a whole version. `clashes` names the settings both sides changed.
create or replace function events.merge_version(p_now jsonb, p_from jsonb, p_to jsonb, p_to_wins boolean, out content jsonb, out clashes text[])
language plpgsql immutable set search_path = ''
as $$
declare
  v_part text;
  v_key text;
  v_merged record;
  v_out jsonb;
begin
  content := '{}'::jsonb;
  clashes := '{}';
  foreach v_part in array array['columns', 'metadata'] loop
    v_out := '{}'::jsonb;
    for v_key in select jsonb_object_keys(p_now -> v_part) union select jsonb_object_keys(p_to -> v_part) order by 1 loop
      select * into v_merged from events.merge_json(p_now -> v_part -> v_key, p_from -> v_part -> v_key, p_to -> v_part -> v_key, p_to_wins);
      if v_merged.clash then
        clashes := clashes || v_key;
      end if;
      if v_merged.value is not null then
        v_out := v_out || jsonb_build_object(v_key, v_merged.value);
      end if;
    end loop;
    content := content || jsonb_build_object(v_part, v_out);
  end loop;
end;
$$;

-- Going back would take away tickets or time slots people bought meanwhile. They stay on the event instead, as sold out.
create or replace function events.keep_sold(p_now jsonb, p_next jsonb, out metadata jsonb, out names text[])
language plpgsql immutable set search_path = ''
as $$
declare
  v_list record;
  v_item jsonb;
  v_sold numeric;
begin
  metadata := p_next;
  names := '{}';
  for v_list in select * from (values ('tickets', 'ticketSold', 'qty'), ('slots', 'slotsSold', 'capacity')) l(key, counter, room) loop
    for v_item in select i.item from jsonb_array_elements(events.json_list(p_now -> v_list.key)) i(item) loop
      v_sold := events.json_number(p_now -> v_list.counter -> (v_item ->> 'id'));
      if v_sold > 0 and not exists (select 1 from jsonb_array_elements(events.json_list(metadata -> v_list.key)) n(item) where n.item ->> 'id' = v_item ->> 'id') then
        metadata := metadata || jsonb_build_object(v_list.key,
          events.json_list(metadata -> v_list.key) || jsonb_build_array((v_item - 'releases') || jsonb_build_object(v_list.room, v_sold)));
        names := names || coalesce(nullif(v_item ->> 'name', ''), nullif(v_item ->> 'label', ''), 'Untitled');
      end if;
    end loop;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Keeping versions
-- ---------------------------------------------------------------------------

-- The caller holds the event's row, so two versions never get the same number.
create or replace function events.add_event_version(
  p_event uuid, p_project uuid, p_source text, p_name text, p_content jsonb, p_user uuid, p_from integer default null, p_at timestamptz default now()
)
returns events.event_versions language sql volatile set search_path = ''
as $$
  insert into events.event_versions (event_id, project_id, number, source, name, content, created_by, from_number, created_at, updated_at)
  select p_event, p_project, coalesce(max(v.number), 0) + 1, p_source, btrim(p_name), p_content, p_user, p_from, p_at, p_at
    from events.event_versions v where v.event_id = p_event
  returning *;
$$;

-- Runs on every save and every sale. Sales change nothing a version holds, so they stop at the first comparison,
-- and whatever goes wrong here never stops the save it follows.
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

drop trigger if exists events_versions on events.events;
create trigger events_versions
  after update of name, type, event_date, event_time, timezone, venue, venue_id, address, city, capacity, organizer, summary, cover_url, gallery, metadata
  on events.events
  for each row execute function events.record_event_version();

-- agent_save as in 20261230110000, and its change is marked as made with AI.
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
revoke all on function events.agent_save(uuid, jsonb, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function events.agent_save(uuid, jsonb, jsonb, jsonb, uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Making a version live
-- ---------------------------------------------------------------------------

-- Writes p_next over p_now, whose row the caller holds, and returns why it wouldn't, or ''.
create or replace function events.put_event_version(p_now events.events, p_next events.events, p_source text, p_user uuid, p_from integer)
returns text language plpgsql volatile set search_path = ''
as $$
declare
  v_why text := events.version_problem(p_now, p_next);
begin
  if v_why <> '' then
    return v_why;
  end if;
  perform set_config('events.version_source', p_source, true), set_config('events.version_user', coalesce(p_user::text, ''), true),
    set_config('events.version_from', coalesce(p_from::text, ''), true);
  update events.events set
    name = p_next.name,
    type = p_next.type,
    event_date = p_next.event_date,
    event_time = p_next.event_time,
    timezone = p_next.timezone,
    venue = p_next.venue,
    venue_id = p_next.venue_id,
    address = p_next.address,
    city = p_next.city,
    capacity = p_next.capacity,
    organizer = p_next.organizer,
    summary = p_next.summary,
    cover_url = p_next.cover_url,
    gallery = p_next.gallery,
    metadata = p_next.metadata
  where id = p_now.id;
  perform set_config('events.version_source', '', true), set_config('events.version_user', '', true), set_config('events.version_from', '', true);
  return '';
end;
$$;

-- The event of a version the caller may work on, with its row held, or null.
create or replace function events.lock_version_event(p_version uuid)
returns events.events language plpgsql volatile set search_path = ''
as $$
declare
  v_row events.events;
begin
  select e.* into v_row from events.event_versions v join events.events e on e.id = v.event_id
   where v.id = p_version and v.deleted_at is null and e.deleted_at is null for update of e;
  if not found or auth.uid() is null or not events.can_access_project(v_row.project_id) then
    return null;
  end if;
  return v_row;
end;
$$;

-- Every version without its content, newest first, and what is scheduled. Null when the caller can't work on the event.
create or replace function events.event_version_list(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_row events.events;
begin
  select * into v_row from events.events e where e.id = p_event and e.deleted_at is null;
  if not found or auth.uid() is null or not events.can_access_project(v_row.project_id) then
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
  if v_content is null or v_row.id is null or auth.uid() is null or not events.can_access_project(v_row.project_id) then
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
  if not found or auth.uid() is null or not events.can_access_project(v_row.project_id) then
    return jsonb_build_object('missing', true);
  end if;
  v_live := events.version_content(v_row);
  v_version := events.add_event_version(p_event, v_row.project_id, 'prepared', coalesce(p_name, ''), events.version_content(events.event_from_version(v_row, jsonb_build_object(
    'columns', (v_live -> 'columns') || coalesce(p_patch -> 'columns', '{}'::jsonb),
    'metadata', (v_live -> 'metadata') || coalesce(p_patch -> 'metadata', '{}'::jsonb)))), auth.uid());
  return jsonb_build_object('id', v_version.id, 'number', v_version.number);
end;
$$;

create or replace function events.duplicate_event_version(p_version uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row events.events := events.lock_version_event(p_version);
  v_from events.event_versions;
  v_copy events.event_versions;
begin
  if v_row.id is null then
    return jsonb_build_object('missing', true);
  end if;
  select * into v_from from events.event_versions v where v.id = p_version;
  v_copy := events.add_event_version(v_row.id, v_row.project_id, 'prepared', left(coalesce(nullif(v_from.name, ''), 'Version ' || v_from.number), 113) || ' (copy)', v_from.content, auth.uid(), v_from.number);
  return jsonb_build_object('id', v_copy.id, 'number', v_copy.number);
end;
$$;

create or replace function events.delete_event_version(p_version uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row events.events := events.lock_version_event(p_version);
begin
  if v_row.id is null then
    return jsonb_build_object('missing', true);
  end if;
  if exists (select 1 from events.event_version_schedules s where s.version_id = p_version and s.state in ('waiting', 'live')) then
    return jsonb_build_object('refused', 'This version is scheduled. Cancel the schedule first.');
  end if;
  if p_version = (select v.id from events.event_versions v where v.event_id = v_row.id and v.source <> 'prepared' and v.deleted_at is null order by v.number desc limit 1) then
    return jsonb_build_object('refused', 'This is the event as it is now, so it can''t be deleted.');
  end if;
  delete from events.event_version_schedules s where s.version_id = p_version;
  update events.event_versions set deleted_at = now(), name = '', content = '{}'::jsonb where id = p_version;
  return jsonb_build_object('ok', true);
end;
$$;

-- p_seen is the mark of the event the person was looking at. If someone changed it since, nothing is written over their edit.
create or replace function events.make_event_version_live(p_version uuid, p_seen text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row events.events := events.lock_version_event(p_version);
  v_version events.event_versions;
  v_why text;
begin
  if v_row.id is null then
    return jsonb_build_object('missing', true);
  end if;
  if p_seen is distinct from md5(events.version_content(v_row)::text) then
    return jsonb_build_object('conflict', true);
  end if;
  select * into v_version from events.event_versions v where v.id = p_version;
  v_why := events.put_event_version(v_row, events.event_from_version(v_row, v_version.content), 'restored', auth.uid(), v_version.number);
  if v_why <> '' then
    return jsonb_build_object('refused', v_why);
  end if;
  return jsonb_build_object('row', (select to_jsonb(e) from events.events e where e.id = v_row.id));
end;
$$;

-- Times are the event's own local times. Only what this version changes about the event as it is now will change then.
create or replace function events.schedule_event_version(p_version uuid, p_seen text, p_starts timestamp, p_ends timestamp default null)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row events.events := events.lock_version_event(p_version);
  v_live jsonb;
  v_next events.events;
  v_starts timestamptz;
  v_ends timestamptz;
  v_why text;
  v_id uuid;
begin
  if v_row.id is null then
    return jsonb_build_object('missing', true);
  end if;
  v_live := events.version_content(v_row);
  if p_seen is distinct from md5(v_live::text) then
    return jsonb_build_object('conflict', true);
  end if;
  begin
    v_starts := p_starts at time zone v_row.timezone;
    v_ends := p_ends at time zone v_row.timezone;
  exception when invalid_parameter_value then
    return jsonb_build_object('refused', 'This event''s time zone isn''t one we know. Pick another in Location & Time first.');
  end;
  if v_starts is null or v_starts <= now() then
    return jsonb_build_object('refused', 'Pick a time that hasn''t passed yet.');
  elsif v_ends <= v_starts then
    return jsonb_build_object('refused', 'It has to go back after it goes live.');
  end if;
  v_next := events.event_from_version(v_row, (select v.content from events.event_versions v where v.id = p_version));
  if events.version_content(v_next) = v_live then
    return jsonb_build_object('refused', 'This version is the same as the event is now.');
  end if;
  v_why := events.version_problem(v_row, v_next);
  if v_why <> '' then
    return jsonb_build_object('refused', v_why);
  end if;
  -- One that doesn't go back takes up its own minute.
  if exists (
    select 1 from events.event_version_schedules s
     where s.event_id = v_row.id and s.state in ('waiting', 'live')
       and s.starts_at < coalesce(v_ends, v_starts + interval '1 minute')
       and v_starts < coalesce(s.ends_at, s.starts_at + interval '1 minute')
  ) then
    return jsonb_build_object('refused', 'Another version is already set for that time.');
  end if;
  insert into events.event_version_schedules (event_id, project_id, version_id, starts_at, ends_at, base, created_by)
  values (v_row.id, v_row.project_id, p_version, v_starts, v_ends, v_live, auth.uid()) returning id into v_id;
  return jsonb_build_object('id', v_id);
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
   where s.id = p_schedule and s.state = p_state and auth.uid() is not null and events.can_access_project(s.project_id);
  return found;
end;
$$;

-- Whether a file is still shown by this event, by one of its versions, or by a version of an event copied from it.
create or replace function events.event_file_in_use(p_event uuid, p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(bool_or(position(p_path in events.version_content(e)::text) > 0 or exists (
      select 1 from events.event_versions v where v.event_id = e.id and v.deleted_at is null and position(p_path in v.content::text) > 0)), false)
    from events.events e
   where (e.id = p_event or e.metadata @> jsonb_build_object('draftCheck', jsonb_build_object('from', jsonb_build_object('events', jsonb_build_array(p_event)))))
     and p_path <> '' and auth.uid() is not null and events.can_access_project(e.project_id);
$$;

-- ---------------------------------------------------------------------------
-- Schedules
-- ---------------------------------------------------------------------------

-- Starts or ends one schedule. The caller holds its row.
create or replace function events.run_event_version_schedule(p_schedule events.event_version_schedules)
returns void language plpgsql volatile set search_path = ''
as $$
declare
  s events.event_version_schedules := p_schedule;
  v_version events.event_versions;
  v_row events.events;
  v_next events.events;
  v_live jsonb;
  v_merged record;
  v_sold record;
  v_why text := '';
begin
  select * into v_row from events.events e where e.id = s.event_id for update;
  select * into v_version from events.event_versions v where v.id = s.version_id;
  v_live := events.version_content(v_row);

  if v_row.deleted_at is not null then
    v_why := 'The event was deleted.';
  elsif s.state = 'waiting' and s.ends_at <= now() then
    v_why := 'The time it was set for had already passed.';
  elsif s.state = 'waiting' then
    select * into v_merged from events.merge_version(v_live, s.base, v_version.content, true);
    v_why := events.put_event_version(v_row, events.event_from_version(v_row, v_merged.content), 'scheduled', s.created_by, v_version.number);
    if v_why = '' then
      update events.event_version_schedules set
        state = case when s.ends_at is null then 'done' else 'live' end, started_at = now(), base = null,
        notes = case when cardinality(v_merged.clashes) > 0 then jsonb_build_object('replaced', v_merged.clashes) else '{}'::jsonb end,
        before = case when s.ends_at is not null then v_live end,
        applied = case when s.ends_at is not null then (select events.version_content(e) from events.events e where e.id = v_row.id) end
       where id = s.id;
    end if;
  else
    select * into v_merged from events.merge_version(v_live, s.applied, s.before, false);
    v_next := events.event_from_version(v_row, v_merged.content);
    select * into v_sold from events.keep_sold(v_row.metadata, v_next.metadata);
    v_next.metadata := v_sold.metadata;
    v_why := events.put_event_version(v_row, v_next, 'scheduled', s.created_by, null);
    if v_why = '' then
      update events.event_version_schedules set state = 'done', ended_at = now(), before = null, applied = null,
        notes = s.notes || case when cardinality(v_merged.clashes) > 0 then jsonb_build_object('kept', v_merged.clashes) else '{}'::jsonb end
          || case when cardinality(v_sold.names) > 0 then jsonb_build_object('soldOut', v_sold.names) else '{}'::jsonb end
       where id = s.id;
    end if;
  end if;
  if v_why <> '' then
    update events.event_version_schedules set state = 'refused', reason = v_why where id = s.id;
  end if;
end;
$$;

-- Everything that is due, oldest first. One that fails is tried again every minute for ten minutes, then shown as refused.
create or replace function events.run_event_version_schedules()
returns integer language plpgsql volatile security definer set search_path = ''
as $$
declare
  s events.event_version_schedules;
  v_count integer := 0;
begin
  for s in
    select * from events.event_version_schedules d
     where (d.state = 'waiting' and d.starts_at <= now()) or (d.state = 'live' and d.ends_at <= now())
     order by case d.state when 'live' then d.ends_at else d.starts_at end, d.state
     limit 100 for update skip locked
  loop
    begin
      perform events.run_event_version_schedule(s);
      v_count := v_count + 1;
    exception when others then
      raise warning '[event_versions] schedule % failed: %', s.id, sqlerrm;
      if (case s.state when 'live' then s.ends_at else s.starts_at end) < now() - interval '10 minutes' then
        update events.event_version_schedules set state = 'refused', reason = 'Something went wrong on our side, so nothing was changed.' where id = s.id;
      end if;
    end;
  end loop;
  return v_count;
end;
$$;

-- Members call the ones that check who they are; the rest only run inside them.
revoke all on function events.version_left_out(), events.version_content(events.events), events.json_list(jsonb), events.json_number(jsonb),
  events.event_from_version(events.events, jsonb), events.unset_deals(jsonb), events.version_problem(events.events, events.events), events.json_has_ids(jsonb),
  events.merge_json(jsonb, jsonb, jsonb, boolean), events.merge_version(jsonb, jsonb, jsonb, boolean), events.keep_sold(jsonb, jsonb),
  events.add_event_version(uuid, uuid, text, text, jsonb, uuid, integer, timestamptz), events.record_event_version(),
  events.put_event_version(events.events, events.events, text, uuid, integer), events.lock_version_event(uuid),
  events.run_event_version_schedule(events.event_version_schedules), events.run_event_version_schedules(),
  events.event_version_list(uuid), events.event_version_detail(uuid), events.save_event_version(uuid, text, jsonb), events.duplicate_event_version(uuid),
  events.delete_event_version(uuid), events.make_event_version_live(uuid, text), events.schedule_event_version(uuid, text, timestamp, timestamp),
  events.cancel_event_version_schedule(uuid, text), events.event_file_in_use(uuid, text)
  from public, anon, authenticated;
grant execute on function
  events.event_version_list(uuid), events.event_version_detail(uuid), events.save_event_version(uuid, text, jsonb), events.duplicate_event_version(uuid),
  events.delete_event_version(uuid), events.make_event_version_live(uuid, text), events.schedule_event_version(uuid, text, timestamp, timestamp),
  events.cancel_event_version_schedule(uuid, text), events.event_file_in_use(uuid, text)
  to authenticated;
grant execute on function events.run_event_version_schedules() to service_role;

-- Once a minute, where pg_cron is available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'event-versions-due';
    perform cron.schedule('event-versions-due', '* * * * *', 'select events.run_event_version_schedules()');
  end if;
end $$;

notify pgrst, 'reload schema';

-- @down
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'event-versions-due';
  end if;
end $$;
drop trigger if exists events_versions on events.events;

-- agent_save as in 20261230110000.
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

drop function if exists events.event_version_list(uuid);
drop function if exists events.event_version_detail(uuid);
drop function if exists events.save_event_version(uuid, text, jsonb);
drop function if exists events.duplicate_event_version(uuid);
drop function if exists events.delete_event_version(uuid);
drop function if exists events.make_event_version_live(uuid, text);
drop function if exists events.schedule_event_version(uuid, text, timestamp, timestamp);
drop function if exists events.cancel_event_version_schedule(uuid, text);
drop function if exists events.event_file_in_use(uuid, text);
drop function if exists events.run_event_version_schedules();
drop function if exists events.run_event_version_schedule(events.event_version_schedules);
drop function if exists events.lock_version_event(uuid);
drop function if exists events.put_event_version(events.events, events.events, text, uuid, integer);
drop function if exists events.record_event_version();
drop function if exists events.add_event_version(uuid, uuid, text, text, jsonb, uuid, integer, timestamptz);
drop function if exists events.keep_sold(jsonb, jsonb);
drop function if exists events.merge_version(jsonb, jsonb, jsonb, boolean);
drop function if exists events.merge_json(jsonb, jsonb, jsonb, boolean);
drop function if exists events.json_has_ids(jsonb);
drop function if exists events.version_problem(events.events, events.events);
drop function if exists events.unset_deals(jsonb);
drop function if exists events.event_from_version(events.events, jsonb);
drop function if exists events.json_number(jsonb);
drop function if exists events.json_list(jsonb);
drop function if exists events.version_content(events.events);
drop function if exists events.version_left_out();
drop table if exists events.event_version_schedules;
drop table if exists events.event_versions;

notify pgrst, 'reload schema';

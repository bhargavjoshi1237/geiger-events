-- The public page of an event series, a preview link that shows everything the real page will, and a wall without unlisted events.

-- @up
-- A series whose organizer switched its public page on, with its coming public events. Null for every other series.
create or replace function events.public_series(p_series_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with s as (
    select x.* from events.event_series x
     where x.id = p_series_id and x.deleted_at is null and coalesce(x.settings->>'followPage', 'false') = 'true'
  ), coming as (
    select e.*, row_number() over (order by e.event_date nulls last, e.event_time nulls last, e.id) as place
      from events.events e join s on s.id = e.series_id and s.project_id = e.project_id
     where e.deleted_at is null and coalesce(e.visibility, 'Public') = 'Public' and events.event_page_lock(e.visibility, e.metadata) = ''
       and coalesce(e.status, 'Draft') not in ('Draft', 'Ended', 'Cancelled')
       -- Days are compared as text, so an end date that was typed wrong can't break the page.
       and (e.event_date is null or greatest(to_char(e.event_date, 'YYYY-MM-DD'), case when e.metadata->>'endDate' ~ '^\d{4}-\d{2}-\d{2}$' then e.metadata->>'endDate' else '' end)
         >= to_char(now() at time zone events.safe_zone(e.timezone), 'YYYY-MM-DD'))
     order by place limit 60
  )
  select jsonb_build_object(
    'id', s.id, 'project_id', s.project_id, 'name', s.name, 'description', coalesce(s.description, ''),
    'listed', coalesce(s.visibility, 'Public') = 'Public' and coalesce(s.status, 'Draft') <> 'Draft',
    'organizer', coalesce(
      (select nullif(btrim(o.display_name), '') from events.organiser_profile o where o.project_id = s.project_id and o.deleted_at is null limit 1),
      (select nullif(btrim(c.organizer), '') from coming c where btrim(coalesce(c.organizer, '')) <> '' order by c.place limit 1), ''),
    'cover_url', coalesce(nullif(btrim(s.settings->>'coverUrl'), ''), (select c.cover_url from coming c where btrim(coalesce(c.cover_url, '')) <> '' order by c.place limit 1), ''),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'status', c.status, 'type', c.type, 'event_date', c.event_date, 'event_time', c.event_time, 'timezone', c.timezone,
        'venue', c.venue, 'city', c.city, 'cover_url', c.cover_url,
        'metadata', jsonb_strip_nulls(jsonb_build_object('endDate', c.metadata->'endDate', 'endTime', c.metadata->'endTime', 'doorsOpen', c.metadata->'doorsOpen', 'timezoneSettings', c.metadata->'timezoneSettings'))
      ) order by c.place) from coming c), '[]'::jsonb))
  from s;
$$;
revoke all on function events.public_series(uuid) from public;
grant execute on function events.public_series(uuid) to anon, authenticated, service_role;

-- As in 20270101120000, with the speakers, places to stay, questions and translations the event's own page has.
create or replace function events.shared_event_page(p_token text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'event', events.event_view(case when s.version_id is null then e else events.event_from_version(e, v.content) end),
    'version', v.number,
    'published', coalesce(e.status, 'Draft') <> 'Draft' and events.event_page_lock(e.visibility, e.metadata) = '')
  from events.event_page_shares s
  join events.events e on e.id = s.event_id and e.deleted_at is null
  left join events.event_versions v on v.id = s.version_id
  where s.token = p_token and v.deleted_at is null;
$$;

-- As in 20261223150000, without unlisted events: listing one and then making it unlisted used to leave it on the wall.
create or replace function events.public_wall_events(p_project_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select coalesce(jsonb_agg(events.public_event_json(e) order by e.event_date), '[]'::jsonb)
  from events.events e
  where e.project_id = p_project_id
    and e.is_listable
    and e.deleted_at is null
    and coalesce(e.visibility, 'Public') = 'Public'
    and coalesce(e.status, 'Draft') <> 'Draft'
    and events.event_page_lock(e.visibility, e.metadata) = '';
$$;

notify pgrst, 'reload schema';

-- @down
create or replace function events.public_wall_events(p_project_id uuid)
returns jsonb
language sql stable security definer set search_path = events, public
as $$
  select coalesce(jsonb_agg(events.public_event_json(e) order by e.event_date), '[]'::jsonb)
  from events.events e
  where e.project_id = p_project_id
    and e.is_listable
    and e.deleted_at is null
    and coalesce(e.status, 'Draft') <> 'Draft'
    and events.event_page_lock(e.visibility, e.metadata) = '';
$$;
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
drop function if exists events.public_series(uuid);
notify pgrst, 'reload schema';

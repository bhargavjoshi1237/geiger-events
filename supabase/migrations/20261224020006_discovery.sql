-- Followers hear about new events, and organizers can choose to be found in a public directory.
-- @up

alter table events.organiser_profile
  add column if not exists email_followers boolean not null default true,
  add column if not exists listed boolean not null default false;
create index if not exists organiser_profile_listed_idx on events.organiser_profile (project_id) where listed and deleted_at is null;

-- A follow needs a real-looking address, and one network can't sign up hundreds of them.
create or replace function events.follow_organiser(p_project_id uuid, p_email text, p_name text default '')
returns boolean
language plpgsql security definer set search_path = events, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_from text := split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1);
begin
  if p_project_id is null or length(v_email) > 254 or v_email !~ '^[^\s@<>"'',;]+@[^\s@<>"'',;]+\.[^\s@<>"'',;]+$' then return false; end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id) then return false; end if;
  if not events.allow_public_hit('follow:' || p_project_id || ':' || coalesce(nullif(trim(v_from), ''), 'unknown'), 60, 600) then return false; end if;
  insert into events.organiser_followers (project_id, email, name, source)
  values (p_project_id, v_email, left(coalesce(trim(p_name), ''), 120), 'wall')
  on conflict (project_id, lower(email)) do nothing;
  return true;
end;
$$;

-- As in 20261224020004, and a project with followers also wants to hear about its published events.
create or replace function events.automation_wants(p_project uuid, p_type text, p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_project is not null and (
    exists (
      select 1 from events.workflows w
       where w.project_id = p_project and w.status = 'Active' and w.activated_at is not null and w.deleted_at is null
         and w.trigger = p_type and (w.scope <> 'event' or w.event_id = p_event))
    or (p_type in ('registration.submitted', 'ticket.purchased', 'rsvp.confirmed') and exists (
      select 1 from events.campaign_assets s
       where s.project_id = p_project and s.module = 'sequence' and s.active and s.activated_at is not null and s.deleted_at is null
         and coalesce(s.config ->> 'trigger', 'registration') = case when p_type = 'rsvp.confirmed' then 'rsvp' else 'registration' end
         and (coalesce(s.config ->> 'eventId', '') = '' or s.config ->> 'eventId' = p_event::text)))
    or (p_type = 'event.published' and exists (select 1 from events.organiser_followers f where f.project_id = p_project))
  );
$$;

-- The public directory: upcoming public events of organizers who asked to be listed.
create or replace function events.directory_events(p_search text default '', p_city text default '', p_from date default null, p_until date default null, p_limit integer default 24, p_offset integer default 0)
returns table (id uuid, name text, summary text, event_date date, event_time text, timezone text, type text, venue text, city text, cover_url text, organizer text, wall_slug text, total bigint)
language sql stable security definer set search_path = ''
as $$
  with q as (select '%' || replace(replace(replace(left(trim(coalesce(p_search, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' as term,
                    '%' || replace(replace(replace(left(trim(coalesce(p_city, '')), 80), '\', '\\'), '%', '\%'), '_', '\_') || '%' as place)
  select e.id, e.name, e.summary, e.event_date, e.event_time, e.timezone, e.type, e.venue, e.city, e.cover_url,
         coalesce(nullif(o.display_name, ''), nullif(w.name, ''), ''), w.slug, count(*) over ()
    from events.events e
    join events.organiser_profile o on o.project_id = e.project_id and o.listed and o.deleted_at is null
    left join lateral (select x.name, x.slug from events.event_wall x where x.project_id = e.project_id limit 1) w on true
   cross join q
   where e.deleted_at is null and e.visibility = 'Public' and coalesce(e.status, 'Draft') not in ('Draft', 'Ended', 'Cancelled')
     and events.event_page_lock(e.visibility, e.metadata) = ''
     and e.event_date >= coalesce(p_from, current_date) and (p_until is null or e.event_date <= p_until)
     and (q.term = '%%' or e.name ilike q.term or e.summary ilike q.term or o.display_name ilike q.term)
     and (q.place = '%%' or e.city ilike q.place or e.venue ilike q.place or e.address ilike q.place)
   order by e.event_date, e.event_time nulls last, e.id
   limit greatest(1, least(coalesce(p_limit, 24), 60)) offset greatest(0, coalesce(p_offset, 0));
$$;
revoke all on function events.directory_events(text, text, date, date, integer, integer) from public, anon, authenticated;
grant execute on function events.directory_events(text, text, date, date, integer, integer) to service_role;

-- @down
drop function if exists events.directory_events(text, text, date, date, integer, integer);
create or replace function events.automation_wants(p_project uuid, p_type text, p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_project is not null and (
    exists (
      select 1 from events.workflows w
       where w.project_id = p_project and w.status = 'Active' and w.activated_at is not null and w.deleted_at is null
         and w.trigger = p_type and (w.scope <> 'event' or w.event_id = p_event))
    or (p_type in ('registration.submitted', 'ticket.purchased', 'rsvp.confirmed') and exists (
      select 1 from events.campaign_assets s
       where s.project_id = p_project and s.module = 'sequence' and s.active and s.activated_at is not null and s.deleted_at is null
         and coalesce(s.config ->> 'trigger', 'registration') = case when p_type = 'rsvp.confirmed' then 'rsvp' else 'registration' end
         and (coalesce(s.config ->> 'eventId', '') = '' or s.config ->> 'eventId' = p_event::text)))
  );
$$;
create or replace function events.follow_organiser(p_project_id uuid, p_email text, p_name text default '')
returns boolean
language plpgsql security definer set search_path = events, public
as $$
begin
  if p_project_id is null or coalesce(trim(p_email), '') = '' then return false; end if;
  insert into events.organiser_followers (project_id, email, name, source)
  values (p_project_id, lower(trim(p_email)), coalesce(trim(p_name), ''), 'wall')
  on conflict (project_id, lower(email)) do nothing;
  return true;
end;
$$;
drop index if exists events.organiser_profile_listed_idx;
alter table events.organiser_profile drop column if exists listed, drop column if exists email_followers;

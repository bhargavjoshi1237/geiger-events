-- @up
-- Privacy requests also cover the conference tools: places in sessions and rooms, certificates, personal pages, reviewers, speakers, authors, partners, their files and sponsorship payments.
-- Needs 20270101211500 and the agenda, conference, live room, review and sponsorship files before this one.

-- 1. Files to remove from storage ---------------------------------------------------------------
-- The database can't reach storage, so a job deletes these and then clears the row. A path ending in a slash means everything in that folder.
create table if not exists events.file_deletions (
  id bigint generated always as identity primary key,
  bucket text not null,
  path text not null,
  queued_at timestamptz not null default now(),
  unique (bucket, path)
);
alter table events.file_deletions enable row level security;
revoke all on events.file_deletions from public, anon, authenticated;
grant all on events.file_deletions to service_role;

create or replace function events.conference_file_deleted()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into events.file_deletions (bucket, path) values ('conference-files', old.path) on conflict (bucket, path) do nothing;
  return null;
end;
$$;
drop trigger if exists conference_files_deleted on events.conference_files;
create trigger conference_files_deleted after delete on events.conference_files for each row execute function events.conference_file_deleted();

-- 2. A place that disappears goes to the next person in line ------------------------------------------
create or replace function events.session_place_deleted()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform events.fill_session(old.session_id);
  return null;
end;
$$;
drop trigger if exists session_places_deleted on events.session_places;
create trigger session_places_deleted after delete on events.session_places for each row when (old.status = 'going') execute function events.session_place_deleted();

-- 3. An erased speaker or author also leaves the programme -------------------------------------------
-- A session, recording or green room without one name. Other people in the same line stay.
create or replace function events.programme_without(p_config jsonb, p_name text)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_out jsonb := p_config;
  v_name text := btrim(coalesce(p_name, ''));
  v_key text;
  v_text text;
begin
  if v_name = '' then return p_config; end if;
  foreach v_key in array array['speaker', 'presenter'] loop
    if jsonb_typeof(v_out->v_key) is distinct from 'string' then continue; end if;
    v_text := regexp_replace(v_out->>v_key, '(?<![[:alnum:]])' || regexp_replace(v_name, '([.^$*+?()\[\]{}\\|-])', '\\\1', 'g') || '(?![[:alnum:]])', '', 'gi');
    if v_text = v_out->>v_key then continue; end if;
    v_text := regexp_replace(v_text, '\s*([,;&/]\s*){2,}', ', ', 'g');
    v_text := btrim(regexp_replace(v_text, '^\s*and\M|\mand\s*$', '', 'gi'), ' ,;&/');
    v_out := jsonb_set(v_out, array[v_key], to_jsonb(v_text));
  end loop;
  if jsonb_typeof(v_out->'speakers') = 'array' then
    v_out := jsonb_set(v_out, '{speakers}', (select coalesce(jsonb_agg(s.value order by s.ordinality), '[]'::jsonb) from jsonb_array_elements(v_out->'speakers') with ordinality s
      where lower(btrim(coalesce(s.value->>'name', s.value #>> '{}'))) is distinct from lower(v_name)));
  end if;
  return v_out;
end;
$$;

create or replace function events.conference_person_erased()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := case when old.module = 'paper' then old.config->>'authorName' else old.name end;
begin
  -- Their pictures, including the ones they replaced.
  insert into events.file_deletions (bucket, path) values ('products', 'conference/' || old.id || '/') on conflict (bucket, path) do nothing;
  update events.conference_records t set config = events.programme_without(t.config, v_name)
   where t.project_id = old.project_id and t.module not in ('speaker', 'paper')
     and (t.config->'speakerIds' ? old.id::text or t.config->>'speakerId' = old.id::text or t.config->>'paperId' = old.id::text)
     and events.programme_without(t.config, v_name) is distinct from t.config;
  return null;
end;
$$;
drop trigger if exists conference_person_erased on events.conference_records;
create trigger conference_person_erased after update of config on events.conference_records
  for each row when (old.module in ('speaker', 'paper') and new.config ? 'erasedAt' and not (old.config ? 'erasedAt')) execute function events.conference_person_erased();

-- 4. An agenda made for named people forgets the address; otherwise its next run would put them back on the schedule and email them ---
-- Not a row in person_sources(), because a download of that row would show everyone else's address too.
create or replace function events.audience_without(p_audience jsonb, p_email text)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_audience) is distinct from 'object' then p_audience else (
    select coalesce(jsonb_object_agg(k.key, case when jsonb_typeof(k.value) <> 'array' then k.value else (
        select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb) from jsonb_array_elements(k.value) with ordinality e where lower(btrim(e.value #>> '{}')) is distinct from p_email) end), '{}'::jsonb)
      from jsonb_each(p_audience) k) end;
$$;

create or replace function events.data_request_erased()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_email text := lower(btrim(old.email));
begin
  update events.conference_records t set config = t.config || jsonb_build_object('audience', events.audience_without(t.config->'audience', v_email))
   where t.project_id = old.project_id and t.module = 'agenda_assignment' and events.audience_without(t.config->'audience', v_email) is distinct from t.config->'audience';
  return null;
end;
$$;
drop trigger if exists data_requests_erased on events.data_requests;
create trigger data_requests_erased after update on events.data_requests
  for each row when (coalesce(new.metadata ? 'erasedAt', false) and not coalesce(old.metadata ? 'erasedAt', false)) execute function events.data_request_erased();

-- 5. Where a person's data lives ---------------------------------------------------------------------
-- The conference records of the person behind an address.
create or replace function events.person_records(p_project uuid, p_email text)
returns setof events.conference_records
language sql stable set search_path = ''
as $$
  select c.* from events.conference_records c
   where c.project_id = p_project and c.module in ('speaker', 'paper', 'sponsor', 'exhibitor', 'portal_invite')
     and p_email in (lower(btrim(c.config->>'email')), lower(btrim(c.config->>'contactEmail')));
$$;

-- The list from 20270101211500 stays as it is, under another name, and the conference tools are added to it.
do $do$
begin
  if to_regprocedure('events.person_sources_base()') is null then
    alter function events.person_sources() rename to person_sources_base;
  end if;
end;
$do$;

-- The rows run in this order: files and links are found through the speaker, author or partner record, so those records come after them.
create or replace function events.person_sources()
returns table (section text, tbl text, cond text, erase text)
language sql immutable set search_path = ''
as $$
  select b.section, b.tbl, b.cond, b.erase from events.person_sources_base() b
  union all
  values
    ('Places in sessions', 'session_places', $q$t.project_id = $1 and t.email = $2$q$, 'delete'),
    ('Places in webinars and rooms', 'room_places', $q$t.project_id = $1 and t.email = $2$q$, 'delete'),
    ('Certificates', 'event_certificates', $q$t.project_id = $1 and t.email = $2$q$, 'delete'),
    ('Reviews they wrote', 'paper_reviews', $q$t.reviewer_id in (select w.id from events.paper_reviewers w where w.project_id = $1 and w.email = $2)$q$, 'delete'),
    ('Files they uploaded', 'conference_files', $q$t.uploaded_by = 'guest' and t.record_id in (select c.id from events.person_records($1, $2) c)$q$, 'delete'),
    ('Files your team added for them', 'conference_files', $q$t.uploaded_by = 'team' and t.record_id in (select c.id from events.person_records($1, $2) c where c.module in ('speaker', 'paper'))$q$, 'keep'),
    -- A partner account is kept, and its page with it. The row stays so that its number keeps counting up and an old link can never work again.
    ('Links to their own page', 'conference_links', $q$t.project_id = $1 and t.kind <> 'affiliate' and (lower(btrim(t.email)) = $2 or t.subject_id in (select c.id from events.person_records($1, $2) c)
        or t.subject_id in (select w.id from events.paper_reviewers w where w.project_id = $1 and w.email = $2))$q$,
      $q$email = '', version = t.version + 1, revoked_at = coalesce(t.revoked_at, now())$q$),
    ('Reviewer access', 'paper_reviewers', $q$t.project_id = $1 and t.email = $2$q$, 'delete'),
    -- "Declined" takes them off the event page and the agenda. The keys a personal page saved stay listed, because keep_portal_fields() compares them.
    ('Speaker profile', 'conference_records', $q$t.id in (select c.id from events.person_records($1, $2) c where c.module = 'speaker')$q$,
      $q$name = 'Erased speaker', status = 'Declined', cover_url = null, metadata = r(t.metadata, true), config = jsonb_build_object('erasedAt', now())
        || (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(t.config) k where k.key in ('eventId', 'portalKeys', 'portalRev'))$q$),
    ('Talk proposals', 'conference_records', $q$t.id in (select c.id from events.person_records($1, $2) c where c.module = 'paper')$q$,
      $q$name = 'Erased proposal', status = case when coalesce(t.config->>'decision', '') = '' then 'Withdrawn' else t.status end, cover_url = null, metadata = r(t.metadata, true), config = jsonb_build_object('erasedAt', now())
        || (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from jsonb_each(t.config) k where k.key in ('eventId', 'track', 'format', 'submittedAt', 'decision', 'decidedAt', 'speakerId', 'sessionId', 'portalKeys', 'portalRev'))$q$),
    ('Speaker invitations', 'conference_records', $q$t.id in (select c.id from events.person_records($1, $2) c where c.module = 'portal_invite')$q$, 'delete'),
    -- The company stays; the person who spoke for it goes.
    ('Sponsor and exhibitor contacts', 'conference_records', $q$t.id in (select c.id from events.person_records($1, $2) c where c.module in ('sponsor', 'exhibitor'))$q$,
      $q$name = case when lower(btrim(t.name)) = $2 then 'Erased contact' else t.name end, metadata = r(t.metadata),
        config = events.redact_json(t.config - array['contactName', 'contactEmail', 'contactPhone', 'email'], $2, array_append($6, nullif(lower(btrim(t.config->>'contactName')), '')))$q$),
    -- What was paid, by which company and for what stays, for the accounts.
    ('Sponsorship payments', 'sponsorship_orders', $q$t.project_id = $1 and t.email = $2$q$, $q$contact_name = '', email = ''$q$);
$$;

revoke all on function events.conference_file_deleted(), events.session_place_deleted(), events.programme_without(jsonb, text), events.conference_person_erased(), events.audience_without(jsonb, text),
  events.data_request_erased(), events.person_records(uuid, text), events.person_sources(), events.person_sources_base() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- @down
do $do$
begin
  if to_regprocedure('events.person_sources_base()') is not null then
    drop function if exists events.person_sources();
    alter function events.person_sources_base() rename to person_sources;
  end if;
end;
$do$;
drop function if exists events.person_records(uuid, text);
drop trigger if exists data_requests_erased on events.data_requests;
drop function if exists events.data_request_erased();
drop function if exists events.audience_without(jsonb, text);
drop trigger if exists conference_person_erased on events.conference_records;
drop function if exists events.conference_person_erased();
drop function if exists events.programme_without(jsonb, text);
drop trigger if exists session_places_deleted on events.session_places;
drop function if exists events.session_place_deleted();
drop trigger if exists conference_files_deleted on events.conference_files;
drop function if exists events.conference_file_deleted();
drop table if exists events.file_deletions;
notify pgrst, 'reload schema';

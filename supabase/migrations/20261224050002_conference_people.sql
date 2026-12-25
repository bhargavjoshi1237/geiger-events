-- @up
-- Personal pages for speakers, sponsors, exhibitors, authors and affiliates: their links, their files, the leads they collect and who visits their stand.

-- 1. Personal links --------------------------------------------------------------------------
-- The link itself is signed by the server and never stored. Raising the version or setting revoked_at stops every link sent before.
create table if not exists events.conference_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid references events.events(id) on delete set null,
  kind text not null check (kind in ('speaker', 'partner', 'paper', 'affiliate')),
  subject_id uuid not null,
  version integer not null default 1,
  email text not null default '',
  expires_at timestamptz,
  revoked_at timestamptz,
  sent_at timestamptz,
  opened_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, subject_id)
);
create index if not exists conference_links_project_idx on events.conference_links (project_id, kind);
drop trigger if exists conference_links_touch on events.conference_links;
create trigger conference_links_touch before update on events.conference_links for each row execute function events.touch_updated_at();
alter table events.conference_links enable row level security;
drop policy if exists conference_links_member_read on events.conference_links;
create policy conference_links_member_read on events.conference_links for select to authenticated using (events.can_access_project(project_id));
revoke all on events.conference_links from public, anon, authenticated;
grant select on events.conference_links to authenticated;
grant all on events.conference_links to service_role;

-- 2. Files ---------------------------------------------------------------------------------------
create table if not exists events.conference_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  record_id uuid not null references events.conference_records(id) on delete cascade,
  purpose text not null default 'slides' check (purpose in ('slides', 'document', 'other')),
  name text not null check (name <> '' and length(name) <= 200),
  path text not null unique,
  mime text not null default '',
  size bigint not null default 0,
  uploaded_by text not null default 'guest' check (uploaded_by in ('guest', 'team')),
  -- Set once the file has arrived in storage; anything older than a day without it is cleared away.
  ready_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists conference_files_record_idx on events.conference_files (record_id);
create index if not exists conference_files_waiting_idx on events.conference_files (created_at) where ready_at is null;
alter table events.conference_files enable row level security;
drop policy if exists conference_files_member_read on events.conference_files;
create policy conference_files_member_read on events.conference_files for select to authenticated using (events.can_access_project(project_id));
revoke all on events.conference_files from public, anon, authenticated;
grant select on events.conference_files to authenticated;
grant all on events.conference_files to service_role;

-- Private: only the server signs uploads and downloads.
insert into storage.buckets (id, name, public, file_size_limit) values ('conference-files', 'conference-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- 3. What a person saved on their own page survives a save from a dashboard that was already open ------------
create or replace function events.keep_portal_fields()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and jsonb_typeof(old.config->'portalKeys') = 'array'
     and new.config->>'portalRev' is distinct from old.config->>'portalRev' then
    new.config := new.config
      || coalesce((select jsonb_object_agg(k.key, k.value) from jsonb_each(old.config) k where old.config->'portalKeys' ? k.key), '{}'::jsonb)
      || jsonb_build_object('portalKeys', old.config->'portalKeys', 'portalRev', old.config->'portalRev');
    if old.config->'portalKeys' ? '@cover' then new.cover_url := old.cover_url; end if;
    if old.config->'portalKeys' ? '@status' then new.status := old.status; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists conference_keep_portal_fields on events.conference_records;
create trigger conference_keep_portal_fields before update of config on events.conference_records
  for each row when (old.module in ('speaker', 'sponsor', 'exhibitor', 'paper')) execute function events.keep_portal_fields();

-- 4. Leads -----------------------------------------------------------------------------------------------------
alter table events.checkin_leads add column if not exists partner_id uuid references events.conference_records(id) on delete set null;
alter table events.checkin_leads add column if not exists person_key text;
create unique index if not exists checkin_leads_person_once on events.checkin_leads (partner_id, event_id, person_key) where partner_id is not null and person_key is not null and deleted_at is null;

create or replace function events.save_lead(p_partner uuid, p_event uuid, p_name text, p_contact jsonb, p_source text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_partner events.conference_records;
  v_key text := lower(btrim(coalesce(p_contact->>'email', '')));
  v_id uuid;
  v_new boolean;
begin
  select * into v_partner from events.conference_records where id = p_partner and deleted_at is null and module in ('sponsor', 'exhibitor', 'sponsor_room');
  if not found then return jsonb_build_object('error', 'partner'); end if;
  if v_key = '' then v_key := 'name:' || lower(btrim(p_name)); end if;
  insert into events.checkin_leads as l (event_id, project_id, exhibitor, attendee_name, contact, partner_id, person_key, metadata)
  values (p_event, v_partner.project_id, v_partner.name, left(btrim(coalesce(p_name, '')), 200), p_contact, p_partner, v_key, jsonb_build_object('source', p_source))
  on conflict (partner_id, event_id, person_key) where partner_id is not null and person_key is not null and deleted_at is null
  do update set contact = l.contact || jsonb_strip_nulls(excluded.contact)
  returning l.id, (xmax = 0) into v_id, v_new;
  return jsonb_build_object('id', v_id, 'new', v_new);
end;
$$;

-- Turns a scanned badge or ticket into a lead: name, email, company and job title, never more. The full id comes from the code, eight characters from typing it.
create or replace function events.capture_lead(p_partner uuid, p_event uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := lower(regexp_replace(coalesce(p_code, ''), '[^0-9A-Fa-f]', '', 'g'));
  v_name text;
  v_email text;
  v_answers jsonb;
  v_contact jsonb;
begin
  if length(v_code) not in (8, 32) then return jsonb_build_object('error', 'code'); end if;
  select r.name, r.email, r.answers into v_name, v_email, v_answers from events.registrations r
   where r.event_id = p_event and r.deleted_at is null and r.status in ('Confirmed', 'Checked-in') and left(replace(r.id::text, '-', ''), length(v_code)) = v_code limit 1;
  if not found then
    select o.buyer_name, o.buyer_email, '{}'::jsonb into v_name, v_email, v_answers from events.event_orders o
     where o.event_id = p_event and left(replace(o.id::text, '-', ''), length(v_code)) = v_code
       and coalesce(o.status, 'confirmed') <> 'pending' and not events.order_closed(o.status, o.cancelled_at, o.total, o.refunded_total) limit 1;
  end if;
  if not found then return jsonb_build_object('error', 'nobody'); end if;
  v_contact := jsonb_strip_nulls(jsonb_build_object('email', nullif(lower(btrim(coalesce(v_email, ''))), ''),
    'company', (select left(a.value, 200) from jsonb_each_text(case when jsonb_typeof(v_answers) = 'object' then v_answers else '{}'::jsonb end) a where a.key ~* '(company|organi[sz]ation|employer)' limit 1),
    'title', (select left(a.value, 200) from jsonb_each_text(case when jsonb_typeof(v_answers) = 'object' then v_answers else '{}'::jsonb end) a where a.key ~* '(job|position|title)' limit 1)));
  return events.save_lead(p_partner, p_event, v_name, v_contact, 'scan') || jsonb_build_object('name', v_name) || v_contact;
end;
$$;

-- 5. Visits to a stand on the expo page: one per visitor per day ----------------------------------------------------
create table if not exists events.partner_visits (
  record_id uuid not null references events.conference_records(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  day date not null default current_date,
  visitor text not null,
  primary key (record_id, day, visitor)
);
create index if not exists partner_visits_project_idx on events.partner_visits (project_id, record_id);
alter table events.partner_visits enable row level security;
revoke all on events.partner_visits from public, anon, authenticated;
grant all on events.partner_visits to service_role;

create or replace function events.partner_figures(p_project uuid, p_records uuid[] default null)
returns table (record_id uuid, visits bigint, leads bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(p_project)) then return; end if;
  return query
    select r.id, (select count(*) from events.partner_visits v where v.record_id = r.id), (select count(*) from events.checkin_leads l where l.partner_id = r.id and l.deleted_at is null)
      from events.conference_records r
     where r.project_id = p_project and r.deleted_at is null and r.module in ('sponsor', 'exhibitor', 'sponsor_room') and (p_records is null or r.id = any (p_records));
end;
$$;

revoke all on function events.keep_portal_fields(), events.save_lead(uuid, uuid, text, jsonb, text), events.capture_lead(uuid, uuid, text), events.partner_figures(uuid, uuid[]) from public, anon, authenticated;
grant execute on function events.save_lead(uuid, uuid, text, jsonb, text), events.capture_lead(uuid, uuid, text), events.partner_figures(uuid, uuid[]) to service_role;
grant execute on function events.partner_figures(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.partner_figures(uuid, uuid[]);
drop table if exists events.partner_visits;
drop function if exists events.capture_lead(uuid, uuid, text);
drop function if exists events.save_lead(uuid, uuid, text, jsonb, text);
drop index if exists events.checkin_leads_person_once;
alter table events.checkin_leads drop column if exists person_key;
alter table events.checkin_leads drop column if exists partner_id;
drop trigger if exists conference_keep_portal_fields on events.conference_records;
drop function if exists events.keep_portal_fields();
drop table if exists events.conference_files;
drop table if exists events.conference_links;
notify pgrst, 'reload schema';

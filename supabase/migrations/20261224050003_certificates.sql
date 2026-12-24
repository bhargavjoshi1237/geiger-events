-- @up
-- Certificates for people who were checked in to an event or its sessions. The public check page already exists; it now finds these too.
create table if not exists events.event_certificates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid not null references events.events(id) on delete cascade,
  template_id uuid not null references events.conference_records(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  holder text not null default '' check (length(holder) <= 200),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
  -- What it said on the day it was issued, so later edits to the template don't change it.
  title text not null default '',
  body text not null default '',
  hours numeric(8, 2) not null default 0,
  accrediting_body text not null default '',
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  mail_wanted boolean not null default true,
  mail_lease timestamptz,
  mailed_at timestamptz,
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason is null or length(revoked_reason) <= 500)
);
create unique index if not exists event_certificates_once on events.event_certificates (template_id, event_id, email) where revoked_at is null;
create index if not exists event_certificates_project_idx on events.event_certificates (project_id, template_id, issued_at desc);
create index if not exists event_certificates_mail_idx on events.event_certificates (issued_at) where mail_wanted and mailed_at is null and revoked_at is null;
alter table events.event_certificates enable row level security;
drop policy if exists event_certificates_member_read on events.event_certificates;
create policy event_certificates_member_read on events.event_certificates for select to authenticated using (events.can_access_project(project_id));
revoke all on events.event_certificates from public, anon, authenticated;
grant select on events.event_certificates to authenticated;
grant all on events.event_certificates to service_role;

-- Everyone checked in at an event, once per address, with the sessions they were scanned into.
create or replace function events.event_attendance_people(p_event uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with seen as (
    select lower(btrim(coalesce(nullif(r.email, ''), o.buyer_email, ''))) as email,
           coalesce(nullif(btrim(r.name), ''), nullif(btrim(o.buyer_name), ''), nullif(btrim(a.attendee_name), ''), '') as name,
           nullif(btrim(coalesce(a.session_id, '')), '') as session_id, a.checked_in_at
      from events.checkin_attendance a
      left join events.registrations r on r.id = a.registration_id
      left join events.event_orders o on o.id = a.order_id
     where a.event_id = p_event and a.deleted_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', p.email, 'name', p.name, 'sessions', p.sessions) order by p.name, p.email), '[]'::jsonb)
    from (select s.email, (array_agg(s.name order by s.checked_in_at desc))[1] as name,
                 coalesce(jsonb_agg(distinct s.session_id) filter (where s.session_id is not null), '[]'::jsonb) as sessions
            from seen s where s.email like '%_@_%' group by s.email) p;
$$;

create or replace function events.workspace_certificate_public(p_event uuid, p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select x.found from (
    select jsonb_build_object(
      'code', c.code, 'title', c.title, 'holder', c.holder, 'data', c.data, 'issuedAt', c.issued_at,
      'revokedAt', c.revoked_at, 'revokedReason', c.revoked_reason, 'eventId', c.event_id, 'eventName', coalesce(e.name, '')) as found
    from events.workspace_certificates c
    left join events.events e on e.id = c.event_id
    where c.event_id = p_event and c.code = upper(p_code)
    union all
    select jsonb_build_object(
      'code', c.code, 'title', c.title, 'holder', c.holder,
      'data', (case when c.hours > 0 then jsonb_build_array(jsonb_build_object('label', 'Credit hours', 'value', trim_scale(c.hours)::text)) else '[]'::jsonb end)
           || (case when c.accrediting_body <> '' then jsonb_build_array(jsonb_build_object('label', 'Accredited by', 'value', c.accrediting_body)) else '[]'::jsonb end),
      'issuedAt', c.issued_at, 'revokedAt', c.revoked_at, 'revokedReason', c.revoked_reason, 'eventId', c.event_id, 'eventName', coalesce(e.name, ''), 'pdf', true)
    from events.event_certificates c
    left join events.events e on e.id = c.event_id
    where c.event_id = p_event and c.code = upper(p_code)
  ) x limit 1
$$;

revoke all on function events.event_attendance_people(uuid) from public, anon, authenticated;
grant execute on function events.event_attendance_people(uuid) to service_role;

notify pgrst, 'reload schema';

-- @down
create or replace function events.workspace_certificate_public(p_event uuid, p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'code', c.code, 'title', c.title, 'holder', c.holder, 'data', c.data, 'issuedAt', c.issued_at,
    'revokedAt', c.revoked_at, 'revokedReason', c.revoked_reason, 'eventId', c.event_id, 'eventName', coalesce(e.name, ''))
  from events.workspace_certificates c
  left join events.events e on e.id = c.event_id
  where c.event_id = p_event and c.code = upper(p_code)
  limit 1
$$;
drop function if exists events.event_attendance_people(uuid);
drop table if exists events.event_certificates;
notify pgrst, 'reload schema';

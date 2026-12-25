-- @up
-- A project's own outside accounts (Twilio, Meta Ads, Google Ads).
-- * connections: what the screens show, readable by the project's team, written by the server only.
-- * connection_secrets: the credentials, encrypted by the app (lib/connections/secrets.js). No browser role can read them.

create table if not exists events.connections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('twilio', 'meta_ads', 'google_ads')),
  status text not null default 'connected' check (status in ('connected', 'error')),
  info jsonb not null default '{}'::jsonb,
  last_error text,
  checked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists events_connections_kind_idx on events.connections (project_id, kind);
alter table events.connections enable row level security;
drop policy if exists connections_member_read on events.connections;
create policy connections_member_read on events.connections for select to authenticated using (events.can_access_project(project_id));
revoke all on events.connections from public, anon, authenticated;
grant select on events.connections to authenticated;
grant all on events.connections to service_role;

create table if not exists events.connection_secrets (
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('twilio', 'meta_ads', 'google_ads')),
  ciphertext text not null,
  updated_at timestamptz not null default now(),
  primary key (project_id, kind)
);
alter table events.connection_secrets enable row level security;
revoke all on events.connection_secrets from public, anon, authenticated;
grant all on events.connection_secrets to service_role;

notify pgrst, 'reload schema';

-- @down
drop table if exists events.connection_secrets;
drop table if exists events.connections;
notify pgrst, 'reload schema';

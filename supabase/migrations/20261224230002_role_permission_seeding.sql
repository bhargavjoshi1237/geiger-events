-- Role permission seeding
--
-- public.roles is shared by every Geiger app and each app only seeds the roles whose keys are missing, so whichever app
-- opens a project first decides what Admin, Manager, Member and Viewer may do. Opened by another app first, a project's
-- roles hold no events.* key, and every teammate who isn't the owner sees an empty app. A project whose owner already had
-- a role never got the other roles at all, so its new teammates stayed without one.
-- * events.rbac_seed_roles(project) creates the missing system roles and adds the Events defaults to the ones that hold no
--   Events permission. The app calls it before a role is first needed. A plain member may trigger it, because browser
--   code can't write public.roles for them and the contents are fixed here, not supplied by the caller.
-- * A role gets the defaults once: metadata.events_seeded records it ('added', or 'kept' for a role that already had
--   Events permissions), so Events permissions an admin removes later stay removed.
-- * The last statement does the same for every existing project. Other products' permissions are never changed.
--
-- Owns (new): events.rbac_system_roles(), events.rbac_add_role_permissions(uuid), events.rbac_seed_roles(uuid).
-- events.rbac_system_roles() mirrors systemRoles in geiger-rbac.config.js; lib/rbac/system_roles.test.js fails when they differ.
-- Depends on: public.roles, events.can_access_project().

-- @up

create schema if not exists events;

-- The Events role catalog, generated from geiger-rbac.config.js.
create or replace function events.rbac_system_roles()
returns table (key text, name text, description text, color text, sort integer, permissions text[])
language sql
immutable
set search_path = ''
as $$
  values
    ('owner', 'Owner', 'Full access to everything, including billing.', 'violet', 0, array[
      '*'
    ]),
    ('admin', 'Admin', 'Manage the workspace, team and roles — no billing control.', 'blue', 1, array[
      'events.overview.view', 'events.events.view', 'events.packages.view', 'events.venues.view',
      'events.event_design.view', 'events.sourcing.view', 'events.registrations.view', 'events.guests.view',
      'events.tickets.view', 'events.orders.view', 'events.inventory.view', 'events.memberships.view',
      'events.check_in.view', 'events.analytics.view', 'events.campaigns.view', 'events.advertising.view',
      'events.workflows.view', 'events.discovery.view', 'events.community.view', 'events.program.view',
      'events.speakers.view', 'events.sponsors_expo.view', 'events.broadcast_on_demand.view', 'events.settings.view',
      'events.affiliates.view', 'events.workspace.view', 'events.event.edit', 'events.event.publish',
      'events.event.delete', 'events.page.customcode', 'events.order.refund', 'events.team.invite',
      'events.team.assign', 'events.role.manage', 'events.settings.manage', 'events.workspace.configure',
      'events.workspace.record_create', 'events.workspace.record_update', 'events.workspace.record_delete'
    ]),
    ('manager', 'Manager', 'Run events and invite teammates; can''t edit roles or billing.', 'emerald', 2, array[
      'events.overview.view', 'events.events.view', 'events.packages.view', 'events.venues.view',
      'events.event_design.view', 'events.sourcing.view', 'events.registrations.view', 'events.guests.view',
      'events.tickets.view', 'events.orders.view', 'events.inventory.view', 'events.memberships.view',
      'events.check_in.view', 'events.analytics.view', 'events.campaigns.view', 'events.advertising.view',
      'events.workflows.view', 'events.discovery.view', 'events.community.view', 'events.program.view',
      'events.speakers.view', 'events.sponsors_expo.view', 'events.broadcast_on_demand.view', 'events.settings.view',
      'events.affiliates.view', 'events.workspace.view', 'events.event.edit', 'events.event.publish',
      'events.order.refund', 'events.team.invite', 'events.team.assign', 'events.workspace.configure',
      'events.workspace.record_create', 'events.workspace.record_update', 'events.workspace.record_delete'
    ]),
    ('member', 'Member', 'Day-to-day operational access to the workspace.', 'amber', 3, array[
      'events.overview.view', 'events.events.view', 'events.registrations.view', 'events.guests.view',
      'events.check_in.view', 'events.analytics.view', 'events.community.view', 'events.workflows.view',
      'events.event.edit'
    ]),
    ('viewer', 'Viewer', 'Read-only access to the overview and reports.', 'slate', 4, array[
      'events.overview.view', 'events.analytics.view'
    ]);
$$;
revoke all on function events.rbac_system_roles() from public, anon, authenticated;
grant execute on function events.rbac_system_roles() to service_role;

-- Adds the Events defaults to a project's system roles that never had them; returns how many roles it marked.
create or replace function events.rbac_add_role_permissions(p_project_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.roles r
     set permissions = case when x.has_events then r.permissions else r.permissions || d.permissions end,
         metadata = coalesce(r.metadata, '{}'::jsonb)
           || jsonb_build_object('events_seeded', case when x.has_events then 'kept' else 'added' end)
    from events.rbac_system_roles() d,
         lateral (
           select exists (
             select 1 from public.roles o, unnest(o.permissions) p
              where o.project_id = p_project_id and o.key = d.key and o.deleted_at is null
                and (p = '*' or p like 'events.%')
           ) as has_events
         ) x
   where r.project_id = p_project_id
     and r.key = d.key
     and r.key <> 'owner'
     and r.is_system
     and r.deleted_at is null
     and not (coalesce(r.metadata, '{}'::jsonb) ? 'events_seeded');
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function events.rbac_add_role_permissions(uuid) from public, anon, authenticated;
grant execute on function events.rbac_add_role_permissions(uuid) to service_role;

-- Safe for any project member to call: nothing about the result is caller-controlled.
create or replace function events.rbac_seed_roles(p_project_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_project_id is null or auth.uid() is null or events.can_access_project(p_project_id) is not true then
    return false;
  end if;

  insert into public.roles (project_id, key, name, description, color, permissions, is_system, sort, created_by, metadata)
  select p_project_id, d.key, d.name, d.description, d.color, d.permissions, true, d.sort, auth.uid(),
         jsonb_build_object('key', d.key)
           || case when d.key = 'owner' then '{}'::jsonb else jsonb_build_object('events_seeded', 'added') end
    from events.rbac_system_roles() d
  on conflict (project_id, key) where key is not null and deleted_at is null do nothing;

  perform events.rbac_add_role_permissions(p_project_id);
  return true;
end;
$$;
revoke all on function events.rbac_seed_roles(uuid) from public, anon;
grant execute on function events.rbac_seed_roles(uuid) to authenticated, service_role;

-- Existing projects.
select events.rbac_add_role_permissions(p.project_id)
  from (select distinct r.project_id from public.roles r where r.project_id is not null and r.deleted_at is null) p;

-- @down

drop function if exists events.rbac_seed_roles(uuid);
drop function if exists events.rbac_add_role_permissions(uuid);
drop function if exists events.rbac_system_roles();

-- Takes back only what this file added; every other product's keys stay.
update public.roles r
   set permissions = case when r.metadata ->> 'events_seeded' = 'added'
         then array(select p from unnest(r.permissions) with ordinality u(p, n) where p not like 'events.%' order by n)
         else r.permissions end,
       metadata = r.metadata - 'events_seeded'
 where r.metadata ? 'events_seeded';

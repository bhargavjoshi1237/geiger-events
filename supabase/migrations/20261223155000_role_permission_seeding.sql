-- Role permission seeding
--
-- A new project could open with an empty Events sidebar, for its owner included. Two causes, both fixed here:
-- * The browser created the project's roles, which only an organization owner or admin may do, and "owner" was read from
--   public.organization_users alone. An owner without a row there, or a teammate who opened the project first, got no
--   roles and so no access. The database now creates them when a person first joins (events.rbac_ensure_membership),
--   and public.organizations counts as proof of ownership.
-- * public.roles is shared by every Geiger app and each app only added the roles that were missing, so when another app
--   opened a project first its Admin, Manager, Member and Viewer held no Events section. They now get the Events defaults
--   once; metadata.events_seeded records it ('added', or 'kept' for a role that already had them), so permissions an
--   admin removes later stay removed. Other products' permissions are never changed.
--
-- Numbered before 20261223160000 so `db:push --to 20261223155000` can apply it on its own.
-- Owns (new): events.rbac_system_roles(), events.rbac_add_role_permissions(uuid), events.rbac_seed_roles(uuid).
-- Becomes the owner of: events.rbac_role_for_member(uuid, uuid) (20260809135817_rbac_org_role_mapping),
--   events.rbac_ensure_membership(uuid, uuid) and events.ops_can_administer_roles(uuid) (20261002091000).
-- events.rbac_system_roles() mirrors systemRoles in geiger-rbac.config.js; scripts/verify-role-seeding-db.mjs fails when they differ.
-- Depends on: public.can_administer_project_roles(uuid) (geiger-dash 20261024195500_harden_org_and_roles_rls).

-- @up

-- The Events role catalog, generated from geiger-rbac.config.js.
create or replace function events.rbac_system_roles()
returns table (key text, name text, description text, color text, sort integer, permissions text[])
language sql immutable set search_path = '' as $$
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
      'events.speakers.view', 'events.sponsors_expo.view', 'events.broadcast_on_demand.view',
      'events.settings.view', 'events.affiliates.view', 'events.workspace.view', 'events.event.edit',
      'events.event.publish', 'events.event.delete', 'events.page.customcode', 'events.order.refund',
      'events.team.invite', 'events.team.assign', 'events.role.manage', 'events.settings.manage',
      'events.workspace.configure', 'events.workspace.record_create', 'events.workspace.record_update',
      'events.workspace.record_delete'
    ]),
    ('manager', 'Manager', 'Run events and invite teammates; can''t edit roles or billing.', 'emerald', 2, array[
      'events.overview.view', 'events.events.view', 'events.packages.view', 'events.venues.view',
      'events.event_design.view', 'events.sourcing.view', 'events.registrations.view', 'events.guests.view',
      'events.tickets.view', 'events.orders.view', 'events.inventory.view', 'events.memberships.view',
      'events.check_in.view', 'events.analytics.view', 'events.campaigns.view', 'events.advertising.view',
      'events.workflows.view', 'events.discovery.view', 'events.community.view', 'events.program.view',
      'events.speakers.view', 'events.sponsors_expo.view', 'events.broadcast_on_demand.view',
      'events.settings.view', 'events.affiliates.view', 'events.workspace.view', 'events.event.edit',
      'events.event.publish', 'events.order.refund', 'events.team.invite', 'events.team.assign',
      'events.workspace.configure', 'events.workspace.record_create', 'events.workspace.record_update',
      'events.workspace.record_delete'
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
-- 20260930163920 gave every Admin and Manager the workspace keys, so those alone don't count as having the defaults.
create or replace function events.rbac_add_role_permissions(p_project_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.roles r
     set permissions = case when x.has_defaults then r.permissions
           else r.permissions || array(select p from unnest(d.permissions) with ordinality u(p, n) where not (p = any (r.permissions)) order by n) end,
         metadata = coalesce(r.metadata, '{}'::jsonb)
           || jsonb_build_object('events_seeded', case when x.has_defaults then 'kept' else 'added' end)
    from events.rbac_system_roles() d,
         lateral (
           select exists (
             select 1 from public.roles o, unnest(o.permissions) p
              where o.project_id = p_project_id and o.key = d.key and o.deleted_at is null
                and (p = '*' or (p like 'events.%' and p not like 'events.workspace.%'))
           ) as has_defaults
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
returns boolean language plpgsql security definer set search_path = '' as $$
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

-- The suite's own rule: the organization's owner or an admin, or the creator of an org-less project.
create or replace function events.ops_can_administer_roles(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.can_administer_project_roles(p_project_id), false);
$$;

create or replace function events.rbac_role_for_member(
  p_project_id uuid,
  p_user uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public, events, auth
as $$
declare
  v_org uuid;
  v_creator uuid;
  v_org_role text;
  v_key text;
  v_role uuid;
begin
  if p_project_id is null or p_user is null then
    return null;
  end if;

  select organization_id, created_by
    into v_org, v_creator
    from public.projects
   where id = p_project_id;

  -- The organization row says who owns it, whether or not they also have a membership row.
  if exists (
    select 1 from public.organizations o
     where o.id = v_org and o.deleted_at is null and (o.owner = p_user or o.created_by = p_user)
  ) then
    v_org_role := 'owner';
  elsif v_org is not null then
    select lower(ou.role::text) into v_org_role
      from public.organization_users ou
     where ou."organization" = v_org
       and ou."user" = p_user
     limit 1;
  end if;

  v_key := case
    when v_org_role = 'owner' then 'owner'
    when v_org_role in ('admin') then 'admin'
    when v_org_role in ('manager') then 'manager'
    when v_org_role is not null then 'member'
    else null
  end;

  -- Creating the project still earns Owner: an unowned project (no org) has no
  -- suite role to read, and its creator is the only sensible administrator.
  if v_key is null and v_creator = p_user then
    v_key := 'owner';
  end if;

  if v_key is null then
    return null;
  end if;

  select r.id into v_role
    from public.roles r
   where r.project_id = p_project_id
     and r.key = v_key
     and r.deleted_at is null
   limit 1;

  -- The mapped role may not be seeded yet (the app seeds from the catalog on
  -- first load). Fall back to member, then to nothing.
  if v_role is null and v_key <> 'member' then
    select r.id into v_role
      from public.roles r
     where r.project_id = p_project_id
       and r.key = 'member'
       and r.deleted_at is null
     limit 1;
  end if;

  return v_role;
end;
$$;

create or replace function events.rbac_ensure_membership(
  p_project_id uuid,
  p_default_role uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role uuid;
  v_existing uuid;
  v_ever integer;
  v_invite events.project_members%rowtype;
begin
  if p_project_id is null or v_uid is null then
    return null;
  end if;

  -- Serialize onboarding for this project; only canonical membership or a real
  -- admin-created invitation can establish a role. Never promote the first joiner.
  perform 1 from public.projects where id=p_project_id for update;
  if not found or not events.can_access_project(p_project_id) then
    return null;
  end if;

  select
    coalesce(u.email, ''),
    coalesce(
      nullif(u.raw_user_meta_data ->> 'full_name', ''),
      nullif(u.raw_user_meta_data ->> 'name', ''),
      split_part(coalesce(u.email, ''), '@', 1)
    ),
    nullif(u.raw_user_meta_data ->> 'avatar_url', '')
    into v_email, v_name, v_avatar
    from auth.users u
   where u.id = v_uid;

  select role_id into v_existing
    from events.role_grants
   where project_id = p_project_id
     and user_id = v_uid
     and deleted_at is null
     and status = 'active'
   limit 1;

  if v_existing is not null then
    return v_existing;
  end if;

  -- A revoked grant is a decision, not a gap. Never hand one back.
  select count(*) into v_ever
    from events.role_grants
   where project_id = p_project_id
     and user_id = v_uid;

  if v_ever > 0 then
    return null;
  end if;

  select * into v_invite
    from events.project_members
   where project_id = p_project_id
     and user_id is null
     and v_email <> ''
     and lower(email) = lower(v_email)
     and status = 'invited'
     and deleted_at is null
     and exists (select 1 from public.roles r where r.id=role_id
       and (r.project_id=p_project_id or r.project_id is null) and r.deleted_at is null)
   limit 1;

  -- A new project has no roles yet, and roles another app created may hold no Events permission.
  perform events.rbac_seed_roles(p_project_id);

  -- What their suite role entitles them to.
  v_role := events.rbac_role_for_member(p_project_id, v_uid);

  -- Ignore caller-selected defaults and preserve explicit revocation.
  if v_role is null then v_role := v_invite.role_id; end if;

  if v_role is null then
    return null;   -- roles not seeded yet; the next pass picks it up
  end if;

  insert into events.role_grants (project_id, user_id, role_id, status)
  values (p_project_id, v_uid, v_role, 'active')
  on conflict do nothing;

  if v_invite.id is not null then
    update events.project_members
       set user_id = v_uid,
           role_id = v_role,
           status = 'active',
           name = case when name = '' then v_name else name end,
           avatar_url = coalesce(avatar_url, v_avatar),
           joined_at = coalesce(joined_at, now())
     where id = v_invite.id;
  else
    insert into events.project_members (
      project_id, user_id, role_id, status, email, name, avatar_url, joined_at
    )
    select p_project_id, v_uid, v_role, 'active', v_email, v_name, v_avatar, now()
    where not exists (
      select 1 from events.project_members m
      where m.project_id = p_project_id
        and m.user_id = v_uid
        and m.deleted_at is null
    );
  end if;

  return v_role;
end;
$$;

-- Existing projects.
select events.rbac_add_role_permissions(p.project_id)
  from (select distinct r.project_id from public.roles r where r.project_id is not null and r.deleted_at is null) p;

-- @down

create or replace function events.rbac_ensure_membership(
  p_project_id uuid,
  p_default_role uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role uuid;
  v_existing uuid;
  v_ever integer;
  v_invite events.project_members%rowtype;
begin
  if p_project_id is null or v_uid is null then
    return null;
  end if;

  -- Serialize onboarding for this project; only canonical membership or a real
  -- admin-created invitation can establish a role. Never promote the first joiner.
  perform 1 from public.projects where id=p_project_id for update;
  if not found or not events.can_access_project(p_project_id) then
    return null;
  end if;

  select
    coalesce(u.email, ''),
    coalesce(
      nullif(u.raw_user_meta_data ->> 'full_name', ''),
      nullif(u.raw_user_meta_data ->> 'name', ''),
      split_part(coalesce(u.email, ''), '@', 1)
    ),
    nullif(u.raw_user_meta_data ->> 'avatar_url', '')
    into v_email, v_name, v_avatar
    from auth.users u
   where u.id = v_uid;

  select role_id into v_existing
    from events.role_grants
   where project_id = p_project_id
     and user_id = v_uid
     and deleted_at is null
     and status = 'active'
   limit 1;

  if v_existing is not null then
    return v_existing;
  end if;

  -- A revoked grant is a decision, not a gap. Never hand one back.
  select count(*) into v_ever
    from events.role_grants
   where project_id = p_project_id
     and user_id = v_uid;

  if v_ever > 0 then
    return null;
  end if;

  select * into v_invite
    from events.project_members
   where project_id = p_project_id
     and user_id is null
     and v_email <> ''
     and lower(email) = lower(v_email)
     and status = 'invited'
     and deleted_at is null
     and exists (select 1 from public.roles r where r.id=role_id
       and (r.project_id=p_project_id or r.project_id is null) and r.deleted_at is null)
   limit 1;

  -- What their suite role entitles them to.
  v_role := events.rbac_role_for_member(p_project_id, v_uid);

  -- Ignore caller-selected defaults and preserve explicit revocation.
  if v_role is null then v_role := v_invite.role_id; end if;

  if v_role is null then
    return null;   -- roles not seeded yet; the next pass picks it up
  end if;

  insert into events.role_grants (project_id, user_id, role_id, status)
  values (p_project_id, v_uid, v_role, 'active')
  on conflict do nothing;

  if v_invite.id is not null then
    update events.project_members
       set user_id = v_uid,
           role_id = v_role,
           status = 'active',
           name = case when name = '' then v_name else name end,
           avatar_url = coalesce(avatar_url, v_avatar),
           joined_at = coalesce(joined_at, now())
     where id = v_invite.id;
  else
    insert into events.project_members (
      project_id, user_id, role_id, status, email, name, avatar_url, joined_at
    )
    select p_project_id, v_uid, v_role, 'active', v_email, v_name, v_avatar, now()
    where not exists (
      select 1 from events.project_members m
      where m.project_id = p_project_id
        and m.user_id = v_uid
        and m.deleted_at is null
    );
  end if;

  return v_role;
end;
$$;

create or replace function events.rbac_role_for_member(
  p_project_id uuid,
  p_user uuid
)
returns uuid
language plpgsql
stable
security definer
set search_path = public, events, auth
as $$
declare
  v_org uuid;
  v_creator uuid;
  v_org_role text;
  v_key text;
  v_role uuid;
begin
  if p_project_id is null or p_user is null then
    return null;
  end if;

  select organization_id, created_by
    into v_org, v_creator
    from public.projects
   where id = p_project_id;

  if v_org is not null then
    select lower(ou.role::text) into v_org_role
      from public.organization_users ou
     where ou."organization" = v_org
       and ou."user" = p_user
     limit 1;
  end if;

  v_key := case
    when v_org_role = 'owner' then 'owner'
    when v_org_role in ('admin') then 'admin'
    when v_org_role in ('manager') then 'manager'
    when v_org_role is not null then 'member'
    else null
  end;

  -- Creating the project still earns Owner: an unowned project (no org) has no
  -- suite role to read, and its creator is the only sensible administrator.
  if v_key is null and v_creator = p_user then
    v_key := 'owner';
  end if;

  if v_key is null then
    return null;
  end if;

  select r.id into v_role
    from public.roles r
   where r.project_id = p_project_id
     and r.key = v_key
     and r.deleted_at is null
   limit 1;

  -- The mapped role may not be seeded yet (the app seeds from the catalog on
  -- first load). Fall back to member, then to nothing.
  if v_role is null and v_key <> 'member' then
    select r.id into v_role
      from public.roles r
     where r.project_id = p_project_id
       and r.key = 'member'
       and r.deleted_at is null
     limit 1;
  end if;

  return v_role;
end;
$$;

create or replace function events.ops_can_administer_roles(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_project_id is not null and exists (
    select 1 from public.projects p where p.id=p_project_id and (
      (p.organization_id is null and p.created_by=(select auth.uid())) or exists (
        select 1 from public.organization_users ou
        where ou."organization"=p.organization_id and ou."user"=(select auth.uid())
          and lower(ou.role::text) in ('owner','admin')
      )
    )
  );
$$;

drop function if exists events.rbac_seed_roles(uuid);
drop function if exists events.rbac_add_role_permissions(uuid);
drop function if exists events.rbac_system_roles();

-- Takes back only what this file added; every other product's keys stay.
update public.roles r
   set permissions = case when r.metadata ->> 'events_seeded' = 'added'
         then array(select p from unnest(r.permissions) with ordinality u(p, n) where p not like 'events.%' or p like 'events.workspace.%' order by n)
         else r.permissions end,
       metadata = r.metadata - 'events_seeded'
 where r.metadata ? 'events_seeded';

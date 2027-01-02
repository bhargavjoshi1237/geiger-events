-- @up
-- Who may do what, decided in the database so the dashboard, the API and the mobile app all agree.
-- 1. A suspended or removed teammate loses access everywhere. 2. An invited teammate from outside the organisation gets in.
-- 3. Co-hosts get one event and nothing else. 4. Editing, publishing and deleting an event need the matching permission.

create index if not exists events_project_members_user_idx on events.project_members (user_id, project_id) where user_id is not null;
create index if not exists events_event_team_members_user_idx on events.event_team_members (user_id, event_id) where user_id is not null and deleted_at is null;

-- 1. Suspended and removed teammates ------------------------------------------
-- Blocked while suspended, and after being removed until someone invites them again.
create or replace function events.member_blocked(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1 from events.project_members m
       where m.project_id = p_project and m.user_id = p_user and m.deleted_at is null and m.status = 'suspended')
    or (exists (
      select 1 from events.project_members m
       where m.project_id = p_project and m.user_id = p_user and m.deleted_at is not null)
    and not exists (
      select 1 from events.project_members m
       where m.project_id = p_project and m.user_id = p_user and m.deleted_at is null));
$$;
revoke all on function events.member_blocked(uuid, uuid) from public, anon, authenticated;
grant execute on function events.member_blocked(uuid, uuid) to service_role;

-- Someone invited to this project who isn't in its organisation.
create or replace function events.external_member(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.project_members m
     where m.project_id = p_project and m.user_id = p_user and m.deleted_at is null
       and m.status = 'active' and m.metadata->>'external' = 'true');
$$;
revoke all on function events.external_member(uuid, uuid) from public, anon, authenticated;
grant execute on function events.external_member(uuid, uuid) to service_role;

create or replace function events.can_access_project(target uuid)
returns boolean language sql stable security definer set search_path = public, events, auth as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.projects p
      where p.id = target
        and (p.created_by = auth.uid()
          or (p.organization_id is not null and public.is_org_member(p.organization_id))
          or events.external_member(p.id, auth.uid()))
    )
    and not events.member_blocked(target, auth.uid());
$$;

-- The same answer for a named person, for the app's server.
create or replace function events.project_member_access(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user is not null
    and exists (
      select 1 from public.projects p
       where p.id = p_project
         and ((p.organization_id is null and p.created_by = p_user)
           or exists (select 1 from public.organization_users ou where ou."organization" = p.organization_id and ou."user" = p_user)
           or events.external_member(p.id, p_user)))
    and not events.member_blocked(p_project, p_user);
$$;
revoke all on function events.project_member_access(uuid, uuid) from public, anon, authenticated;
grant execute on function events.project_member_access(uuid, uuid) to service_role;

create or replace function events.rbac_allows(
  p_permission text,
  p_project uuid default null,
  p_scope_type text default null,
  p_scope_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public, events
as $$
  select exists (
    select 1
    from events.role_grants g
    join public.roles r on r.id = g.role_id
    where g.user_id = auth.uid()
      and g.status = 'active'
      and g.deleted_at is null
      and r.deleted_at is null
      and (p_project is null or g.project_id = p_project)
      and public.rbac_key_matches(r.permissions, p_permission)
      and (
        p_scope_type is null
        or not jsonb_exists(g.scope, p_scope_type)
        or (
          p_scope_id is not null
          and jsonb_exists(g.scope -> p_scope_type, p_scope_id::text)
        )
      )
      and not events.member_blocked(g.project_id, g.user_id)
  );
$$;

create or replace function events.workspace_can(p_project uuid, p_event uuid, p_actor uuid, p_permission text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select events.project_member_access(p_project, p_actor)
    and exists (
      select 1 from events.role_grants g join public.roles r on r.id = g.role_id
      where g.project_id = p_project and g.user_id = p_actor and g.status = 'active' and g.deleted_at is null
        and r.project_id = p_project and r.deleted_at is null
        and public.rbac_key_matches(r.permissions, p_permission)
        and (not (g.scope ? 'event') or (g.scope -> 'event') ? p_event::text));
$$;

create or replace function events.ops_workflow_member(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$ select events.project_member_access(p_project, p_user); $$;
revoke all on function events.ops_workflow_member(uuid, uuid) from public, anon, authenticated;

-- The suite's own rule, as in 20261223155000, for anyone who hasn't been removed or suspended here.
create or replace function events.ops_can_administer_roles(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.can_administer_project_roles(p_project_id), false)
    and not events.member_blocked(p_project_id, (select auth.uid()));
$$;

-- True when somebody else can still run the project.
create or replace function events.has_other_owner(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.role_grants g join public.roles r on r.id = g.role_id
     where g.project_id = p_project and g.user_id <> p_user and g.status = 'active' and g.deleted_at is null
       and r.deleted_at is null and '*' = any (r.permissions)
       and not events.member_blocked(g.project_id, g.user_id));
$$;
revoke all on function events.has_other_owner(uuid, uuid) from public, anon, authenticated;

create or replace function events.is_project_owner(p_project uuid, p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.role_grants g join public.roles r on r.id = g.role_id
     where g.project_id = p_project and g.user_id = p_user and g.status = 'active' and g.deleted_at is null
       and r.deleted_at is null and '*' = any (r.permissions));
$$;
revoke all on function events.is_project_owner(uuid, uuid) from public, anon, authenticated;

create or replace function events.guard_member_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_suspends boolean := new.status = 'suspended' and old.status is distinct from 'suspended' and new.deleted_at is null;
  v_restores boolean := old.status = 'suspended' and new.status is distinct from 'suspended' and new.deleted_at is null;
  v_removes boolean := old.deleted_at is null and new.deleted_at is not null;
begin
  if not (v_suspends or v_restores or v_removes) then return new; end if;
  -- claim_invitations tidies up a duplicate invitation on behalf of the person it was sent to.
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' and coalesce(current_setting('events.claiming', true), '') <> 'on' then
    if not (events.rbac_allows('events.team.assign', old.project_id)
        or (v_removes and old.user_id is null and events.rbac_allows('events.team.invite', old.project_id))) then
      raise exception 'You need permission to manage the team.' using errcode = '42501';
    end if;
    if v_suspends and old.user_id = auth.uid() then
      raise exception 'You can''t suspend yourself.' using errcode = '42501';
    end if;
  end if;
  if (v_suspends or v_removes) and old.user_id is not null
     and events.is_project_owner(old.project_id, old.user_id) and not events.has_other_owner(old.project_id, old.user_id) then
    raise exception 'LAST_OWNER' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function events.guard_member_change() from public, anon, authenticated;
drop trigger if exists project_members_guard on events.project_members;
create trigger project_members_guard before update on events.project_members
  for each row execute function events.guard_member_change();

-- The grants follow the status, so code that reads only grants agrees too.
create or replace function events.sync_member_grants()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.user_id is null or new.deleted_at is not null or new.status is not distinct from old.status then return null; end if;
  if new.status = 'suspended' then
    update events.role_grants set status = 'suspended'
     where project_id = new.project_id and user_id = new.user_id and status = 'active' and deleted_at is null;
  elsif old.status = 'suspended' and new.status = 'active' then
    update events.role_grants set status = 'active'
     where project_id = new.project_id and user_id = new.user_id and status = 'suspended' and deleted_at is null;
  end if;
  return null;
end;
$$;
revoke all on function events.sync_member_grants() from public, anon, authenticated;
drop trigger if exists project_members_grants on events.project_members;
create trigger project_members_grants after update of status on events.project_members
  for each row execute function events.sync_member_grants();

-- Taking the Owner role away from the last owner is refused whichever way it is tried.
create or replace function events.guard_last_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_was boolean;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.projects p where p.id = old.project_id) then return old; end if;
  elsif new.status = 'active' and new.deleted_at is null and new.role_id = old.role_id then
    return new;
  end if;
  if old.status <> 'active' or old.deleted_at is not null then return coalesce(new, old); end if;
  select '*' = any (r.permissions) into v_was from public.roles r where r.id = old.role_id and r.deleted_at is null;
  if coalesce(v_was, false) and not events.has_other_owner(old.project_id, old.user_id)
     and not exists (
       select 1 from events.role_grants g join public.roles r on r.id = g.role_id
        where g.project_id = old.project_id and g.user_id = old.user_id and g.id <> old.id and g.status = 'active' and g.deleted_at is null
          and r.deleted_at is null and '*' = any (r.permissions)) then
    raise exception 'LAST_OWNER' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function events.guard_last_owner() from public, anon, authenticated;
drop trigger if exists role_grants_last_owner on events.role_grants;
create trigger role_grants_last_owner before update or delete on events.role_grants
  for each row execute function events.guard_last_owner();

-- 2. Invitations ---------------------------------------------------------------
-- Turns every invitation waiting on the signed-in person's confirmed email into access. Returns how many it claimed.
create or replace function events.claim_invitations()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_invite events.project_members%rowtype;
  v_inside boolean;
  v_role uuid;
  v_mapped text;
  v_count integer := 0;
  v_rows integer;
begin
  if v_uid is null then return 0; end if;
  select lower(btrim(u.email)),
         coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1)),
         nullif(u.raw_user_meta_data->>'avatar_url', '')
    into v_email, v_name, v_avatar
    from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if coalesce(v_email, '') = '' then return 0; end if;
  perform set_config('events.claiming', 'on', true);

  for v_invite in
    select m.* from events.project_members m
     where m.user_id is null and m.deleted_at is null and m.status = 'invited' and lower(btrim(m.email)) = v_email
     for update
  loop
    if exists (select 1 from events.project_members m where m.project_id = v_invite.project_id and m.user_id = v_uid and m.deleted_at is null) then
      update events.project_members set deleted_at = now() where id = v_invite.id;
      continue;
    end if;
    select exists (
      select 1 from public.projects p where p.id = v_invite.project_id and (p.created_by = v_uid or exists (
        select 1 from public.organization_users ou where ou."organization" = p.organization_id and ou."user" = v_uid))) into v_inside;
    -- The invited role, unless the organisation already makes them an owner or admin here.
    select r.id into v_role from public.roles r
     where r.id = v_invite.role_id and r.project_id = v_invite.project_id and r.deleted_at is null;
    if v_inside then
      select r.key into v_mapped from public.roles r where r.id = events.rbac_role_for_member(v_invite.project_id, v_uid);
      if v_mapped in ('owner', 'admin') then v_role := events.rbac_role_for_member(v_invite.project_id, v_uid); end if;
    end if;
    if v_role is null then
      select r.id into v_role from public.roles r
       where r.project_id = v_invite.project_id and r.key = 'member' and r.deleted_at is null limit 1;
    end if;
    update events.project_members
       set user_id = v_uid, status = 'active', role_id = coalesce(v_role, role_id), joined_at = coalesce(joined_at, now()),
           name = case when coalesce(name, '') = '' then v_name else name end, avatar_url = coalesce(avatar_url, v_avatar),
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('external', not v_inside)
     where id = v_invite.id;
    update events.role_grants set deleted_at = now()
     where project_id = v_invite.project_id and user_id = v_uid and status <> 'active' and deleted_at is null;
    if v_role is not null and not exists (
      select 1 from events.role_grants g where g.project_id = v_invite.project_id and g.user_id = v_uid and g.status = 'active' and g.deleted_at is null) then
      insert into events.role_grants (project_id, user_id, role_id, status, granted_by)
      values (v_invite.project_id, v_uid, v_role, 'active', v_invite.invited_by)
      on conflict do nothing;
    end if;
    v_count := v_count + 1;
  end loop;

  update events.event_team_members t
     set user_id = v_uid, status = 'active', joined_at = coalesce(t.joined_at, now()),
         name = case when coalesce(t.name, '') = '' then v_name else t.name end, avatar_url = coalesce(t.avatar_url, v_avatar)
   where t.user_id is null and t.deleted_at is null and lower(btrim(t.email)) = v_email;
  get diagnostics v_rows = row_count;
  perform set_config('events.claiming', 'off', true);
  return v_count + v_rows;
end;
$$;
revoke all on function events.claim_invitations() from public, anon;
grant execute on function events.claim_invitations() to authenticated;

-- Copies organisation members onto the roster. Someone who was removed stays removed. p_default_role is ignored: a caller can't pick a role.
create or replace function events.sync_project_team(p_project_id uuid, p_default_role uuid default null)
returns integer
language plpgsql security definer set search_path = public, events, auth
as $$
declare
  v_org uuid;
  v_creator uuid;
  v_count integer := 0;
begin
  if p_project_id is null then return 0; end if;
  if coalesce(current_setting('role', true), '') <> 'service_role' and not events.ops_can_administer_roles(p_project_id) then
    raise exception 'Project role administration required' using errcode = '42501';
  end if;
  select organization_id, created_by into v_org, v_creator from public.projects where id = p_project_id;

  insert into events.project_members (project_id, user_id, role_id, status, email, name, avatar_url, joined_at)
  select p_project_id, u.id,
         events.rbac_role_for_member(p_project_id, u.id), 'active', coalesce(u.email, ''),
         coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), split_part(coalesce(u.email, ''), '@', 1)),
         nullif(u.raw_user_meta_data ->> 'avatar_url', ''), now()
    from auth.users u
   where (u.id = v_creator or (v_org is not null and exists (
           select 1 from public.organization_users ou where ou."organization" = v_org and ou."user" = u.id)))
     and not exists (select 1 from events.project_members m where m.project_id = p_project_id and m.user_id = u.id)
     and not exists (
       select 1 from events.project_members m
        where m.project_id = p_project_id and m.deleted_at is null and coalesce(u.email, '') <> '' and lower(m.email) = lower(u.email));
  get diagnostics v_count = row_count;

  insert into events.role_grants (project_id, user_id, role_id, status)
  select p_project_id, m.user_id, events.rbac_role_for_member(p_project_id, m.user_id), 'active'
    from events.project_members m
   where m.project_id = p_project_id and m.user_id is not null and m.deleted_at is null and m.status = 'active'
     and events.rbac_role_for_member(p_project_id, m.user_id) is not null
     and not exists (select 1 from events.role_grants g where g.project_id = p_project_id and g.user_id = m.user_id);

  return v_count;
exception
  when others then
    raise warning '[team] sync skipped: %', sqlerrm;
    return 0;
end;
$$;
revoke all on function events.sync_project_team(uuid, uuid) from public, anon;
grant execute on function events.sync_project_team(uuid, uuid) to authenticated, service_role;

-- What an email address can open, for the sign-in screens: also invitations from outside the organisation and single events.
create or replace function events.suite_access_for_email(p_email text)
returns table (organization_id uuid, organization_name text, project_count integer, invited boolean)
language sql stable security definer set search_path = public, events, auth
as $$
  with target as (
    select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) order by u.created_at limit 1
  ),
  orgs as (
    select distinct ou.organization as id from public.organization_users ou join target t on ou."user" = t.id
  )
  select o.id, coalesce(nullif(btrim(org.name), ''), 'Your organisation'),
         (select count(*)::int from public.projects p where p.organization_id = o.id and p.deleted_at is null), false
    from orgs o left join public.organizations org on org.id = o.id
  union all
  select null::uuid, 'your own projects', count(*)::int, false
    from public.projects p join target t on p.created_by = t.id
   where p.organization_id is null and p.deleted_at is null
  having count(*) > 0
  union all
  select null::uuid, 'Team invitation', count(*)::int, true
    from events.project_members pm
   where pm.deleted_at is null
     and ((lower(pm.email) = lower(btrim(p_email)) and pm.user_id is null and pm.status = 'invited')
       or (pm.user_id = (select t.id from target t) and events.external_member(pm.project_id, pm.user_id)))
  having count(*) > 0
  union all
  select null::uuid, 'Event team', count(*)::int, true
    from events.event_team_members tm
   where tm.deleted_at is null
     and ((lower(tm.email) = lower(btrim(p_email)) and tm.user_id is null) or tm.user_id = (select t.id from target t))
  having count(*) > 0;
$$;
revoke all on function events.suite_access_for_email(text) from public, anon, authenticated;
grant execute on function events.suite_access_for_email(text) to service_role;

-- 3. Co-hosts -------------------------------------------------------------------
-- A person's role on one event's own team, or null. "Owner" counts as Admin for anyone but the event's creator.
create or replace function events.event_team_role_for(p_event uuid, p_user uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case when t.role = 'Owner' and e.created_by is distinct from p_user then 'Admin' else t.role end
    from events.event_team_members t
    join events.events e on e.id = t.event_id
   where t.event_id = p_event and t.user_id = p_user and p_user is not null and t.deleted_at is null and t.status = 'active'
     and e.deleted_at is null and not events.member_blocked(e.project_id, p_user)
   order by case t.role when 'Owner' then 0 when 'Admin' then 1 when 'Co-host' then 2 when 'Check-in staff' then 3 else 4 end
   limit 1;
$$;
revoke all on function events.event_team_role_for(uuid, uuid) from public, anon, authenticated;
grant execute on function events.event_team_role_for(uuid, uuid) to service_role;

create or replace function events.event_team_role(p_event uuid)
returns text
language sql stable security definer set search_path = ''
as $$ select events.event_team_role_for(p_event, auth.uid()); $$;
revoke all on function events.event_team_role(uuid) from public, anon;
grant execute on function events.event_team_role(uuid) to authenticated, service_role;

-- What each event role may do. lib/staff_access/event_team.js holds the same list for the app, and a test compares them.
create or replace function events.event_role_permissions(p_role text)
returns text[]
language sql immutable set search_path = ''
as $$
  select case p_role
    when 'Owner' then array['events.events.view', 'events.registrations.view', 'events.guests.view', 'events.orders.view', 'events.analytics.view', 'events.check_in.view', 'events.event.edit', 'events.event.publish', 'events.event.delete']
    when 'Admin' then array['events.events.view', 'events.registrations.view', 'events.guests.view', 'events.orders.view', 'events.analytics.view', 'events.check_in.view', 'events.event.edit', 'events.event.publish']
    when 'Co-host' then array['events.events.view', 'events.registrations.view', 'events.guests.view', 'events.event.edit']
    when 'Check-in staff' then array['events.events.view', 'events.registrations.view', 'events.check_in.view']
    when 'Viewer' then array['events.events.view', 'events.registrations.view', 'events.orders.view', 'events.analytics.view']
    else '{}'::text[]
  end;
$$;
revoke all on function events.event_role_permissions(text) from public, anon;
grant execute on function events.event_role_permissions(text) to authenticated, service_role;

create or replace function events.event_team_allows(p_event uuid, p_permission text)
returns boolean
language sql stable security definer set search_path = ''
as $$ select p_permission = any (events.event_role_permissions(events.event_team_role(p_event))); $$;
revoke all on function events.event_team_allows(uuid, text) from public, anon;
grant execute on function events.event_team_allows(uuid, text) to authenticated, service_role;

-- The project's roles and the event's own team together.
create or replace function events.event_allows(p_event uuid, p_permission text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.id = p_event
       and ((events.can_access_project(e.project_id) and events.rbac_allows(p_permission, e.project_id, 'event', e.id))
         or events.event_team_allows(e.id, p_permission)));
$$;
revoke all on function events.event_allows(uuid, text) from public, anon;
grant execute on function events.event_allows(uuid, text) to authenticated, service_role;

-- A teammate limited to certain events sees only those; everyone else on the project sees them all.
create or replace function events.sees_event(p_project uuid, p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_event is null
    or not exists (
      select 1 from events.role_grants g
       where g.project_id = p_project and g.user_id = auth.uid() and g.status = 'active' and g.deleted_at is null and jsonb_exists(g.scope, 'event'))
    or exists (
      select 1 from events.role_grants g
       where g.project_id = p_project and g.user_id = auth.uid() and g.status = 'active' and g.deleted_at is null
         and (not jsonb_exists(g.scope, 'event') or jsonb_exists(g.scope->'event', p_event::text)))
    or events.event_team_role(p_event) is not null;
$$;
revoke all on function events.sees_event(uuid, uuid) from public, anon;
grant execute on function events.sees_event(uuid, uuid) to authenticated, service_role;

drop policy if exists events_team_scope on events.events;
create policy events_team_scope on events.events as restrictive for select to authenticated using (events.sees_event(project_id, id));
drop policy if exists events_team_read on events.events;
create policy events_team_read on events.events for select to authenticated using (events.event_team_allows(id, 'events.events.view'));
drop policy if exists events_team_edit on events.events;
create policy events_team_edit on events.events for update to authenticated
  using (events.event_team_allows(id, 'events.event.edit')) with check (events.event_team_allows(id, 'events.event.edit'));

-- The event's own records: who may read them and who may change them.
do $$
declare
  v_row record;
  v_tbl text;
  v_own text;
begin
  for v_row in
    select * from (values
      ('registrations', 'events.registrations.view', 'events.event.edit'),
      ('dietary_requests', 'events.registrations.view', 'events.event.edit'),
      ('ticket_question_answers', 'events.registrations.view', null),
      ('event_orders', 'events.orders.view', null),
      ('order_refunds', 'events.orders.view', null),
      ('refund_requests', 'events.orders.view', null),
      ('order_installments', 'events.orders.view', null),
      ('ticket_transfers', 'events.orders.view', null),
      ('order_invoices', 'events.orders.view', null),
      ('checkin_attendance', 'events.registrations.view', null),
      ('sponsor_enquiries', 'events.event.edit', 'events.event.edit'),
      ('package_enquiries', 'events.event.edit', 'events.event.edit'),
      ('event_sponsorship', 'events.event.edit', null),
      ('event_notes', 'events.event.edit', 'events.event.edit')
    ) as t(tbl, read_key, write_key)
  loop
    if to_regclass('events.' || v_row.tbl) is null then continue; end if;
    if not exists (select 1 from information_schema.columns c where c.table_schema = 'events' and c.table_name = v_row.tbl and c.column_name = 'event_id') then continue; end if;
    execute format('drop policy if exists %I on events.%I', v_row.tbl || '_event_team_read', v_row.tbl);
    execute format('create policy %I on events.%I for select to authenticated using (event_id is not null and events.event_team_allows(event_id, %L))', v_row.tbl || '_event_team_read', v_row.tbl, v_row.read_key);
    if v_row.write_key is not null then
      execute format('drop policy if exists %I on events.%I', v_row.tbl || '_event_team_write', v_row.tbl);
      -- A row written through an event belongs to that event's own project.
      v_own := case when exists (select 1 from information_schema.columns c where c.table_schema = 'events' and c.table_name = v_row.tbl and c.column_name = 'project_id')
        then ' and project_id = (select e.project_id from events.events e where e.id = event_id)' else '' end;
      execute format('create policy %I on events.%I for all to authenticated using (event_id is not null and events.event_team_allows(event_id, %L)) with check (event_id is not null and events.event_team_allows(event_id, %L)' || v_own || ')',
        v_row.tbl || '_event_team_write', v_row.tbl, v_row.write_key, v_row.write_key);
    end if;
  end loop;
  -- The same limit for a teammate who only works on certain events.
  foreach v_tbl in array array['registrations', 'event_orders', 'dietary_requests', 'checkin_attendance', 'ticket_question_answers', 'order_refunds', 'refund_requests', 'sponsor_enquiries', 'package_enquiries', 'order_installments', 'ticket_transfers', 'order_invoices'] loop
    if to_regclass('events.' || v_tbl) is null then continue; end if;
    if not exists (select 1 from information_schema.columns c where c.table_schema = 'events' and c.table_name = v_tbl and c.column_name = 'project_id') then continue; end if;
    execute format('drop policy if exists %I on events.%I', v_tbl || '_event_scope', v_tbl);
    execute format('create policy %I on events.%I as restrictive for select to authenticated using (events.sees_event(project_id, event_id))', v_tbl || '_event_scope', v_tbl);
  end loop;
end;
$$;

-- Who may change an event's team: people who can invite to the project, the event's creator, and its own Owner and Admins.
create or replace function events.can_manage_event_team(p_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from events.events e
     where e.id = p_event
       and ((events.can_access_project(e.project_id)
             and (e.created_by = auth.uid() or events.rbac_allows('events.team.invite', e.project_id)))
         or events.event_team_role(e.id) in ('Owner', 'Admin')));
$$;
revoke all on function events.can_manage_event_team(uuid) from public, anon;
grant execute on function events.can_manage_event_team(uuid) to authenticated, service_role;

drop policy if exists event_team_members_member_all on events.event_team_members;
drop policy if exists event_team_members_read on events.event_team_members;
create policy event_team_members_read on events.event_team_members for select to authenticated
  using (events.event_team_role(event_id) is not null
    or exists (select 1 from events.events e where e.id = event_id and events.can_access_project(e.project_id)));
drop policy if exists event_team_members_write on events.event_team_members;
create policy event_team_members_write on events.event_team_members for all to authenticated
  using (events.can_manage_event_team(event_id)) with check (events.can_manage_event_team(event_id));

create or replace function events.guard_event_team()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_event record;
begin
  select e.project_id, e.created_by into v_event from events.events e where e.id = new.event_id;
  new.project_id := v_event.project_id;
  new.email := lower(btrim(coalesce(new.email, '')));
  if tg_op = 'UPDATE' and new.event_id is distinct from old.event_id then
    raise exception 'A team member can''t be moved to another event.' using errcode = '42501';
  end if;
  -- Only the event's creator is its Owner.
  if new.role = 'Owner' and new.user_id is distinct from v_event.created_by and (tg_op = 'INSERT' or old.role is distinct from 'Owner') then
    raise exception 'Only the person who created the event can be its owner.' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' or new.role is distinct from old.role) and new.role not in ('Owner', 'Admin', 'Co-host', 'Check-in staff', 'Viewer') then
    raise exception 'Unknown event role.' using errcode = '22023';
  end if;
  -- A new address belongs to a new person, so the old account loses the place.
  if tg_op = 'UPDATE' and new.email is distinct from old.email and new.user_id is not distinct from old.user_id and new.email <> '' and old.email <> '' then
    new.user_id := null;
    new.member_id := null;
  end if;
  new.status := case when new.user_id is null then 'invited' else 'active' end;
  return new;
end;
$$;
revoke all on function events.guard_event_team() from public, anon, authenticated;
drop trigger if exists event_team_members_guard on events.event_team_members;
create trigger event_team_members_guard before insert or update on events.event_team_members
  for each row execute function events.guard_event_team();

-- Existing rows without an account become invitations the person claims when they sign in.
update events.event_team_members set status = 'invited' where user_id is null and status = 'active' and deleted_at is null;

-- The projects a person can open through an invitation or a single event, which the projects table itself doesn't show them.
create or replace function events.my_shared_projects()
returns table (id uuid, name text, slug text, organization_id uuid, created_by uuid, access text, event_ids uuid[])
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name, to_jsonb(p)->>'slug', p.organization_id, p.created_by,
         case when events.external_member(p.id, auth.uid()) then 'member' else 'event' end,
         coalesce((select array_agg(t.event_id order by t.created_at) from events.event_team_members t
            where t.project_id = p.id and t.user_id = auth.uid() and t.deleted_at is null and events.event_team_role(t.event_id) is not null), '{}'::uuid[])
    from public.projects p
   where p.deleted_at is null and auth.uid() is not null and not events.member_blocked(p.id, auth.uid())
     and (events.external_member(p.id, auth.uid()) or exists (
       select 1 from events.event_team_members t
        where t.project_id = p.id and t.user_id = auth.uid() and t.deleted_at is null and events.event_team_role(t.event_id) is not null));
$$;
revoke all on function events.my_shared_projects() from public, anon;
grant execute on function events.my_shared_projects() to authenticated;

-- What the signed-in person holds in a project beyond their roles, and whether they were suspended.
create or replace function events.my_project_access(p_project uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'member', events.can_access_project(p_project),
    'blocked', events.member_blocked(p_project, auth.uid()),
    'events', coalesce((select jsonb_object_agg(x.event_id, x.role) from (
        select t.event_id, events.event_team_role(t.event_id) as role from events.event_team_members t
         where t.project_id = p_project and t.user_id = auth.uid() and t.deleted_at is null) x where x.role is not null), '{}'::jsonb));
$$;
revoke all on function events.my_project_access(uuid) from public, anon;
grant execute on function events.my_project_access(uuid) to authenticated;

-- Every project a person can open, for the app's server. `roles` holds their event roles where they aren't on the project itself.
create or replace function events.staff_projects_for(p_user uuid)
returns table (id uuid, name text, organization_name text, member boolean, roles text[])
language sql stable security definer set search_path = ''
as $$
  with mine as (
    select p.id from public.projects p join public.organization_users ou on ou."organization" = p.organization_id where ou."user" = p_user
    union select p.id from public.projects p where p.organization_id is null and p.created_by = p_user
    union select m.project_id from events.project_members m where m.user_id = p_user and m.deleted_at is null
    union select t.project_id from events.event_team_members t where t.user_id = p_user and t.deleted_at is null
  ),
  rated as (
    select p.id, p.name, p.organization_id, p.created_at, events.project_member_access(p.id, p_user) as member,
           array(select distinct events.event_team_role_for(t.event_id, p_user) from events.event_team_members t
                  where t.project_id = p.id and t.user_id = p_user and t.deleted_at is null and events.event_team_role_for(t.event_id, p_user) is not null) as roles
      from mine join public.projects p on p.id = mine.id
     where p.deleted_at is null
  )
  select r.id, r.name, o.name, r.member, r.roles
    from rated r left join public.organizations o on o.id = r.organization_id
   where r.member or cardinality(r.roles) > 0
   order by r.created_at;
$$;
revoke all on function events.staff_projects_for(uuid) from public, anon, authenticated;
grant execute on function events.staff_projects_for(uuid) to service_role;

-- Check-in from the dashboard and the Control app, now also for an event's own check-in staff.
create or replace function events.checkin_admit_member(
  p_event uuid, p_registration uuid default null, p_order uuid default null, p_name text default '', p_method text default 'manual',
  p_staff text default null, p_override_reason text default null, p_client_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = events, public
as $$
declare
  v_project uuid;
begin
  select project_id into v_project from events.events where id = p_event and deleted_at is null;
  if v_project is null or not (events.can_access_project(v_project) or events.event_team_allows(p_event, 'events.check_in.view')) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return events.checkin_with_payment(p_event, p_registration, events.checkin_admit_core(
    p_event,
    jsonb_build_object('name', 'Dashboard', 'permissions', jsonb_build_object('canOverride', true)),
    p_registration, p_order, p_name, null, null, null, null,
    coalesce(nullif(btrim(coalesce(p_method, '')), ''), 'manual'),
    coalesce(nullif(btrim(coalesce(p_staff, '')), ''), 'Name search'),
    p_client_id, null, null, p_override_reason, false));
end;
$$;

-- 4. Editing, publishing and deleting --------------------------------------------
-- Counters move with every sale, so they never count as an edit.
create or replace function events.guard_event_write()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_counters constant text[] := array['ticketSold', 'slotsSold', 'releaseSoldOutAt', 'access'];
  v_ignore constant text[] := array['sold', 'revenue', 'updated_at', 'metadata', 'deleted_at', 'status', 'visibility', 'is_listable'];
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then return coalesce(new, old); end if;

  if tg_op = 'INSERT' then
    if not (events.can_access_project(new.project_id) and events.rbac_allows('events.event.edit', new.project_id, 'event', new.id)) then
      raise exception 'Your role can''t create events.' using errcode = '42501';
    end if;
    if (coalesce(new.status, 'Draft') <> 'Draft' or coalesce(new.is_listable, false)) and not events.rbac_allows('events.event.publish', new.project_id, 'event', new.id) then
      raise exception 'Your role can''t publish events.' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if exists (select 1 from public.projects p where p.id = old.project_id) and not events.event_allows(old.id, 'events.event.delete')
       and not (old.created_by = auth.uid() and coalesce(old.status, 'Draft') = 'Draft' and old.created_at > now() - interval '10 minutes') then
      raise exception 'Your role can''t delete events.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- Who made an event never changes, and only somebody who may edit in both projects can move it.
  new.created_by := old.created_by;
  if new.project_id is distinct from old.project_id and not (
       events.can_access_project(old.project_id) and events.rbac_allows('events.event.edit', old.project_id, 'event', old.id)
       and events.can_access_project(new.project_id) and events.rbac_allows('events.event.edit', new.project_id)) then
    raise exception 'You can''t move an event to that project.' using errcode = '42501';
  end if;
  if new.deleted_at is distinct from old.deleted_at and not events.event_allows(old.id, 'events.event.delete') then
    raise exception 'Your role can''t delete events.' using errcode = '42501';
  end if;
  -- The password, sign-in and search engine settings decide who sees the page too.
  if (new.status is distinct from old.status or new.visibility is distinct from old.visibility or new.is_listable is distinct from old.is_listable
      or new.metadata->'access' is distinct from old.metadata->'access')
     and not events.event_allows(old.id, 'events.event.publish') then
    raise exception 'Your role can''t change who can see this event.' using errcode = '42501';
  end if;
  if ((to_jsonb(new) - v_ignore) is distinct from (to_jsonb(old) - v_ignore)
      or (coalesce(new.metadata, '{}'::jsonb) - v_counters) is distinct from (coalesce(old.metadata, '{}'::jsonb) - v_counters))
     and not events.event_allows(old.id, 'events.event.edit') then
    raise exception 'Your role can''t edit this event.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function events.guard_event_write() from public, anon, authenticated;
drop trigger if exists events_guard_write on events.events;
create trigger events_guard_write before insert or update or delete on events.events
  for each row execute function events.guard_event_write();

create or replace function events.event_merge_meta(p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_project uuid;
  v_meta jsonb;
begin
  select project_id into v_project from events.events where id = p_id and deleted_at is null for update;
  if v_project is null or auth.uid() is null or not events.event_allows(p_id, 'events.event.edit') then
    raise exception 'Event configuration access denied' using errcode = '42501';
  end if;
  if p_patch is not null and jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Configuration patch must be an object' using errcode = '22023';
  end if;
  update events.events set metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
    where id = p_id returning metadata into v_meta;
  return v_meta;
end;
$$;

-- Anyone who can edit the event can add its pictures, not just the person who created it.
drop policy if exists "Products event owner insert" on storage.objects;
create policy "Products event owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'products' and (storage.foldername(name))[1] = 'events' and exists (
    select 1 from events.events e where e.id::text = (storage.foldername(storage.objects.name))[2] and events.event_allows(e.id, 'events.event.edit')));
drop policy if exists "Products event owner update" on storage.objects;
create policy "Products event owner update" on storage.objects for update to authenticated
  using (bucket_id = 'products' and (storage.foldername(name))[1] = 'events' and exists (
    select 1 from events.events e where e.id::text = (storage.foldername(storage.objects.name))[2] and events.event_allows(e.id, 'events.event.edit')));
drop policy if exists "Products event owner delete" on storage.objects;
create policy "Products event owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'products' and (storage.foldername(name))[1] = 'events' and exists (
    select 1 from events.events e where e.id::text = (storage.foldername(storage.objects.name))[2] and events.event_allows(e.id, 'events.event.edit')));

notify pgrst, 'reload schema';

-- @down
drop trigger if exists events_guard_write on events.events;
drop function if exists events.guard_event_write();
drop trigger if exists event_team_members_guard on events.event_team_members;
drop function if exists events.guard_event_team();
drop trigger if exists role_grants_last_owner on events.role_grants;
drop function if exists events.guard_last_owner();
drop trigger if exists project_members_grants on events.project_members;
drop function if exists events.sync_member_grants();
drop trigger if exists project_members_guard on events.project_members;
drop function if exists events.guard_member_change();
do $$
declare
  v_policy record;
begin
  for v_policy in select schemaname, tablename, policyname from pg_policies
    where schemaname = 'events' and (policyname like '%\_event\_team\_read' or policyname like '%\_event\_team\_write' or policyname like '%\_event\_scope'
      or policyname in ('events_team_scope', 'events_team_read', 'events_team_edit')) loop
    execute format('drop policy if exists %I on %I.%I', v_policy.policyname, v_policy.schemaname, v_policy.tablename);
  end loop;
end;
$$;
drop policy if exists event_team_members_read on events.event_team_members;
drop policy if exists event_team_members_write on events.event_team_members;
drop policy if exists event_team_members_member_all on events.event_team_members;
create policy event_team_members_member_all on events.event_team_members
  for all to authenticated
  using (exists (select 1 from events.events e where e.id = event_id and events.can_access_project(e.project_id)))
  with check (exists (select 1 from events.events e where e.id = event_id and events.can_access_project(e.project_id)));
create or replace function events.event_merge_meta(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_meta jsonb;
begin
  select project_id into v_project from events.events where id = p_id and deleted_at is null for update;
  if v_project is null or auth.uid() is null or not events.can_access_project(v_project) then
    raise exception 'Event configuration access denied' using errcode = '42501';
  end if;
  if p_patch is not null and jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Configuration patch must be an object' using errcode = '22023';
  end if;
  update events.events set metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb)
    where id = p_id returning metadata into v_meta;
  return v_meta;
end;
$$;
create or replace function events.can_access_project(target uuid)
returns boolean language sql stable security definer set search_path = public, events, auth as $$
  select exists (
    select 1 from public.projects p
    where p.id = target and auth.uid() is not null
      and (p.created_by = auth.uid() or (p.organization_id is not null and public.is_org_member(p.organization_id)))
  );
$$;
-- The other functions stay: they only narrow access, and code that calls them would break without them.
notify pgrst, 'reload schema';

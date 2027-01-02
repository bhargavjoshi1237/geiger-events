import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

// Isolated PGlite check that a new project's owner, admins and teammates get their Events access. Set PGLITE_MODULE to an
// installed @electric-sql/pglite dist/index.js; never touches a real database. DASH_DIR (default ../geiger-dash) supplies
// the suite functions Events depends on.
const runtime = process.env.PGLITE_MODULE;
if (!runtime) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite dist/index.js");
const { PGlite } = await import(pathToFileURL(runtime).href);

// The role config is written for Next: resolve its "@/" alias and extensionless imports.
const root = new URL("../", import.meta.url);
register(`data:text/javascript,${encodeURIComponent(`
  import { existsSync, statSync } from "node:fs";
  const file = (u) => existsSync(u) && statSync(u).isFile();
  export async function resolve(s, c, next) {
    const base = s.startsWith("@/") ? new URL(s.slice(2), ${JSON.stringify(root.href)}) : s.startsWith(".") && c.parentURL?.startsWith("file:") ? new URL(s, c.parentURL) : null;
    const hit = base && [base.href, base.href + ".js", base.href + "/index.js"].find((h) => file(new URL(h)));
    return hit ? { url: hit, shortCircuit: true } : next(s, c);
  }`)}`);
const { default: rbacConfig } = await import(new URL("geiger-rbac.config.js", root).href);

const events = new URL("supabase/migrations/", root);
const dash = new URL("supabase/migrations/", process.env.DASH_DIR ? pathToFileURL(`${process.env.DASH_DIR}/`) : new URL("../geiger-dash/", root));
const read = async (dir, name) => (await readFile(new URL(name, dir), "utf8")).replaceAll("\r\n", "\n");
const up = (sql) => sql.split(/^-- @up/m)[1].split(/^-- @down/m)[0];
const down = (sql) => sql.split(/^-- @down/m)[1];
const fn = (sql, name) => sql.match(new RegExp(`create or replace function ${name.replace(".", "\\.")}\\([\\s\\S]*?\\n\\$\\$;`))[0];

const db = new PGlite();
const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema events;
  grant usage on schema auth, events to anon, authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select current_setting('role', true) $$;
  create type public."Role" as enum ('Owner','Manager','User','Leader','Technical Officer','Financial Officer','Admin');
  create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create table public.organizations(id uuid primary key default gen_random_uuid(), name text, owner uuid, created_by uuid, metadata jsonb default '{}', deleted_at timestamptz);
  create table public.organization_users(id uuid primary key default gen_random_uuid(), created_at timestamptz default now(), "user" uuid references auth.users(id), organization uuid references public.organizations(id), role public."Role" default 'User');
  create table public.projects(id uuid primary key default gen_random_uuid(), organization_id uuid, created_by uuid, deleted_at timestamptz);
  create table public.roles(id uuid primary key default gen_random_uuid(), project_id uuid, key text, name text, description text default '', color text default 'slate',
    permissions text[] not null default '{}', is_system boolean not null default false, sort integer default 0, metadata jsonb not null default '{}', created_by uuid, created_at timestamptz default now(), deleted_at timestamptz);
  create unique index roles_project_key_uniq on public.roles(project_id, key) where key is not null and deleted_at is null;
  create table events.role_grants(id uuid primary key default gen_random_uuid(), project_id uuid, user_id uuid, role_id uuid, scope jsonb default '{}', status text default 'active', granted_by uuid, deleted_at timestamptz);
  create unique index role_grants_uniq on events.role_grants(project_id, user_id, role_id) where deleted_at is null;
  create table events.project_members(id uuid primary key default gen_random_uuid(), project_id uuid, user_id uuid, role_id uuid, status text, email text, name text default '', avatar_url text, joined_at timestamptz, deleted_at timestamptz);
  alter table public.roles enable row level security;
  grant select, insert, update, delete on public.roles to authenticated;
  create policy roles_read on public.roles for select to anon, authenticated using (deleted_at is null);
  create policy roles_write on public.roles for all to authenticated using (true) with check (true);
`);

const access = up(await read(dash, "20261223080230_org_admins_transfer_leave_delete.sql"));
await db.exec(fn(access, "public.is_org_member"));
const harden = up(await read(dash, "20261024195500_harden_org_and_roles_rls.sql"));
await db.exec(fn(harden, "public.can_administer_project_roles"));
await db.exec(fn(up(await read(events, "20261222110000_project_access_rules.sql")), "events.can_access_project"));

const seeding = await read(events, "20261223155000_role_permission_seeding.sql");
const ownerRow = await read(dash, "20261228100000_organization_owner_membership.sql");

const asUser = async (user, sql, values = []) => {
  await db.query("select set_config('test.uid', $1, false)", [user]);
  await db.exec("set role authenticated");
  try { return await rows(sql, values); } finally { await db.exec("reset role"); await db.query("select set_config('test.uid', '', false)"); }
};
const person = async () => { const id = randomUUID(); await db.query("insert into auth.users(id, email) values ($1, $2)", [id, `${id}@example.test`]); return id; };
const organization = async (owner) => (await rows("insert into public.organizations(owner, created_by, metadata) values ($1::uuid, $1::uuid, jsonb_build_object('members', jsonb_build_array($1::uuid::text))) returning id", [owner]))[0].id;
const join = (org, user, role) => db.query(`insert into public.organization_users(organization, "user", role) values ($1, $2, $3::public."Role")`, [org, user, role]);
const project = async (org, creator) => (await rows("insert into public.projects(organization_id, created_by) values ($1, $2) returning id", [org, creator]))[0].id;
const enter = (user, id) => asUser(user, "select events.rbac_ensure_membership($1, null) as role", [id]);
const held = async (user, id) => (await rows("select r.key, r.permissions from events.role_grants g join public.roles r on r.id = g.role_id where g.project_id = $1 and g.user_id = $2 and g.deleted_at is null", [id, user]))[0];
const catalog = Object.fromEntries(rbacConfig.systemRoles.map((r) => [r.key, [...r.permissions]]));

// Before: the reported bug. An owner known only from the organization row gets no role at all.
await db.exec(down(seeding).split("drop function if exists events.rbac_seed_roles")[0]);
const owner = await person();
const org = await organization(owner);
const first = await project(org, owner);
eq((await rows("select count(*)::int n from public.organization_users"))[0].n, 0, "the owner has no membership row");
await enter(owner, first);
eq(await held(owner, first), undefined, "before the fix the owner holds nothing");
eq((await asUser(owner, "select events.ops_can_administer_roles($1) ok", [first]))[0].ok, false, "before the fix the owner may not create roles");

// Roles another app created before the migration, with only the workspace keys 20260930163920 added.
const workspaceKeys = catalog.admin.filter((p) => p.startsWith("events.workspace."));
const older = await project(org, owner);
await db.query("insert into public.roles(project_id, key, name, permissions, is_system) values ($1,'admin','Admin',array['assets.overview.view'] || $2::text[],true), ($1,'viewer','Viewer',array['events.overview.view'],true), ($1,'custom','Custom',array['assets.overview.view'],false)", [older, workspaceKeys]);

await db.exec(up(seeding));

// The config dropped its long dashes after the roles went live; the words are the same.
const sqlRoles = (await rows("select key, name, description, color, sort, permissions from events.rbac_system_roles()")).map((r) => ({ ...r, description: r.description.replace(" — ", ", ") }));
eq(sqlRoles, rbacConfig.systemRoles.map(({ key, name, description, color, sort, permissions }) => ({ key, name, description, color, sort, permissions: [...permissions] })), "the SQL catalog matches geiger-rbac.config.js");

const role = async (id, key) => (await rows("select permissions, metadata from public.roles where project_id = $1 and key = $2", [id, key]))[0];
const admin = await role(older, "admin");
eq(catalog.admin.every((p) => admin.permissions.includes(p)), true, "an existing Admin gains every Events default");
eq(new Set(admin.permissions).size, admin.permissions.length, "no permission is added twice");
eq(admin.permissions.includes("assets.overview.view"), true, "another app's permissions stay");
eq((await role(older, "viewer")).permissions, ["events.overview.view"], "a role that already had Events permissions is left alone");
eq((await role(older, "custom")).permissions, ["assets.overview.view"], "custom roles are left alone");

// After: the owner, without a membership row still.
await enter(owner, first);
eq((await held(owner, first)).permissions, ["*"], "the owner gets the Owner role");
eq((await asUser(owner, "select events.ops_can_administer_roles($1) ok", [first]))[0].ok, true, "the owner may manage roles");
eq((await rows("select count(*)::int n from public.roles where project_id = $1", [first]))[0].n, 5, "all five system roles exist");

// Teammates who arrive before the owner, in a project another app opened first.
const people = { Admin: "admin", Manager: "manager", User: "member" };
for (const [orgRole, key] of Object.entries(people)) {
  const user = await person();
  await join(org, user, orgRole);
  const id = await project(org, owner);
  await db.query("insert into public.roles(project_id, key, name, permissions, is_system) values ($1, $2, $2, array['assets.overview.view'], true)", [id, key]);
  await enter(user, id);
  const got = await held(user, id);
  eq(got?.key, key, `${orgRole} gets ${key}`);
  eq(catalog[key].every((p) => got.permissions.includes(p)), true, `${orgRole} holds the ${key} defaults`);
}

// A plain member who created the project keeps their organization role, but it works.
const creator = await person();
await join(org, creator, "User");
const theirs = await project(org, creator);
await enter(creator, theirs);
eq((await held(creator, theirs)).key, "member", "a member's own project gives them the member role");
eq((await asUser(creator, "select events.ops_can_administer_roles($1) ok", [theirs]))[0].ok, false, "a member may not manage roles");

// Outsiders, revoked people and removed permissions.
const outsider = await person();
eq((await asUser(outsider, "select events.rbac_seed_roles($1) ok", [older]))[0].ok, false, "an outsider can't seed roles");
await enter(outsider, first);
eq(await held(outsider, first), undefined, "an outsider gets nothing");
await db.query("update events.role_grants set deleted_at = now() where user_id = $1", [creator]);
await enter(creator, theirs);
eq(await held(creator, theirs), undefined, "a revoked grant isn't handed back");
await db.query("update public.roles set permissions = array_remove(permissions, 'events.orders.view') where project_id = $1 and key = 'admin'", [older]);
await asUser(owner, "select events.rbac_seed_roles($1)", [older]);
eq((await role(older, "admin")).permissions.includes("events.orders.view"), false, "a permission an admin removed stays removed");

// Dash: every organization gets its owner's membership, once, and existing owners are repaired.
await db.exec(up(ownerRow));
const memberships = (id) => rows(`select "user", role::text from public.organization_users where organization = $1 and "user" = (select owner from public.organizations where id = $1)`, [id]);
eq(await memberships(org), [{ user: owner, role: "Owner" }], "the existing owner is repaired");
const second = await person();
eq(await memberships(await organization(second)), [{ user: second, role: "Owner" }], "a new organization gets its owner's row");
await db.exec(up(ownerRow));
eq((await memberships(org)).length, 1, "running it again adds nothing");

// Rollback removes only what was added.
await db.exec(down(ownerRow));
await db.exec(down(seeding));
eq((await role(older, "admin")).permissions, ["assets.overview.view", ...workspaceKeys], "rollback keeps every other permission");

console.log(`role seeding: ${checks} checks passed`);
await db.close();

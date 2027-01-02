import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { parseMigration } from "@geiger/orm";

// Test helper for verify-everything-db.mjs: an isolated PostgreSQL with every events migration. Never connects to a real database.
if (!process.env.PGLITE_MODULE) throw new Error("Set PGLITE_MODULE to an installed @electric-sql/pglite/dist/index.js path.");
const runtime = pathToFileURL(process.env.PGLITE_MODULE);
const { PGlite } = await import(runtime.href);
const extensions = {};
for (const name of ["pgcrypto", "citext", "pg_trgm", "btree_gist"]) extensions[name] = (await import(new URL(`contrib/${name}.js`, runtime).href))[name];

const DIR = new URL("../supabase/migrations/", import.meta.url);
export const files = readdirSync(DIR).filter((name) => name.endsWith(".sql")).sort();
const source = (name) => parseMigration(readFileSync(new URL(name, DIR), "utf8"));

const id = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
export const OWNER = id(1), MATE = id(2), OUTSIDER = id(3), PROJECT = id(6), OTHER_PROJECT = id(7);
const ORG = id(5), OTHER_ORG = id(8);

// The parts of Supabase and of the suite's own tables that the migrations lean on.
const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls; create role authenticator;
  create schema auth; create schema storage; create schema extensions; create schema cron; create schema net; create schema vault; create schema events;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz default now());
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
  create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[], owner uuid, created_at timestamptz default now(), updated_at timestamptz default now());
  create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now(), updated_at timestamptz default now(), path_tokens text[]);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
  create publication supabase_realtime;
  create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
  create table cron.job_run_details (jobid bigint, end_time timestamptz);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job (jobname, schedule, command) values (n, s, c) on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
  create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n returning true $$;
  create function cron.unschedule(i bigint) returns boolean language sql as $$ delete from cron.job where jobid = i returning true $$;
  create table net.sent (id bigserial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000) returns bigint language sql as $$ insert into net.sent (url, headers, body) values (url, headers, body) returning id $$;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  create table public.organizations (id uuid primary key default gen_random_uuid(), name text, owner uuid, created_by uuid, metadata jsonb default '{}', deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
  create table public.organization_users (id uuid default gen_random_uuid() primary key, organization uuid references public.organizations(id), "user" uuid, role text default 'User', created_at timestamptz default now());
  create table public.projects (id uuid primary key default gen_random_uuid(), name text, title text, description text, status text, organization_id uuid, created_by uuid, metadata jsonb default '{}', deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
  create table public.roles (id uuid primary key default gen_random_uuid(), project_id uuid, key text, name text, description text, color text, sort integer default 0, permissions text[] default '{}', is_system boolean default false, metadata jsonb default '{}', created_by uuid, deleted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now());
  create function public.is_org_member(target_org uuid) returns boolean language sql stable security definer set search_path = '' as $$
    select exists (select 1 from public.organizations o where o.id = target_org and auth.uid() in (o.created_by, o.owner)) or exists (select 1 from public.organization_users u where u.organization = target_org and u."user" = auth.uid()) $$;
  create function public.is_project_member(p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$
    select exists (select 1 from public.projects p where p.id = p_project and p.deleted_at is null and ((p.organization_id is null and p.created_by = auth.uid()) or public.is_org_member(p.organization_id))) $$;
  create function public.can_administer_project_roles(p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$ select public.is_project_member(p_project) $$;
  create function public.org_role(target_org uuid) returns text language sql stable security definer set search_path = '' as $$ select lower(role) from public.organization_users where organization = target_org and "user" = auth.uid() limit 1 $$;
  grant usage on schema public, auth, storage, events to anon, authenticated, service_role;
  grant all on all tables in schema public to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  alter default privileges in schema events grant all on tables to anon, authenticated, service_role;
  insert into auth.users (id, email) values ('${OWNER}', 'owner@example.test'), ('${MATE}', 'mate@example.test'), ('${OUTSIDER}', 'outsider@example.test');
  insert into public.organizations (id, name, owner, created_by) values ('${ORG}', 'Ours', '${OWNER}', '${OWNER}'), ('${OTHER_ORG}', 'Theirs', '${OUTSIDER}', '${OUTSIDER}');
  insert into public.organization_users (organization, "user", role) values ('${ORG}', '${OWNER}', 'Owner'), ('${ORG}', '${MATE}', 'Admin'), ('${OTHER_ORG}', '${OUTSIDER}', 'Owner');
  insert into public.projects (id, name, organization_id, created_by) values ('${PROJECT}', 'Ours', '${ORG}', '${OWNER}'), ('${OTHER_PROJECT}', 'Theirs', '${OTHER_ORG}', '${OUTSIDER}');
`;

// A fresh database; `from` is a copy an earlier one made.
export async function openDb(from) {
  const db = await PGlite.create({ extensions, ...(from ? { loadDataDir: from } : {}) });
  if (!from) await db.exec(BASE);
  const rows = async (sql, values) => (await db.query(sql, values)).rows;
  const one = async (sql, values) => (await rows(sql, values))[0];
  // who: a person's id, "service" or null for a signed-out visitor. A refusal comes back as { error }.
  const as = async (who, sql, values) => {
    const role = who === "service" ? "service_role" : who ? "authenticated" : "anon";
    await db.exec("begin");
    try {
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: role === "authenticated" ? who : undefined, role })]);
      await db.exec(`set local role ${role}`);
      const { rows: found, affectedRows } = await db.query(sql, values);
      await db.exec("commit");
      return Object.assign(found, { changed: affectedRows });
    } catch (error) {
      await db.exec("rollback");
      return { error: error.message };
    }
  };
  const rpc = (who, name, args = {}) => {
    const keys = Object.keys(args);
    const plain = (value) => (value && typeof value === "object" && !(Array.isArray(value) && typeof value[0] === "string") ? JSON.stringify(value) : value);
    return as(who, `select * from events.${name}(${keys.map((key, i) => `${key} => $${i + 1}`).join(", ")})`, keys.map((key) => plain(args[key])));
  };
  const apply = async (name, part = "up") => {
    await db.exec("begin");
    try {
      await db.exec(source(name)[part]);
      await db.exec("commit");
    } catch (error) {
      await db.exec("rollback");
      throw new Error(`${name}: ${error.message}`, { cause: error.code });
    }
  };
  // Name order. Five of the oldest files need a later neighbour, so one that fails is tried again after each next file.
  const applyAll = async (names) => {
    const late = [];
    for (const name of names) {
      try { await apply(name); } catch (error) { late.push({ name, error }); continue; }
      for (let i = 0; i < late.length; i += 1) {
        try { await apply(late[i].name); late.splice(i, 1); i = -1; } catch (error) { late[i].error = error; }
      }
    }
    if (late.length) throw late[0].error;
  };
  return { db, rows, one, as, rpc, apply, applyAll, copy: () => db.dumpDataDir("none"), close: () => db.close() };
}

// Everything the files can change, as text, so two databases can be compared.
export async function shape({ rows }) {
  const out = new Map();
  const add = async (kind, sql) => { for (const row of await rows(sql)) out.set(`${kind} ${row.k}`, JSON.stringify(row)); };
  const acl = (column, kind, owner) => `(select array_agg(a::text order by a::text) from unnest(coalesce(${column}, acldefault(${kind}, ${owner}))) a)`;
  const ours = "n.nspname in ('events', 'events_push', 'public')";
  await add("function", `select p.oid::regprocedure::text k, pg_get_functiondef(p.oid) d, ${acl("p.proacl", "'f'", "p.proowner")} acl from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ${ours} and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend x where x.objid = p.oid and x.deptype = 'e')`);
  await add("policy", "select schemaname || '.' || tablename || ' ' || policyname k, permissive, cmd, roles::text, qual, with_check from pg_policies");
  await add("table", `select n.nspname || '.' || c.relname k, c.relkind::text, c.relrowsecurity, ${acl("c.relacl", "case when c.relkind = 'S' then 'S'::\"char\" else 'r'::\"char\" end", "c.relowner")} acl, case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid) end v
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${ours} and c.relkind in ('r', 'v', 'm', 'S', 'p')`);
  await add("column", `select n.nspname || '.' || c.relname || '.' || a.attname k, format_type(a.atttypid, a.atttypmod) t, a.attnotnull, pg_get_expr(d.adbin, d.adrelid) df, a.attacl::text acl from pg_attribute a join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attnum > 0 and not a.attisdropped and c.relkind in ('r', 'p') and ${ours}`);
  await add("constraint", `select n.nspname || '.' || c.relname || ' ' || x.conname k, pg_get_constraintdef(x.oid) d, x.convalidated from pg_constraint x join pg_class c on c.oid = x.conrelid join pg_namespace n on n.oid = c.relnamespace where ${ours}`);
  await add("index", "select schemaname || '.' || indexname k, indexdef from pg_indexes where schemaname in ('events', 'events_push', 'public')");
  await add("trigger", `select n.nspname || '.' || c.relname || ' ' || t.tgname k, pg_get_triggerdef(t.oid) d, t.tgenabled::text from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname in ('events', 'events_push', 'public', 'storage')`);
  await add("live list", "select pubname || ' ' || schemaname || '.' || tablename k from pg_publication_tables");
  await add("timer", "select jobname k, schedule, command from cron.job");
  await add("bucket", "select id k, public, file_size_limit, allowed_mime_types from storage.buckets");
  return out;
}

export const differences = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key)).sort();

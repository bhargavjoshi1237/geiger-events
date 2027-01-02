import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const ROOT = new URL("../../", import.meta.url);
const asFile = (url) => ["", ".js", "/index.js"].map((end) => url + end).find((u) => u.endsWith(".js") && existsSync(new URL(u)));

registerHooks({
  resolve(spec, context, next) {
    const inApp = context.parentURL?.startsWith(ROOT.href) && !context.parentURL.includes("node_modules");
    let url = null;
    if (spec.startsWith("@/")) url = asFile(new URL(spec.slice(2), ROOT).href);
    else if (inApp && spec.startsWith(".")) url = asFile(new URL(spec, context.parentURL).href);
    return url ? { url, shortCircuit: true } : next(spec, context);
  },
});

const { default: rbacConfig } = await import("../../geiger-rbac.config.js");

const MIGRATIONS = new URL("supabase/migrations/", ROOT);
const DEFINITION = "create or replace function events.rbac_system_roles()";

// The newest migration that defines the function is the one in force; its @down section holds the version before it.
const SQL = readdirSync(MIGRATIONS)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, MIGRATIONS), "utf8").split(/^-- @down/m)[0])
  .findLast((up) => up.includes(DEFINITION));

// The `values` rows of events.rbac_system_roles(): ('key', 'name', 'description', 'color', sort, array[...]).
function rolesFromSql() {
  const body = SQL.split(DEFINITION)[1].split("$$")[1];
  const row = /\('([a-z]+)', '((?:[^']|'')*)', '((?:[^']|'')*)', '([a-z]+)', (\d+), array\[([^\]]*)\]\)/g;
  return [...body.matchAll(row)].map(([, key, name, description, color, sort, permissions]) => ({
    key,
    name: name.replaceAll("''", "'"),
    description: description.replaceAll("''", "'"),
    color,
    sort: Number(sort),
    permissions: [...permissions.matchAll(/'([^']+)'/g)].map((m) => m[1]),
  }));
}

// The config dropped its long dashes after the roles went live; the words are the same.
const plain = (roles) => roles.map((role) => ({ ...role, description: role.description.replace(" — ", ", ") }));

test("events.rbac_system_roles() matches geiger-rbac.config.js", () => {
  const expected = rbacConfig.systemRoles.map(({ key, name, description, color, sort, permissions }) => ({
    key, name, description, color, sort, permissions: [...permissions],
  }));
  assert.deepEqual(plain(rolesFromSql()), expected);
});

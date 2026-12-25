"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { can as rbacCan, evaluate as rbacEvaluate, resolveGrants } from "@geiger/rbac";

import rbacConfig from "@/geiger-rbac.config";
import { useOptionalProject } from "@/context/project-context";
import { useWorkspaceUrl } from "@/lib/hooks/use-workspace-url";
import { eventTeamGrants } from "@/lib/staff_access/event_team";
import { loadProjectAccess } from "@/lib/supabase/project_access";
import { getUser } from "@/lib/supabase/user";
import {
  ensureMembership,
  ensureSystemRoles,
  listRoles,
  listUserGrants,
} from "@/lib/supabase/rbac";
import {
  usePaintFromShellCache,
  writeShellCache,
} from "@/lib/workspace/shell_cache";

const ALLOW_WHILE_LOADING = true;

const UNLOADED = Symbol("rbac:unloaded");

const CACHE = "rbac-grants";

// On a project they already belong to, an event role only adds to what they can do with that event; it never opens project-wide screens.
const withEventRoles = (projectId, { roleRows, grantRows, access }) => {
  const team = eventTeamGrants(projectId, access?.events);
  const extra = access?.member === false ? team.roles : team.roles.map((role) => ({ ...role, permissions: role.permissions.filter((key) => key.startsWith("events.event.")) }));
  return { roleRows: [...(roleRows || []), ...extra], grantRows: [...(grantRows || []), ...team.grants] };
};

const RbacContext = createContext(null);

const PERMISSIVE = Object.freeze({
  roles: Object.freeze([]),
  grants: Object.freeze([]),
  resolved: null,
  loading: false,
  available: false,
  userId: null,
  isOwner: false,
  blocked: false,
  eventOnly: false,
  can: () => true,
  decide: () => ({
    allowed: true,
    code: "no_provider",
    reason: "Authorization is not loaded on this surface.",
    via: null,
  }),
  refresh: async () => {},
});

export function RbacProvider({ children }) {
  const project = useOptionalProject();
  const { projectId: routeProjectId } = useWorkspaceUrl();
  const projectId = routeProjectId || project?.projectId || null;

  const [userId, setUserId] = useState(null);
  const [roles, setRoles] = useState([]);
  const [grants, setGrants] = useState([]);
  const [access, setAccess] = useState(null);
  const [loadedFor, setLoadedFor] = useState(UNLOADED);

  usePaintFromShellCache(CACHE, projectId, (entry) => {
    if (!entry.value) return;
    setUserId(entry.userId ?? null);
    setRoles(entry.value.roles || []);
    setGrants(entry.value.grants || []);
    setAccess(entry.value.access || null);
    setLoadedFor(projectId);
  });

  const load = useCallback(async () => {
    const user = await getUser();
    const uid = user?.id ?? null;
    if (!projectId || !uid) {
      return { uid, roleRows: [], grantRows: [] };
    }
    let [roleRows, grantRows, access] = await Promise.all([
      listRoles(projectId),
      listUserGrants(projectId, uid),
      loadProjectAccess(projectId),
    ]);
    if (access && !access.member) return { uid, access, ...withEventRoles(projectId, { access }) };

    // Roles that are missing, or made by another Geiger app without Events permissions, are filled in once per project.
    if (roleRows) roleRows = (await ensureSystemRoles(projectId, roleRows)) ?? roleRows;

    if (grantRows && grantRows.length === 0) {
      const fallback = (roleRows || []).find((r) => r.key === "member") || null;
      if (await ensureMembership(projectId, fallback?.id ?? null)) {
        grantRows = (await listUserGrants(projectId, uid)) ?? grantRows;
      }
    }

    if (roleRows && grantRows) ({ roleRows, grantRows } = withEventRoles(projectId, { roleRows, grantRows, access }));
    return { uid, access, roleRows, grantRows };
  }, [projectId]);

  const apply = useCallback(
    ({ uid, access: nextAccess, roleRows, grantRows }) => {
      setUserId(uid);
      if (nextAccess) setAccess(nextAccess);
      setLoadedFor(projectId);
      if (!roleRows || !grantRows) return;
      setRoles(roleRows);
      setGrants(grantRows);
      if (projectId) {
        writeShellCache(CACHE, projectId, uid, {
          roles: roleRows,
          grants: grantRows,
          access: nextAccess || null,
        });
      }
    },
    [projectId],
  );

  useEffect(() => {
    let alive = true;
    load().then((result) => {
      if (!alive) return;
      apply(result);
    });
    return () => {
      alive = false;
    };
  }, [load, apply]);

  const refresh = useCallback(async () => {
    apply(await load());
  }, [load, apply]);

  const loading = loadedFor !== projectId;

  const resolved = useMemo(
    () => resolveGrants({ config: rbacConfig, roles, grants }),
    [roles, grants],
  );

  const available = !loading;

  const value = useMemo(() => {
    const options = { config: rbacConfig, roles, grants, actorId: userId, resolved };

    const decide = (key, extra = {}) => {
      if (!available) {
        return {
          allowed: ALLOW_WHILE_LOADING,
          code: "loading",
          reason: "Still checking what you can do here.",
          via: null,
        };
      }
      return rbacEvaluate(key, { ...options, ...extra });
    };

    return {
      roles,
      grants,
      resolved,
      loading,
      available,
      userId,
      // Suspended or removed here; the database already refuses them, this only explains why the project looks empty.
      blocked: access?.blocked === true,
      eventOnly: access?.member === false && !access?.blocked,
      isOwner: roles.some(
        (r) =>
          grants.some((g) => g.roleId === r.id) &&
          (r.permissions || []).includes("*"),
      ),
      can: (key, extra) =>
        available ? rbacCan(key, { ...options, ...extra }) : ALLOW_WHILE_LOADING,
      decide,
      refresh,
    };
  }, [roles, grants, resolved, loading, available, userId, access, refresh]);

  return <RbacContext.Provider value={value}>{children}</RbacContext.Provider>;
}

export function useRbac() {
  return useContext(RbacContext) ?? PERMISSIVE;
}

export function useCan(key, extra) {
  const { can } = useRbac();
  return can(key, extra);
}

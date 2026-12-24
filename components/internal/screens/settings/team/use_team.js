"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useProject } from "@/context/project-context";
import { useRbac } from "@/context/rbac-context";
import { getUser } from "@/lib/supabase/user";
import {
  ensureSystemRoles,
  listGrants,
  revokeGrant,
  setMemberRole,
  updateGrantScope,
} from "@/lib/supabase/rbac";
import { listEvents } from "@/lib/supabase/events";
import {
  listMembers,
  inviteMember,
  updateMember,
  setMemberStatus,
  softDeleteMember,
  listGroups,
  createGroup,
  listActivity,
  logActivity,
  syncTeam,
} from "@/lib/supabase/team";
import { emailInvitations, invitationNews } from "@/lib/staff_access/send_invitations";
import { notifyTeamRemoved, notifyTeamRoleChanged } from "@/lib/notifications/client";
import { DEFAULT_SEAT_LIMIT } from "../constants";

// Everything the Team & Members screen knows about the roster: the rows it
// loads, what it derives from them, and the writes that change them. The screen
// itself keeps only view state (tab, search, filters, which panel is open) and
// renders what this returns.
export function useTeam() {
  const { projectId, project } = useProject();
  const { can, userId: myUserId, refresh: refreshRbac } = useRbac();

  const canInvite = can("events.team.invite");
  const canAssign = can("events.team.assign");

  const [members, setMembers] = useState([]);
  const [roles, setRoles] = useState([]);
  // What @geiger/rbac actually reads. The roster above is display; these are the
  // rows that decide access.
  const [grants, setGrants] = useState([]);
  // Scope targets. A grant may be narrowed to specific events, so the drawer
  // needs the project's events to offer them.
  const [events, setEvents] = useState([]);
  const [groups, setGroups] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState(null);
  const [userName, setUserName] = useState("");

  const seatLimit = DEFAULT_SEAT_LIMIT;

  useEffect(() => {
    let alive = true;
    getUser().then((u) => {
      if (!alive) return;
      setUserId(u?.id || null);
      setUserName(u?.name || "");
    });
    (async () => {
      // Fills any missing system role from geiger-rbac.config.js; a no-op once
      // the project has them all.
      const rolesList = (await ensureSystemRoles(projectId, null)) ?? [];
      const defaultRole =
        rolesList.find((r) => r.key === "member") ||
        rolesList[rolesList.length - 1] ||
        null;
      // Project real org members into the overlay, then read the roster.
      await syncTeam(projectId, defaultRole?.id ?? null);
      const memberRows = await listMembers(projectId);
      if (!alive) return;
      setRoles(rolesList);
      setMembers(memberRows ?? []);
      setLoading(false);
    })();
    listGroups(projectId).then((rows) => alive && setGroups(rows ?? []));
    listActivity(projectId).then((rows) => alive && setActivity(rows ?? []));
    listGrants(projectId).then((rows) => alive && setGrants(rows ?? []));
    listEvents(projectId).then((rows) => alive && setEvents(rows ?? []));
    return () => {
      alive = false;
    };
  }, [projectId]);

  // --- Derived -------------------------------------------------------------

  const roleById = useMemo(() => {
    const map = {};
    roles.forEach((r) => (map[r.id] = r));
    return map;
  }, [roles]);

  // A member's ACTIVE grant is the authority on what they can do; the roster's
  // own role_id is only a display fallback for an invited person who has no
  // account yet and so has nothing to grant to.
  const grantByUser = useMemo(() => {
    const map = {};
    for (const g of grants) {
      if (g.userId && g.status === "active" && !g.deletedAt) map[g.userId] = g;
    }
    return map;
  }, [grants]);

  const roleIdOf = useCallback(
    (member) =>
      (member.userId && grantByUser[member.userId]?.roleId) || member.roleId || null,
    [grantByUser],
  );

  // Owner is whichever role holds the wildcard. Demoting or removing the last
  // one would leave the workspace with nobody able to administer it.
  const ownerRoleIds = useMemo(
    () =>
      new Set(
        roles.filter((r) => (r.permissions || []).includes("*")).map((r) => r.id),
      ),
    [roles],
  );

  const ownerCount = useMemo(
    () =>
      Object.values(grantByUser).filter((g) => ownerRoleIds.has(g.roleId)).length,
    [grantByUser, ownerRoleIds],
  );

  const isLastOwner = useCallback(
    (member) => member.status === "active" && ownerRoleIds.has(roleIdOf(member)) && ownerCount <= 1,
    [ownerRoleIds, roleIdOf, ownerCount],
  );

  const groupById = useMemo(() => {
    const map = {};
    groups.forEach((g) => (map[g.id] = g));
    return map;
  }, [groups]);

  const memberCountByGroup = useMemo(() => {
    const map = {};
    members.forEach((m) =>
      (m.groupIds || []).forEach((id) => (map[id] = (map[id] || 0) + 1)),
    );
    return map;
  }, [members]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status !== "invited"),
    [members],
  );
  const invites = useMemo(
    () => members.filter((m) => m.status === "invited"),
    [members],
  );

  const seatsUsed = members.filter((m) => m.status !== "suspended").length;
  const seatsFull = seatsUsed >= seatLimit;

  const stats = useMemo(
    () => [
      { label: "Active members", value: String(activeMembers.length) },
      { label: "Pending invites", value: String(invites.length) },
      { label: "Seats used", value: `${seatsUsed} / ${seatLimit}` },
      { label: "Groups", value: String(groups.length) },
    ],
    [activeMembers.length, invites.length, seatsUsed, seatLimit, groups.length],
  );

  // --- Mutations -----------------------------------------------------------

  const audit = (action, target, detail) =>
    logActivity({
      projectId,
      actorUserId: userId,
      actorName: userName,
      targetMemberId: target?.id ?? null,
      targetName: target?.name || target?.email || "",
      action,
      detail: detail ?? {},
    }).then((row) => row && setActivity((prev) => [row, ...prev]));

  const patchMember = (id, patch) =>
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  // The grant is the write that matters — it is what @geiger/rbac and every RLS
  // policy read. project_members is updated alongside it purely so the roster
  // keeps showing the right role for an invited person who has no account yet
  // (and therefore nothing to grant to).
  const changeRole = async (member, roleId) => {
    if (!canAssign) {
      toast.error("You don't have permission to assign roles.");
      return;
    }
    const prevRole = roleIdOf(member);
    if (prevRole === roleId) return;
    if (isLastOwner(member) && !ownerRoleIds.has(roleId)) {
      toast.error(
        "This is the workspace's last owner — give someone else the Owner role first.",
      );
      return;
    }

    patchMember(member.id, { roleId });
    const saved = await updateMember(member.id, { roleId });
    if (!saved) {
      patchMember(member.id, { roleId: prevRole });
      toast.error("Couldn't change the role.");
      return;
    }

    if (member.userId) {
      const granted = await setMemberRole({
        projectId,
        userId: member.userId,
        roleId,
        grantedBy: userId,
        currentGrants: grants,
      });
      if (granted) {
        setGrants((prev) => [
          ...prev.filter((g) => g.userId !== member.userId),
          granted,
        ]);
        // Changing your own role changes your own nav.
        if (member.userId === myUserId) refreshRbac();
      } else {
        patchMember(member.id, { roleId: prevRole });
        await updateMember(member.id, { roleId: prevRole });
        toast.error("Couldn't change their access — the role is unchanged.");
        return;
      }
    }
    audit("role_changed", member, { role: roleById[roleId]?.name });
    notifyTeamRoleChanged({
      userId: member.userId,
      actorId: myUserId,
      projectId,
      projectName: project?.name,
      role: roleById[roleId]?.name || "updated",
    });
  };

  // Scope is the half of authorization customers own: the catalog says a
  // permission is scopeBy "event", and this narrows one person's grant to the
  // events they actually work on. An empty list means the whole project.
  const setMemberScope = async (member, eventIds) => {
    if (!canAssign) {
      toast.error("You don't have permission to change access.");
      return;
    }
    const grant = member.userId ? grantByUser[member.userId] : null;
    if (!grant) {
      toast.error("They need to sign in once before their access can be narrowed.");
      return;
    }
    const scope = eventIds.length ? { event: eventIds } : {};
    const previous = grant.scope;
    setGrants((prev) =>
      prev.map((g) => (g.id === grant.id ? { ...g, scope } : g)),
    );
    const saved = await updateGrantScope(grant.id, scope);
    if (saved) {
      if (member.userId === myUserId) refreshRbac();
      audit("role_changed", member, {
        role: eventIds.length ? `${eventIds.length} event(s)` : "all events",
      });
    } else {
      setGrants((prev) =>
        prev.map((g) => (g.id === grant.id ? { ...g, scope: previous } : g)),
      );
      toast.error("Couldn't update their event access.");
    }
  };

  const toggleSuspend = async (member) => {
    const next = member.status === "suspended" ? "active" : "suspended";
    if (!canAssign) {
      toast.error("Your role can't suspend people.");
      return;
    }
    if (next === "suspended" && isLastOwner(member)) {
      toast.error("This is the workspace's last owner. Give someone else the Owner role first.");
      return;
    }
    if (next === "suspended" && member.userId && member.userId === myUserId) {
      toast.error("You can't suspend yourself.");
      return;
    }
    patchMember(member.id, { status: next });
    const { member: saved, error } = await setMemberStatus(member.id, next);
    if (saved) {
      listGrants(projectId).then((rows) => rows && setGrants(rows));
      toast.success(next === "suspended" ? `${member.name || member.email} is suspended and can't open this workspace.` : `${member.name || member.email} has their access back.`);
      audit(next === "suspended" ? "suspended" : "status_changed", member, {
        status: next,
      });
    } else {
      patchMember(member.id, { status: member.status });
      toast.error(error);
    }
  };

  const setMemberGroups = async (member, groupIds) => {
    patchMember(member.id, { groupIds });
    const saved = await updateMember(member.id, { groupIds });
    if (saved) audit("group_changed", member);
    else {
      patchMember(member.id, { groupIds: member.groupIds });
      toast.error("Couldn't update groups.");
    }
  };

  // Resolves true once the member is gone, so the caller can close whatever was
  // showing them.
  const removeMember = async (member) => {
    if (isLastOwner(member)) {
      toast.error(
        "This is the workspace's last owner — give someone else the Owner role first.",
      );
      return false;
    }
    setMembers((prev) => prev.filter((m) => m.id !== member.id));

    // Revoking the grant is the part that actually removes access; dropping the
    // roster row alone would leave them fully authorized but invisible. The
    // revoked row is also what stops the join bootstrap handing the role back.
    const grant = member.userId ? grantByUser[member.userId] : null;
    if (grant) {
      if (await revokeGrant(grant.id)) {
        setGrants((prev) => prev.filter((g) => g.id !== grant.id));
      } else {
        setMembers((prev) => [...prev, member]);
        toast.error("Couldn't revoke their access — nothing was removed.");
        return false;
      }
    }

    const ok = await softDeleteMember(member.id);
    if (ok) {
      audit("removed", member);
      notifyTeamRemoved({ userId: member.userId, actorId: myUserId, projectId, projectName: project?.name });
      toast.success("Member removed");
      return true;
    }
    setMembers((prev) => [...prev, member]);
    toast.error("Couldn't remove the member.");
    return false;
  };

  // Split from inviteMembers so the caller can close the dialog only once the
  // input is known good — and keep it open, with the typed emails, when it isn't.
  const parseInviteList = (emails) => {
    const list = emails
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    if (!list.length) {
      toast.error("Enter at least one email.");
      return null;
    }
    if (seatsUsed + list.length > seatLimit) {
      toast.error("Not enough seats for that many invites.");
      return null;
    }
    return list;
  };

  const inviteMembers = async (list, roleId, groupId, message) => {
    const added = [];
    for (const email of list) {
      const id = crypto.randomUUID();
      const optimistic = {
        id,
        projectId,
        userId: null,
        roleId,
        status: "invited",
        email,
        name: "",
        avatarUrl: "",
        groupIds: groupId && groupId !== "none" ? [groupId] : [],
        invitedBy: userId,
        invitedAt: new Date().toISOString(),
      };
      setMembers((prev) => [...prev, optimistic]);
      const saved = await inviteMember(optimistic);
      if (saved) {
        setMembers((prev) => prev.map((m) => (m.id === id ? saved : m)));
        audit("invited", optimistic, { email });
        added.push(saved.id);
      } else {
        setMembers((prev) => prev.filter((m) => m.id !== id));
        toast.error(`Couldn't invite ${email}.`);
      }
    }
    if (added.length) await emailInvites(added, message);
  };

  // Emails invitations and shows when each one went out.
  const emailInvites = async (ids, message = "") => {
    const outcome = await emailInvitations("project", ids, message);
    const at = new Date().toISOString();
    setMembers((prev) => prev.map((m) => (outcome.sent.includes(m.id) ? { ...m, emailSentAt: at } : m)));
    const clean = !outcome.failed.length && !outcome.off;
    (clean ? toast.success : toast.warning)(invitationNews(ids.length, outcome));
  };

  const resendInvite = async (member) => {
    const outcome = await emailInvitations("project", [member.id]);
    if (outcome.sent.length) {
      patchMember(member.id, { emailSentAt: new Date().toISOString() });
      toast.success(`Invitation sent to ${member.email}.`);
    } else if (outcome.recent?.length) toast.message("You sent this one a few minutes ago. Give it a moment.");
    else if (outcome.off) toast.error("Invitation emails are switched off in Settings → Notifications.");
    else toast.error(outcome.error || "The email didn't send. Please try again.");
  };

  const revokeInvite = async (member) => {
    setMembers((prev) => prev.filter((m) => m.id !== member.id));
    const ok = await softDeleteMember(member.id);
    if (!ok) {
      setMembers((prev) => [...prev, member]);
      toast.error("Couldn't revoke the invite.");
    } else {
      toast.success("Invitation revoked");
    }
  };

  const addGroup = async (name, description) => {
    const id = crypto.randomUUID();
    const optimistic = {
      id,
      projectId,
      name: name.trim(),
      description,
      createdBy: userId,
    };
    setGroups((prev) => [...prev, optimistic]);
    const saved = await createGroup(optimistic);
    if (saved) {
      setGroups((prev) => prev.map((g) => (g.id === id ? saved : g)));
      audit("group_created", { name: optimistic.name });
      toast.success("Group created");
    } else {
      setGroups((prev) => prev.filter((g) => g.id !== id));
      toast.error("Couldn't create the group.");
    }
  };

  return {
    loading,
    myUserId,
    canInvite,
    canAssign,
    // rows
    members,
    roles,
    groups,
    activity,
    events,
    // derived
    roleById,
    roleIdOf,
    grantByUser,
    groupById,
    memberCountByGroup,
    activeMembers,
    invites,
    isLastOwner,
    seatLimit,
    seatsUsed,
    seatsFull,
    stats,
    // mutations
    changeRole,
    setMemberScope,
    setMemberGroups,
    toggleSuspend,
    removeMember,
    parseInviteList,
    inviteMembers,
    revokeInvite,
    resendInvite,
    addGroup,
  };
}

export default useTeam;

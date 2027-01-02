"use client";

import { isPlaygroundActive } from "@/lib/playground/mode";

import { createClient } from "./client";
import { isSupabaseConfigured } from "./events";

// What the signed-in person can open: invitations waiting for them, projects shared with them, and their place in one project.

const canAsk = () => isSupabaseConfigured() && !isPlaygroundActive();

// Accepts invitations sent to their confirmed email address. Returns how many were accepted.
export async function claimInvitations() {
  if (!canAsk()) return 0;
  try {
    const { data, error } = await createClient().rpc("claim_invitations");
    if (error) {
      console.error("[projectAccess.claim]", error.message);
      return 0;
    }
    return data || 0;
  } catch (e) {
    console.error("[projectAccess.claim]", e);
    return 0;
  }
}

// Projects from outside their own organisation; `access` is "member", or "event" when they only help with some events.
export async function listSharedProjects() {
  if (!canAsk()) return [];
  try {
    const { data, error } = await createClient().rpc("my_shared_projects");
    if (error) {
      console.error("[projectAccess.shared]", error.message);
      return [];
    }
    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      organization_id: row.organization_id,
      created_by: row.created_by,
      access: row.access,
      eventIds: row.event_ids || [],
    }));
  } catch (e) {
    console.error("[projectAccess.shared]", e);
    return [];
  }
}

// { member, blocked, events: { [eventId]: role } }, or null when it couldn't be read.
export async function loadProjectAccess(projectId) {
  if (!projectId || !canAsk()) return null;
  try {
    const { data, error } = await createClient().rpc("my_project_access", { p_project: projectId });
    if (error) {
      console.error("[projectAccess.load]", error.message);
      return null;
    }
    return data || null;
  } catch (e) {
    console.error("[projectAccess.load]", e);
    return null;
  }
}

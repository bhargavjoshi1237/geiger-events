"use client";

import { useMemo } from "react";

import { useRbac } from "@/context/rbac-context";

export const EVENT_ACCESS_HINT = {
  edit: "Your role can look at this event but not change it.",
  publish: "Your role can edit this event but not change who can see it.",
  remove: "Your role can't delete events.",
};

// What the signed-in person may do with one event, or with a new one when no event is given. The database checks the same permissions.
export function useEventAccess(eventId = null) {
  const { can } = useRbac();
  return useMemo(() => {
    const extra = eventId ? { scopeId: eventId } : undefined;
    return {
      canEdit: can("events.event.edit", extra),
      canPublish: can("events.event.publish", extra),
      canDelete: can("events.event.delete", extra),
    };
  }, [can, eventId]);
}
